"""Authenticated API. Identity is supplied by API Gateway's Cognito authorizer."""

import base64
import binascii
import json
import logging
import os
import re
from datetime import datetime
from uuid import UUID, uuid4

import boto3
import psycopg2
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from psycopg2.extras import RealDictCursor

_conn = None
_s3_client = None
_transcribe_client = None
_summary_job_client = None
logger = logging.getLogger(__name__)

# Amazon Transcribe accepts media files up to 2 GB.
MAX_RECORDING_BYTES = 2 * 1024**3
UPLOAD_FORM_SECONDS = 15 * 60
# Several hours of speech; far below API Gateway's request size limit.
MAX_TRANSCRIPT_CHARS = 500_000
MAX_REASON_CHARS = 500
MAX_DECISION_CHARS = 2000
MAX_SEARCH_CHARS = 100
SEARCH_LIMIT = 50
# A new attempt's start request may still be in flight for this long, so its
# job can't yet be looked up; checking sooner could start a duplicate job.
TRANSCRIPTION_START_GRACE = "1 minute"
START_FAILED_MESSAGE = "Transcription couldn't start. Please try again."
DELETING_MESSAGE = "This meeting is being deleted and can't be changed."


def _transcribe():
    global _transcribe_client
    if _transcribe_client is None:
        # Reached through the VPC's private Transcribe endpoint. Short timeouts
        # keep a slow call from using up the API's 10-second limit.
        _transcribe_client = boto3.client(
            "transcribe",
            config=Config(
                connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}
            ),
        )
    return _transcribe_client


def _s3():
    global _s3_client
    if _s3_client is None:
        region = os.environ["AWS_REGION"]
        # Regional virtual-hosted URLs avoid S3 redirects, which browsers
        # reject during a cross-origin upload.
        _s3_client = boto3.client(
            "s3",
            region_name=region,
            endpoint_url=f"https://s3.{region}.amazonaws.com",
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
    return _s3_client


def _get_conn():
    global _conn
    if _conn is None or _conn.closed:
        secret = json.loads(
            boto3.client("secretsmanager").get_secret_value(
                SecretId=os.environ["DB_SECRET_ARN"]
            )["SecretString"]
        )
        _conn = psycopg2.connect(
            host=os.environ["DB_HOST"],
            port=os.environ["DB_PORT"],
            dbname=os.environ["DB_NAME"],
            user=secret["username"],
            password=secret["password"],
            connect_timeout=5,
        )
    return _conn


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def response(status_code, data):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(data, default=_json_value),
    }


def _json_value(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    raise TypeError(f"Unsupported response type: {type(value).__name__}")


def _identity(event):
    # Never decode or trust a caller-supplied JWT/header/body here. The configured
    # REST API authorizer validates the ID token before invoking this Lambda.
    claims = (event.get("requestContext") or {}).get("authorizer") or {}
    claims = claims.get("claims") or {}
    if not isinstance(claims, dict):
        raise ApiError(401, "Sign in required.")
    subject, email = claims.get("sub"), claims.get("email")
    if not isinstance(subject, str) or not subject.strip():
        raise ApiError(401, "Sign in required.")
    if not isinstance(email, str) or not email.strip():
        raise ApiError(401, "Your account is missing an email address. Sign in again.")
    name = claims.get("name")
    return (
        subject,
        name.strip() if isinstance(name, str) and name.strip() else email,
        email,
    )


PROFILE_COLUMNS = '''id, display_name AS "displayName", email,
    user_type AS "userType", notification_email AS "notificationEmail",
    notifications_enabled AS "notificationsEnabled"'''
MEETING_COLUMNS = """m.id, m.owner_id AS "ownerId", m.title, m.description,
    m.agenda, m.notes, m.starts_at AS "startsAt", m.ends_at AS "endsAt", m.status,
    (m.deletion_started_at IS NOT NULL) AS deleting"""
ACTION_COLUMNS = '''a.id, a.meeting_id AS "meetingId", a.assignee_id AS "assigneeId",
    a.description, a.due_at AS "dueAt", a.status, a.progress_notes AS "progressNotes",
    a.completed_at AS "completedAt", a.created_by AS "createdById",
    a.created_at AS "createdAt", a.updated_at AS "updatedAt"'''
# Pass {"user": <profile id>} plus any parameters the appended filter uses.
ACTION_DETAIL_SELECT = f"""SELECT {ACTION_COLUMNS}, m.title AS "meetingTitle",
        m.starts_at AS "meetingStartsAt", assignee.display_name AS "assigneeName",
        creator.display_name AS "createdByName",
        (a.created_by = %(user)s) AS "createdByMe",
        (a.assignee_id = %(user)s) AS "assignedToMe",
        (a.assignee_id = %(user)s AND a.status <> 'cancelled'
            AND m.deletion_started_at IS NULL) AS "canUpdateProgress",
        (m.owner_id = %(user)s AND m.deletion_started_at IS NULL) AS "canManage"
    FROM action_items a JOIN meetings m ON m.id = a.meeting_id
    JOIN users assignee ON assignee.id = a.assignee_id
    JOIN users creator ON creator.id = a.created_by"""
MAX_ACTION_CHARS = 2000
PROGRESS_STATUSES = ("open", "in_progress", "completed")
RECORDING_COLUMNS = '''f.id, f.original_name AS "fileName", f.size_bytes AS "sizeBytes",
    u.display_name AS "uploadedByName", f.created_at AS "uploadedAt"'''


def _profile(cur, identity):
    # Match on immutable Cognito subject, never email. Existing seeded IDs and
    # relationships survive when the seed contains the real Cognito subject.
    cur.execute(
        f"""INSERT INTO users (cognito_sub, display_name, email)
            VALUES (%s, %s, %s)
            ON CONFLICT (cognito_sub) DO UPDATE SET
                display_name = EXCLUDED.display_name, email = EXCLUDED.email
            RETURNING {PROFILE_COLUMNS}""",
        identity,
    )
    return dict(cur.fetchone())


def _body(event, allowed):
    raw = event.get("body") or ""
    try:
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        data = json.loads(raw)
    except (ValueError, TypeError, UnicodeError, binascii.Error):
        raise ApiError(400, "Send a valid JSON object.") from None
    if not isinstance(data, dict):
        raise ApiError(400, "Send a valid JSON object.")
    if set(data) - set(allowed):
        raise ApiError(400, "This request contains fields that cannot be changed.")
    return data


def _uuid(value):
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        raise ApiError(400, "Choose a valid record ID.") from None


def _text(value, label, maximum=20000, required=False):
    if not isinstance(value, str) or "\x00" in value:
        raise ApiError(400, f"Enter a valid {label}.")
    value = value.strip()
    if (required and not value) or len(value) > maximum:
        raise ApiError(
            400,
            f"Enter a {label} between 1 and {maximum} characters."
            if required
            else f"Keep {label} within {maximum} characters.",
        )
    return value


def _timestamp(value, label):
    try:
        # Local test commands also support Python 3.9, which cannot parse Z.
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))  # noqa: FURB162
        if timestamp.tzinfo is None or timestamp.utcoffset() is None:
            raise ValueError()
        return timestamp
    except (ValueError, TypeError, AttributeError):
        raise ApiError(
            400, f"Choose a valid {label}, including its timezone."
        ) from None


def _meeting(cur, meeting_id, user_id, owner_only=False, lock=False, editing=False):
    cur.execute(
        f"""SELECT {MEETING_COLUMNS},
                (m.owner_id = %s) AS "canManage",
                EXISTS (SELECT 1 FROM meeting_participants p
                    WHERE p.meeting_id = m.id AND p.user_id = %s) AS member
            FROM meetings m WHERE m.id = %s {"FOR UPDATE OF m" if lock else ""}""",
        (user_id, user_id, _uuid(meeting_id)),
    )
    meeting = cur.fetchone()
    if not meeting or not (meeting["canManage"] or meeting["member"]):
        raise ApiError(404, "Meeting not found or you don't have access.")
    if owner_only and not meeting["canManage"]:
        raise ApiError(403, "Only this meeting's owner can make that change.")
    if editing and meeting["deleting"]:
        raise ApiError(409, DELETING_MESSAGE)
    meeting = dict(meeting)
    meeting.pop("member")
    return meeting


def _update_profile(cur, event, profile):
    data = _body(event, {"notificationEmail", "notificationsEnabled"})
    email = data.get("notificationEmail", profile["notificationEmail"])
    enabled = data.get("notificationsEnabled", profile["notificationsEnabled"])
    if type(enabled) is not bool:
        raise ApiError(400, "Choose whether notifications are enabled.")
    if email is not None:
        email = _text(email, "notification email", maximum=254) or None
    if email and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise ApiError(400, "Enter a valid notification email address.")
    if enabled and not email:
        raise ApiError(400, "Add a notification email before enabling reminders.")
    cur.execute(
        f"""UPDATE users SET notification_email = %s, notifications_enabled = %s
            WHERE id = %s RETURNING {PROFILE_COLUMNS}""",
        (email, enabled, profile["id"]),
    )
    return response(200, {"profile": dict(cur.fetchone())})


def _participant_ids(cur, value, owner_id):
    if not isinstance(value, list) or len(value) > 200:
        raise ApiError(400, "Choose up to 200 participants from the user list.")
    ids = sorted({_uuid(user_id) for user_id in value} | {str(owner_id)})
    cur.execute("SELECT id FROM users WHERE id = ANY(%s::uuid[])", (ids,))
    if len(cur.fetchall()) != len(ids):
        raise ApiError(400, "Choose existing application users as participants.")
    return ids


def _set_participants(cur, meeting_id, participant_ids):
    cur.execute(
        "DELETE FROM meeting_participants WHERE meeting_id = %s AND NOT (user_id = ANY(%s::uuid[]))",
        (meeting_id, participant_ids),
    )
    cur.execute(
        """INSERT INTO meeting_participants (meeting_id, user_id)
            SELECT %s, unnest(%s::uuid[]) ON CONFLICT DO NOTHING""",
        (meeting_id, participant_ids),
    )


def _create_meeting(cur, event, profile):
    data = _body(
        event,
        {
            "title",
            "description",
            "agenda",
            "startsAt",
            "endsAt",
            "status",
            "participantIds",
        },
    )
    title = _text(data.get("title"), "meeting title", maximum=200, required=True)
    description = _text(data.get("description", ""), "description")
    agenda = _text(data.get("agenda", ""), "agenda")
    status = data.get("status", "scheduled")
    if status not in ("scheduled", "completed", "cancelled"):
        raise ApiError(400, "Choose a valid meeting status.")
    starts = _timestamp(data.get("startsAt"), "start time")
    ends = (
        _timestamp(data["endsAt"], "end time")
        if data.get("endsAt") is not None
        else None
    )
    if ends and ends <= starts:
        raise ApiError(400, "The end time must be after the start time.")
    participant_ids = _participant_ids(
        cur, data.get("participantIds", []), profile["id"]
    )
    cur.execute(
        f"""INSERT INTO meetings AS m (owner_id, title, description, agenda, starts_at, ends_at, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING {MEETING_COLUMNS}, TRUE AS "canManage"
            """,
        (profile["id"], title, description, agenda, starts, ends, status),
    )
    meeting = dict(cur.fetchone())
    _set_participants(cur, meeting["id"], participant_ids)
    # This label never grants privileges over someone else's meeting.
    cur.execute(
        "UPDATE users SET user_type = 'meeting_owner' WHERE id = %s", (profile["id"],)
    )
    details = _meeting_details(cur, meeting, profile["id"])
    details["statusCode"] = 201
    return details


def _meeting_details(cur, meeting, user_id):
    cur.execute("SELECT display_name FROM users WHERE id = %s", (meeting["ownerId"],))
    meeting["ownerName"] = cur.fetchone()["display_name"]
    cur.execute(
        """SELECT u.id, u.display_name AS "displayName", (u.id = %s) AS "isOwner"
            FROM users u WHERE u.id = %s OR EXISTS (
                SELECT 1 FROM meeting_participants p WHERE p.meeting_id = %s AND p.user_id = u.id)
            ORDER BY u.display_name, u.id""",
        (meeting["ownerId"], meeting["ownerId"], meeting["id"]),
    )
    meeting["participants"] = [dict(row) for row in cur.fetchall()]
    cur.execute(
        """SELECT d.id, d.description, d.author_id AS "authorId", u.display_name AS "authorName",
            d.created_at AS "createdAt", d.updated_at AS "updatedAt" FROM decisions d JOIN users u ON u.id = d.author_id
            WHERE d.meeting_id = %s ORDER BY d.created_at, d.id""",
        (meeting["id"],),
    )
    meeting["decisions"] = [dict(row) for row in cur.fetchall()]
    cur.execute(
        ACTION_DETAIL_SELECT
        + " WHERE a.meeting_id = %(meeting)s ORDER BY a.due_at, a.id",
        {"user": user_id, "meeting": meeting["id"]},
    )
    meeting["actionItems"] = [dict(row) for row in cur.fetchall()]
    # Unfinished uploads stay hidden until the API has confirmed them in S3.
    cur.execute(
        f"""SELECT {RECORDING_COLUMNS} FROM uploaded_files f
            JOIN users u ON u.id = f.uploaded_by
            WHERE f.meeting_id = %s AND f.kind = 'recording' AND f.upload_status = 'uploaded'
            ORDER BY f.created_at, f.id""",
        (meeting["id"],),
    )
    recordings = [dict(row) for row in cur.fetchall()]
    # The newest attempt for each recording; a retry replaces a failed attempt.
    cur.execute(
        """SELECT DISTINCT ON (r.input_file_id) r.input_file_id AS "recordingId",
                r.id, r.processing_status AS status, r.error_message AS "errorMessage",
                COALESCE(r.reviewed_text, r.result_text) AS text,
                (r.reviewed_text IS NOT NULL
                    AND r.reviewed_text IS DISTINCT FROM r.result_text) AS edited,
                r.review_status AS "reviewStatus", u.display_name AS "reviewedByName",
                r.reviewed_at AS "reviewedAt"
            FROM ai_results r LEFT JOIN users u ON u.id = r.reviewed_by
            WHERE r.meeting_id = %s AND r.kind = 'transcript'
            ORDER BY r.input_file_id, r.created_at DESC, r.id DESC""",
        (meeting["id"],),
    )
    transcripts = {}
    for row in cur.fetchall():
        transcript = dict(row)
        transcripts[str(transcript.pop("recordingId"))] = transcript
    for recording in recordings:
        recording["transcript"] = transcripts.get(str(recording["id"]))
    meeting["recordings"] = recordings
    meeting["summaries"] = _meeting_summaries(
        cur, meeting["id"], user_id == meeting["ownerId"]
    )
    return response(200, {"meeting": meeting})


def _clock(seconds):
    try:
        total = int(float(seconds))
    except (TypeError, ValueError):
        total = 0
    return f"{total // 3600:02d}:{total % 3600 // 60:02d}:{total % 60:02d}"


def _speaker(label):
    # Transcribe numbers speakers from spk_0; people expect Speaker 1.
    if isinstance(label, str) and label.startswith("spk_"):
        try:
            return f"Speaker {int(label[4:]) + 1}: "
        except ValueError:
            pass
    return f"{label}: " if isinstance(label, str) and label else ""


def transcript_text(output):
    """Readable text with timestamps and speakers when Transcribe provides them."""
    results = output.get("results") or {}
    lines = []
    for segment in results.get("audio_segments") or []:
        text = (segment.get("transcript") or "").strip()
        if text:
            lines.append(
                f"[{_clock(segment.get('start_time'))}] "
                f"{_speaker(segment.get('speaker_label'))}{text}"
            )
    if lines:
        return "\n".join(lines)
    return " ".join(
        (item.get("transcript") or "").strip()
        for item in results.get("transcripts") or []
    ).strip()


def _settle_transcription(cur, attempt, job_status, failure_reason=""):
    """Save a finished job's outcome; `attempt` is its locked ai_results row."""
    if job_status == "COMPLETED":
        stored = _s3().get_object(
            Bucket=attempt["result_s3_bucket"], Key=attempt["result_s3_key"]
        )
        text = transcript_text(json.loads(stored["Body"].read()))
        if text:
            cur.execute(
                """UPDATE ai_results SET processing_status = 'succeeded',
                    result_text = %s WHERE id = %s""",
                (text, attempt["id"]),
            )
            return
        message = "No speech was detected in this recording."
    else:
        reason = (failure_reason or "").strip()
        message = (
            f"Transcription failed: {reason}"[:MAX_REASON_CHARS]
            if reason
            else "Transcription failed. Please try again."
        )
    cur.execute(
        """UPDATE ai_results SET processing_status = 'failed',
            error_message = %s WHERE id = %s""",
        (message, attempt["id"]),
    )


UNFINISHED_ATTEMPT_COLUMNS = (
    """id, processing_status, external_job_id,
    result_s3_bucket, result_s3_key,
    (processing_status = 'queued'
        AND created_at > now() - interval '%s') AS starting"""
    % TRANSCRIPTION_START_GRACE
)


def _check_transcription(cur, attempt):
    """Ask Transcribe about an unfinished attempt, in case its completion event
    was missed or its start response was lost.

    Returns "running", "settled" (finished; outcome saved) or "missing" (AWS
    never accepted it; marked failed). Never starts a job.
    """
    if attempt["starting"]:
        return "running"
    try:
        job = _transcribe().get_transcription_job(
            TranscriptionJobName=attempt["external_job_id"]
        )["TranscriptionJob"]
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "NotFoundException":
            logger.warning(
                "Transcription status check failed (%s)", type(error).__name__
            )
            raise ApiError(
                503, "We couldn't check this transcription's status. Please try again."
            ) from None
        cur.execute(
            """UPDATE ai_results SET processing_status = 'failed', error_message = %s
                WHERE id = %s""",
            (START_FAILED_MESSAGE, attempt["id"]),
        )
        return "missing"
    except BotoCoreError as error:
        logger.warning("Transcription status check failed (%s)", type(error).__name__)
        raise ApiError(
            503, "We couldn't check this transcription's status. Please try again."
        ) from None
    status = job.get("TranscriptionJobStatus")
    if status in ("COMPLETED", "FAILED"):
        _settle_transcription(cur, attempt, status, job.get("FailureReason") or "")
        return "settled"
    if attempt["processing_status"] == "queued":
        # AWS did accept the start request whose response was lost.
        cur.execute(
            "UPDATE ai_results SET processing_status = 'processing' WHERE id = %s",
            (attempt["id"],),
        )
    return "running"


def _start_transcription(cur, meeting_id, recording, user_id):
    result_id = str(uuid4())
    job_name = f"mm-{result_id}"
    output_bucket = os.environ["TRANSCRIPT_BUCKET"]
    output_key = f"meetings/{meeting_id}/transcripts/{result_id}.json"
    # Save the attempt and commit before calling AWS. If the response is lost
    # (timeout, dropped connection), this job name is how a later check learns
    # whether AWS accepted it, instead of starting a second paid job.
    cur.execute(
        """INSERT INTO ai_results (id, meeting_id, requested_by, kind, service,
            input_file_id, external_job_id, processing_status, result_s3_bucket,
            result_s3_key)
            VALUES (%s, %s, %s, 'transcript', 'transcribe', %s, %s, 'queued', %s, %s)""",
        (
            result_id,
            meeting_id,
            user_id,
            recording["id"],
            job_name,
            output_bucket,
            output_key,
        ),
    )
    cur.connection.commit()
    try:
        _transcribe().start_transcription_job(
            TranscriptionJobName=job_name,
            LanguageCode="en-US",
            MediaFormat="mp4",
            Media={
                "MediaFileUri": f"s3://{recording['s3_bucket']}/{recording['s3_key']}"
            },
            OutputBucketName=output_bucket,
            OutputKey=output_key,
            Settings={
                "VocabularyName": os.environ["TRANSCRIBE_VOCABULARY"],
                "ShowSpeakerLabels": True,
                "MaxSpeakerLabels": 10,
            },
        )
    except ClientError as error:
        # ConflictException means a job with this name exists: botocore's own
        # retry found the job an earlier, timed-out attempt had started.
        if error.response.get("Error", {}).get("Code") != "ConflictException":
            # AWS answered and refused, so no job exists. Keep the upload;
            # the owner can retry from the meeting page.
            logger.error("Transcription job did not start (%s)", "ClientError")
            cur.execute(
                """UPDATE ai_results SET processing_status = 'failed',
                    error_message = %s WHERE id = %s AND processing_status = 'queued'""",
                (START_FAILED_MESSAGE, result_id),
            )
            return
    except BotoCoreError as error:
        # AWS may have accepted the job before the response was lost. Leave the
        # attempt queued; its completion event or a status check settles it.
        logger.warning("Transcription start outcome unknown (%s)", type(error).__name__)
        return
    # The completion event may already have settled a very short job.
    cur.execute(
        """UPDATE ai_results SET processing_status = 'processing'
            WHERE id = %s AND processing_status = 'queued'""",
        (result_id,),
    )


def _retry_transcription(cur, meeting, file_id, user_id):
    # Locking the recording stops two clicks from starting two paid jobs.
    cur.execute(
        """SELECT id, s3_bucket, s3_key FROM uploaded_files
            WHERE id = %s AND meeting_id = %s AND kind = 'recording'
                AND upload_status = 'uploaded' FOR UPDATE""",
        (_uuid(file_id), meeting["id"]),
    )
    recording = cur.fetchone()
    if not recording:
        raise ApiError(404, "Recording not found.")
    cur.execute(
        f"""SELECT {UNFINISHED_ATTEMPT_COLUMNS} FROM ai_results
            WHERE input_file_id = %s AND kind = 'transcript'
            ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE""",
        (recording["id"],),
    )
    latest = cur.fetchone()
    if latest and latest["processing_status"] == "succeeded":
        raise ApiError(409, "This recording already has a transcript.")
    if latest and latest["processing_status"] in ("queued", "processing"):
        # The completion event may have been missed, so ask AWS before
        # rejecting; a finished job is saved, never transcribed again.
        outcome = _check_transcription(cur, latest)
        if outcome == "running":
            cur.connection.commit()  # Keep a queued -> processing correction.
            raise ApiError(409, "This recording's transcription is still in progress.")
        if outcome == "settled":
            return _meeting_details(cur, meeting, user_id)
    _start_transcription(cur, meeting["id"], recording, user_id)
    return _meeting_details(cur, meeting, user_id)


def _review_transcript(cur, event, meeting, transcript_id, user_id):
    data = _body(event, {"text", "approved"})
    approved = data.get("approved")
    if type(approved) is not bool:
        raise ApiError(400, "Choose whether to approve the transcript.")
    text = _text(
        data.get("text"), "transcript", maximum=MAX_TRANSCRIPT_CHARS, required=True
    )
    cur.execute(
        """SELECT id, processing_status FROM ai_results
            WHERE id = %s AND meeting_id = %s AND kind = 'transcript' FOR UPDATE""",
        (_uuid(transcript_id), meeting["id"]),
    )
    transcript = cur.fetchone()
    if not transcript:
        raise ApiError(404, "Transcript not found.")
    if transcript["processing_status"] != "succeeded":
        raise ApiError(409, "This transcript isn't ready to review yet.")
    # The original Transcribe output stays in result_text. Any save without
    # approval clears an earlier approval, so approved text is always reviewed.
    cur.execute(
        """UPDATE ai_results SET reviewed_text = %s,
            review_status = CASE WHEN %s THEN 'approved' ELSE 'pending' END,
            reviewed_by = CASE WHEN %s THEN %s::uuid END,
            reviewed_at = CASE WHEN %s THEN now() END
            WHERE id = %s""",
        (text, approved, approved, user_id, approved, transcript["id"]),
    )
    return _meeting_details(cur, meeting, user_id)


def _start_recording_upload(cur, event, meeting, user_id):
    data = _body(event, {"fileName", "contentType", "sizeBytes"})
    name = _text(data.get("fileName"), "file name", maximum=255, required=True)
    if data.get("contentType") != "video/mp4" or not name.lower().endswith(".mp4"):
        raise ApiError(400, "Choose an MP4 video file.")
    size = data.get("sizeBytes")
    if type(size) is not int or not 0 < size <= MAX_RECORDING_BYTES:
        raise ApiError(400, "Choose an MP4 recording up to 2 GB.")
    bucket = os.environ["MEDIA_BUCKET"]
    file_id = str(uuid4())
    key = f"meetings/{meeting['id']}/recordings/{file_id}.mp4"
    cur.execute(
        """INSERT INTO uploaded_files (id, meeting_id, uploaded_by, kind, original_name,
            content_type, size_bytes, s3_bucket, s3_key)
            VALUES (%s, %s, %s, 'recording', %s, 'video/mp4', %s, %s, %s)""",
        (file_id, meeting["id"], user_id, name, size, bucket, key),
    )
    # S3 enforces the type and exact declared size, so the browser cannot
    # substitute a different or larger file using this form.
    upload = _s3().generate_presigned_post(
        bucket,
        key,
        Fields={"Content-Type": "video/mp4"},
        Conditions=[
            {"Content-Type": "video/mp4"},
            ["content-length-range", size, size],
        ],
        ExpiresIn=UPLOAD_FORM_SECONDS,
    )
    return response(201, {"recordingId": file_id, "upload": upload})


def _finish_recording_upload(cur, meeting, file_id, user_id):
    cur.execute(
        """SELECT id, s3_bucket, s3_key, upload_status FROM uploaded_files
            WHERE id = %s AND meeting_id = %s AND kind = 'recording' FOR UPDATE""",
        (_uuid(file_id), meeting["id"]),
    )
    recording = cur.fetchone()
    if not recording:
        raise ApiError(404, "Recording not found.")
    if recording["upload_status"] != "uploaded":
        try:
            stored = _s3().head_object(
                Bucket=recording["s3_bucket"], Key=recording["s3_key"]
            )
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in (
                "404",
                "NoSuchKey",
                "NotFound",
            ):
                raise ApiError(
                    409, "The recording hasn't finished uploading. Please try again."
                ) from None
            raise
        cur.execute(
            "UPDATE uploaded_files SET upload_status = 'uploaded', size_bytes = %s WHERE id = %s",
            (stored["ContentLength"], recording["id"]),
        )
        # Only the first confirmation starts a job, so repeat calls never
        # start a second, paid transcription.
        _start_transcription(cur, meeting["id"], recording, user_id)
    return _meeting_details(cur, meeting, user_id)


def _update_meeting(cur, event, meeting):
    data = _body(
        event,
        {
            "title",
            "description",
            "agenda",
            "notes",
            "startsAt",
            "endsAt",
            "status",
            "participantIds",
        },
    )
    if not data:
        raise ApiError(400, "Choose a meeting field to update.")
    participant_ids = None
    if "participantIds" in data:
        participant_ids = _participant_ids(
            cur, data["participantIds"], meeting["ownerId"]
        )
    for key in ("title", "description", "agenda", "notes"):
        if key in data:
            meeting[key] = _text(
                data[key],
                key,
                maximum=200 if key == "title" else 20000,
                required=key == "title",
            )
    for key in ("startsAt", "endsAt"):
        if key in data:
            meeting[key] = (
                None
                if key == "endsAt" and data[key] is None
                else _timestamp(data[key], key)
            )
    if meeting["endsAt"] and meeting["endsAt"] <= meeting["startsAt"]:
        raise ApiError(400, "The end time must be after the start time.")
    if "status" in data:
        if data["status"] not in ("scheduled", "completed", "cancelled"):
            raise ApiError(400, "Choose a valid meeting status.")
        meeting["status"] = data["status"]
    cur.execute(
        """UPDATE meetings SET title=%s, description=%s, agenda=%s, notes=%s,
            starts_at=%s, ends_at=%s, status=%s WHERE id=%s""",
        tuple(
            meeting[key]
            for key in (
                "title",
                "description",
                "agenda",
                "notes",
                "startsAt",
                "endsAt",
                "status",
                "id",
            )
        ),
    )
    if participant_ids is not None:
        _set_participants(cur, meeting["id"], participant_ids)
    return _meeting_details(cur, meeting, meeting["ownerId"])


def _participants(cur, event, method, meeting, user_id=None):
    if method == "POST":
        data = _body(event, {"userId"})
        user_id = _uuid(data.get("userId"))
        cur.execute("SELECT id FROM users WHERE id = %s", (user_id,))
        if not cur.fetchone():
            raise ApiError(400, "Choose an existing application user.")
        cur.execute(
            "INSERT INTO meeting_participants (meeting_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
            (meeting["id"], user_id),
        )
    else:
        user_id = _uuid(user_id)
        if user_id == str(meeting["ownerId"]):
            raise ApiError(400, "The meeting owner must remain a participant.")
        cur.execute(
            "DELETE FROM meeting_participants WHERE meeting_id = %s AND user_id = %s",
            (meeting["id"], user_id),
        )
    return response(200, {"message": "Participants updated."})


def _action_item(cur, item_id, user_id):
    cur.execute(
        ACTION_DETAIL_SELECT + " WHERE a.id = %(item)s",
        {"user": user_id, "item": item_id},
    )
    return dict(cur.fetchone())


def _assignee(cur, meeting_id, value):
    """An assignee must be invited to the meeting (the owner always is)."""
    if value is None:
        raise ApiError(400, "Choose who this action item is assigned to.")
    assignee_id = _uuid(value)
    cur.execute(
        """SELECT 1 FROM meetings m WHERE m.id = %s AND (m.owner_id = %s OR EXISTS (
                SELECT 1 FROM meeting_participants p
                WHERE p.meeting_id = m.id AND p.user_id = %s))""",
        (meeting_id, assignee_id, assignee_id),
    )
    if not cur.fetchone():
        raise ApiError(400, "Assign this item to someone invited to the meeting.")
    return assignee_id


def _create_action(cur, event, meeting, user_id):
    data = _body(event, {"description", "assigneeId", "dueAt"})
    description = _text(
        data.get("description"),
        "action item description",
        maximum=MAX_ACTION_CHARS,
        required=True,
    )
    assignee_id = _assignee(cur, meeting["id"], data.get("assigneeId"))
    due = _timestamp(data.get("dueAt"), "due date")
    cur.execute(
        """INSERT INTO action_items (meeting_id, created_by, assignee_id, description, due_at)
            VALUES (%s, %s, %s, %s, %s)""",
        (meeting["id"], user_id, assignee_id, description, due),
    )
    details = _meeting_details(cur, meeting, user_id)
    details["statusCode"] = 201
    return details


def _update_action(cur, event, item_id, profile):
    """Assignees report progress; the meeting owner edits, reassigns or cancels."""
    user_id = profile["id"]
    cur.execute(
        f"""SELECT {ACTION_COLUMNS}, m.owner_id AS "ownerId",
                (m.deletion_started_at IS NOT NULL) AS "meetingDeleting"
            FROM action_items a JOIN meetings m ON m.id = a.meeting_id
            WHERE a.id = %s FOR UPDATE OF a""",
        (_uuid(item_id),),
    )
    item = cur.fetchone()
    is_assignee = bool(item) and user_id == item["assigneeId"]
    is_owner = bool(item) and user_id == item["ownerId"]
    if not (is_assignee or is_owner):
        raise ApiError(404, "Action item not found or you don't have access.")
    if item["meetingDeleting"]:
        raise ApiError(409, DELETING_MESSAGE)
    allowed = set()
    if is_assignee:
        allowed |= {"status", "progressNotes"}
    if is_owner:
        allowed |= {"status", "description", "assigneeId", "dueAt"}
    data = _body(event, allowed)
    if not data:
        raise ApiError(400, "Choose a change to save.")
    status = data.get("status", item["status"])
    if status not in PROGRESS_STATUSES + (("cancelled",) if is_owner else ()):
        raise ApiError(
            400,
            "Choose open, in progress, completed or cancelled."
            if is_owner
            else "Choose open, in progress, or completed.",
        )
    # Only the owner can touch a cancelled item, and only to edit or restore it.
    if item["status"] == "cancelled" and (
        not is_owner or status not in ("cancelled", "open")
    ):
        raise ApiError(409, "This action item has been cancelled.")
    # Cancelling and restoring belong to the owner; any other status change is
    # progress, which only the assignee reports.
    restoring = item["status"] == "cancelled" and status == "open"
    if (
        status != item["status"]
        and status != "cancelled"
        and not restoring
        and not is_assignee
    ):
        raise ApiError(403, "Only the assignee can update this item's progress.")
    notes = _text(data.get("progressNotes", item["progressNotes"]), "progress notes")
    description = item["description"]
    if "description" in data:
        description = _text(
            data["description"],
            "action item description",
            maximum=MAX_ACTION_CHARS,
            required=True,
        )
    assignee_id = item["assigneeId"]
    if "assigneeId" in data:
        assignee_id = _assignee(cur, item["meetingId"], data["assigneeId"])
    due = _timestamp(data["dueAt"], "due date") if "dueAt" in data else item["dueAt"]
    cur.execute(
        """UPDATE action_items SET status=%s, progress_notes=%s, description=%s,
            assignee_id=%s, due_at=%s,
            completed_at=CASE WHEN %s = 'completed'
                THEN COALESCE(completed_at, GREATEST(now(), created_at)) ELSE NULL END
            WHERE id=%s""",
        (status, notes, description, assignee_id, due, status, item["id"]),
    )
    return response(200, {"actionItem": _action_item(cur, item["id"], user_id)})


def _delete_meeting(cur, meeting):
    """Delete a meeting in resumable steps.

    S3 deletions can't be rolled back, so the meeting is first marked as
    deleting (read-only) and committed. Every stored file is then removed from
    S3, and only after that succeeds are the database records removed. If
    storage fails partway, every record is kept and calling DELETE again
    resumes; S3 treats deleting an already-removed object as success.
    """
    meeting_id = meeting["id"]
    # External resources need their own cleanup before their database links vanish.
    # Recordings and finished transcripts are removed below. A running job would
    # write its output after the meeting is gone, and schedules need their own cleanup.
    cur.execute(
        f"""SELECT {UNFINISHED_ATTEMPT_COLUMNS} FROM ai_results
            WHERE meeting_id = %s AND kind = 'transcript'
                AND processing_status IN ('queued', 'processing') FOR UPDATE""",
        (meeting_id,),
    )
    # A missed completion event must not block deletion forever.
    for attempt in cur.fetchall():
        if _check_transcription(cur, attempt) == "running":
            raise ApiError(
                409, "Wait for transcription to finish before deleting this meeting."
            )
    cur.execute(
        """SELECT EXISTS(SELECT 1 FROM reminders r JOIN action_items a
            ON a.id = r.action_item_id WHERE a.meeting_id = %s
            AND r.scheduler_name IS NOT NULL) AS scheduled""",
        (meeting_id,),
    )
    linked = cur.fetchone()
    if linked["scheduled"]:
        raise ApiError(409, "Remove scheduled reminders before deleting this meeting.")
    cur.execute(
        """UPDATE meetings SET deletion_started_at = COALESCE(deletion_started_at, now())
            WHERE id = %s""",
        (meeting_id,),
    )
    # Commit the mark (and release the meeting lock) before touching storage,
    # so the meeting stays read-only even if this request fails from here on.
    cur.connection.commit()
    # Transcript output and recordings. Rows stay until every object is gone:
    # transcripts reference their recordings, so rows can't go one at a time.
    cur.execute(
        """SELECT result_s3_bucket AS s3_bucket, result_s3_key AS s3_key
            FROM ai_results WHERE meeting_id = %s AND result_s3_bucket IS NOT NULL
        UNION ALL
        SELECT s3_bucket, s3_key FROM uploaded_files WHERE meeting_id = %s
        ORDER BY s3_bucket, s3_key""",
        (meeting_id, meeting_id),
    )
    for stored in cur.fetchall():
        try:
            # Succeeds when the object is already gone, so retries are safe.
            _s3().delete_object(Bucket=stored["s3_bucket"], Key=stored["s3_key"])
        except Exception as error:  # noqa: BLE001 - Report a retryable failure.
            logger.warning("Stored file cleanup failed (%s)", type(error).__name__)
            raise ApiError(
                503,
                "Some recordings couldn't be removed yet. The meeting is marked as "
                "deleting; try deleting it again.",
            ) from None
    _meeting(cur, meeting_id, meeting["ownerId"], owner_only=True, lock=True)
    cur.execute(
        "DELETE FROM reminders WHERE action_item_id IN (SELECT id FROM action_items WHERE meeting_id = %s)",
        (meeting_id,),
    )
    cur.execute("DELETE FROM action_items WHERE meeting_id = %s", (meeting_id,))
    cur.execute("DELETE FROM action_item_drafts WHERE meeting_id = %s", (meeting_id,))
    cur.execute(
        "UPDATE ai_results SET input_result_id = NULL WHERE meeting_id = %s",
        (meeting_id,),
    )
    cur.execute("DELETE FROM ai_results WHERE meeting_id = %s", (meeting_id,))
    cur.execute("DELETE FROM uploaded_files WHERE meeting_id = %s", (meeting_id,))
    cur.execute("DELETE FROM decisions WHERE meeting_id = %s", (meeting_id,))
    cur.execute("DELETE FROM meeting_participants WHERE meeting_id = %s", (meeting_id,))
    cur.execute("DELETE FROM meetings WHERE id = %s", (meeting_id,))
    return response(200, {"message": "Meeting deleted."})


def _expire_summary_jobs(cur, meeting_id):
    # Worker timeout is 120s and queued events expire after 60s. A five-minute
    # lease also covers cold starts; an abandoned invocation can be retried.
    cur.execute(
        """UPDATE ai_results SET processing_status = 'failed', error_message = %s
            WHERE meeting_id = %s AND kind = 'summary' AND service = 'bedrock'
                AND processing_status IN ('queued', 'processing')
                AND updated_at < now() - interval '5 minutes'""",
        ("Summary generation timed out. Please try again.", meeting_id),
    )


def _meeting_summaries(cur, meeting_id, owner):
    _expire_summary_jobs(cur, meeting_id)
    cur.execute(
        """SELECT r.id, r.processing_status AS status, r.error_message AS "errorMessage",
            r.result_text AS "originalText", COALESCE(r.reviewed_text, r.result_text) AS text,
            r.review_status AS "reviewStatus", r.input_result_id AS "sourceTranscriptId",
            r.created_at AS "createdAt", r.reviewed_at AS "reviewedAt",
            u.display_name AS "reviewedByName" FROM ai_results r
            LEFT JOIN users u ON u.id = r.reviewed_by
            WHERE r.meeting_id = %s AND r.kind = 'summary' AND r.service = 'bedrock'
                AND (%s OR r.review_status = 'approved')
            ORDER BY r.created_at DESC, r.id DESC""",
        (meeting_id, owner),
    )
    summaries = [dict(row) for row in cur.fetchall()]
    if not owner:
        for summary in summaries:
            summary.pop("originalText")
            summary["drafts"] = []
        return summaries
    cur.execute(
        """SELECT d.id, d.source_result_id AS "sourceResultId", d.description,
            d.original_description AS "originalDescription",
            d.suggested_owner_text AS "suggestedOwner", d.suggested_due_text AS "suggestedDue",
            d.assignee_id AS "assigneeId", d.due_at AS "dueAt",
            d.review_status AS "reviewStatus", a.id AS "actionItemId"
            FROM action_item_drafts d LEFT JOIN action_items a ON a.source_draft_id = d.id
            WHERE d.meeting_id = %s ORDER BY d.created_at, d.id""",
        (meeting_id,),
    )
    drafts = [dict(row) for row in cur.fetchall()]
    for summary in summaries:
        summary["drafts"] = [d for d in drafts if d["sourceResultId"] == summary["id"]]
    return summaries


def _summary_jobs():
    global _summary_job_client
    if _summary_job_client is None:
        _summary_job_client = boto3.client(
            "lambda",
            config=Config(
                connect_timeout=2,
                read_timeout=3,
                retries={"total_max_attempts": 1, "mode": "adaptive"},
            ),
        )
    return _summary_job_client


def _generate_summary(cur, event, meeting, user_id):
    data = _body(event, {"transcriptId"})
    transcript_id = _uuid(data.get("transcriptId"))
    cur.execute(
        """SELECT reviewed_text FROM ai_results WHERE id = %s AND meeting_id = %s
            AND kind = 'transcript' AND processing_status = 'succeeded'
            AND review_status = 'approved' FOR UPDATE""",
        (transcript_id, meeting["id"]),
    )
    source = cur.fetchone()
    if not source:
        raise ApiError(409, "Approve a transcript before generating a summary.")
    text = source["reviewed_text"]
    if not text or len(text) > 60_000:
        raise ApiError(
            400, "Choose an approved transcript with at most 60,000 characters."
        )
    _expire_summary_jobs(cur, meeting["id"])
    # Repeated clicks reuse a running job or the existing result for this input.
    cur.execute(
        """SELECT id FROM ai_results WHERE meeting_id = %s AND kind = 'summary'
            AND service = 'bedrock' AND (processing_status IN ('queued','processing')
            OR (input_result_id = %s AND input_text = %s AND processing_status = 'succeeded'))
            ORDER BY created_at DESC, id DESC LIMIT 1""",
        (meeting["id"], transcript_id, text),
    )
    if cur.fetchone():
        return _meeting_details(cur, meeting, user_id)
    result_id = str(uuid4())
    cur.execute(
        """INSERT INTO ai_results(id,meeting_id,requested_by,kind,service,model_id,
            input_result_id,input_text) VALUES(%s,%s,%s,'summary','bedrock',%s,%s,%s)""",
        (
            result_id,
            meeting["id"],
            user_id,
            os.environ["BEDROCK_MODEL_ID"],
            transcript_id,
            text,
        ),
    )
    # Persist before dispatch: a lost invocation response must not lose the job.
    cur.connection.commit()
    try:
        _summary_jobs().invoke(
            FunctionName=os.environ["BEDROCK_WORKER_NAME"],
            InvocationType="Event",
            Payload=json.dumps({"resultId": result_id}).encode(),
        )
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code")
        logger.warning("Summary dispatch failed (%s)", code)
        if code in (
            "AccessDeniedException",
            "ResourceNotFoundException",
            "TooManyRequestsException",
        ):
            cur.execute(
                """UPDATE ai_results SET processing_status = 'failed', error_message = %s
                    WHERE id = %s AND processing_status = 'queued'""",
                ("Couldn't start the summary. Please try again.", result_id),
            )
    except BotoCoreError as error:
        logger.warning("Summary dispatch outcome unknown (%s)", type(error).__name__)
        # Invocation may have been accepted. Keep the same queued attempt;
        # duplicates are claimed once, and its lease allows recovery if lost.
    result = _meeting_details(cur, meeting, user_id)
    result["statusCode"] = 202
    return result


def _review_summary(cur, event, meeting, result_id, user_id):
    data = _body(event, {"text", "approved", "originalText"})
    if type(data.get("approved")) is not bool:
        raise ApiError(400, "Choose whether to approve the summary.")
    text = _text(data.get("text"), "summary", maximum=12000, required=True)
    cur.execute(
        """SELECT id, processing_status, review_status, COALESCE(reviewed_text, result_text) AS current_text FROM ai_results WHERE id = %s AND meeting_id = %s
            AND kind = 'summary' AND service = 'bedrock' FOR UPDATE""",
        (_uuid(result_id), meeting["id"]),
    )
    result = cur.fetchone()
    if not result:
        raise ApiError(404, "Summary not found.")
    if result["processing_status"] != "succeeded":
        raise ApiError(409, "Wait for the summary to finish before reviewing it.")
    approved = data["approved"]
    if result["review_status"] == "approved" and not approved:
        raise ApiError(
            409, "This summary has already been shared. Refresh before editing."
        )
    if "originalText" in data and result["current_text"] != data["originalText"]:
        raise ApiError(
            409, "This summary was edited in another tab. Copy your edits and refresh."
        )
    cur.execute(
        """UPDATE ai_results SET reviewed_text = %s,
            review_status = CASE WHEN %s THEN 'approved' ELSE 'pending' END,
            reviewed_by = CASE WHEN %s THEN %s::uuid END,
            reviewed_at = CASE WHEN %s THEN now() END WHERE id = %s""",
        (text, approved, approved, user_id, approved, result["id"]),
    )
    return _meeting_details(cur, meeting, user_id)


def _review_action_draft(cur, event, meeting, draft_id, user_id):
    data = _body(event, {"reviewStatus", "description", "assigneeId", "dueAt"})
    status = data.get("reviewStatus")
    if status not in ("accepted", "rejected", "pending"):
        raise ApiError(
            400, "Choose whether to add, dismiss, or restore this suggestion."
        )
    cur.execute(
        """SELECT d.id, d.review_status, d.assignee_id, d.due_at, r.review_status AS summary_review
            FROM action_item_drafts d JOIN ai_results r ON r.id = d.source_result_id
            WHERE d.id = %s AND d.meeting_id = %s FOR UPDATE OF d, r""",
        (_uuid(draft_id), meeting["id"]),
    )
    draft = cur.fetchone()
    if not draft:
        raise ApiError(404, "Action-item draft not found.")
    if status == "pending" and "description" in data:
        if draft["review_status"] != "pending":
            raise ApiError(409, "This suggestion has already been reviewed.")
        description = _text(
            data["description"], "action item description", maximum=2000, required=True
        )
        assignee = draft["assignee_id"]
        due = draft["due_at"]
        if "assigneeId" in data:
            assignee = (
                _assignee(cur, meeting["id"], data["assigneeId"])
                if data["assigneeId"]
                else None
            )
        if "dueAt" in data:
            due = _timestamp(data["dueAt"], "due date") if data["dueAt"] else None
        cur.execute(
            "UPDATE action_item_drafts SET description = %s, assignee_id = %s, due_at = %s WHERE id = %s",
            (description, assignee, due, draft["id"]),
        )
        return _meeting_details(cur, meeting, user_id)
    if draft["review_status"] == status:
        return _meeting_details(cur, meeting, user_id)
    if status == "pending" and draft["review_status"] == "rejected":
        cur.execute(
            """UPDATE action_item_drafts SET review_status = 'pending', reviewed_by = NULL,
                reviewed_at = NULL WHERE id = %s""",
            (draft["id"],),
        )
        return _meeting_details(cur, meeting, user_id)
    if draft["review_status"] != "pending":
        raise ApiError(409, "This draft has already been reviewed.")
    if status == "accepted":
        if draft["summary_review"] != "approved":
            raise ApiError(409, "Approve the summary before adding its action items.")
        description = _text(
            data.get("description"),
            "action item description",
            maximum=2000,
            required=True,
        )
        assignee_id = _assignee(cur, meeting["id"], data.get("assigneeId"))
        due = _timestamp(data.get("dueAt"), "due date")
        cur.execute(
            """UPDATE action_item_drafts SET description = %s, assignee_id = %s, due_at = %s,
                review_status = 'accepted', reviewed_by = %s, reviewed_at = now() WHERE id = %s""",
            (description, assignee_id, due, user_id, draft["id"]),
        )
        cur.execute(
            """INSERT INTO action_items(meeting_id,created_by,assignee_id,description,due_at,source_draft_id)
                VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(source_draft_id) DO NOTHING""",
            (meeting["id"], user_id, assignee_id, description, due, draft["id"]),
        )
    else:
        cur.execute(
            """UPDATE action_item_drafts SET review_status = 'rejected', reviewed_by = %s,
                reviewed_at = now() WHERE id = %s""",
            (user_id, draft["id"]),
        )
    return _meeting_details(cur, meeting, user_id)


def _decision_description(event):
    data = _body(event, {"description"})
    return _text(
        data.get("description"),
        "decision",
        maximum=MAX_DECISION_CHARS,
        required=True,
    )


def _record_decision(cur, event, meeting, user_id):
    # Author and recorded time come from the verified identity and the database
    # clock; the meeting comes from the URL. None of them is accepted in the body.
    description = _decision_description(event)
    cur.execute(
        "INSERT INTO decisions (meeting_id, author_id, description) VALUES (%s, %s, %s)",
        (meeting["id"], user_id, description),
    )
    details = _meeting_details(cur, meeting, user_id)
    details["statusCode"] = 201
    return details


def _edit_decision(cur, event, meeting, decision_id, user_id):
    decision_id = _uuid(decision_id)
    description = _decision_description(event)
    # Matching on the URL's meeting stops a decision being changed through
    # another meeting's route. Author and recorded time are never rewritten.
    cur.execute(
        "UPDATE decisions SET description = %s WHERE id = %s AND meeting_id = %s RETURNING id",
        (description, decision_id, meeting["id"]),
    )
    if not cur.fetchone():
        raise ApiError(404, "Decision not found.")
    return _meeting_details(cur, meeting, user_id)

def _search(cur, event, user_id):
    params = event.get("queryStringParameters") or {}
    term = _text(params.get("q", ""), "search term", maximum=MAX_SEARCH_CHARS, required=True)
    # Treat the term literally: escape LIKE wildcards with "!".
    pattern = "%" + re.sub(r"([!%_])", r"!\1", term) + "%"
    # `visible` is the only source of meetings, so every branch is limited to
    # meetings the caller owns or participates in. Meetings being deleted are hidden.
    cur.execute(
        """WITH visible AS (
                SELECT m.id, m.title, m.starts_at FROM meetings m
                WHERE m.deletion_started_at IS NULL AND (m.owner_id = %(u)s OR EXISTS (
                    SELECT 1 FROM meeting_participants p
                    WHERE p.meeting_id = m.id AND p.user_id = %(u)s)))
            SELECT v.id AS "meetingId", v.title, v.starts_at AS "startsAt",
                'meeting'::text AS "matchType", left(v.title, 300) AS text,
                NULL::uuid AS "itemId"
                FROM visible v WHERE v.title ILIKE %(p)s ESCAPE '!'
            UNION ALL
            SELECT v.id, v.title, v.starts_at, 'decision', left(d.description, 300), d.id
                FROM visible v JOIN decisions d ON d.meeting_id = v.id
                WHERE d.description ILIKE %(p)s ESCAPE '!'
            UNION ALL
            SELECT v.id, v.title, v.starts_at, 'action_item', left(a.description, 300), a.id
                FROM visible v JOIN action_items a ON a.meeting_id = v.id
                WHERE a.description ILIKE %(p)s ESCAPE '!'
            ORDER BY "startsAt" DESC, "meetingId", "matchType", "itemId"
            LIMIT %(n)s""",
        {"u": user_id, "p": pattern, "n": SEARCH_LIMIT + 1},
    )
    rows = [dict(row) for row in cur.fetchall()]
    return response(
        200, {"results": rows[:SEARCH_LIMIT], "truncated": len(rows) > SEARCH_LIMIT}
    )

def _dispatch(cur, event, method, path, profile):
    user_id = profile["id"]
    if path == "/profile":
        if method == "GET":
            return response(200, {"profile": profile})
        if method == "PATCH":
            return _update_profile(cur, event, profile)
    elif path == "/users" and method == "GET":
        # Only public display names/IDs for the participant picker; no email,
        # notification preferences, Cognito subjects or account types.
        cur.execute(
            'SELECT id, display_name AS "displayName" FROM users ORDER BY display_name, id'
        )
        return response(
            200,
            {
                "users": [dict(row) for row in cur.fetchall()],
                "currentUserId": str(user_id),
            },
        )
    elif path == "/search" and method == "GET":
        return _search(cur, event, user_id)
    elif path == "/meetings":
        if method == "POST":
            return _create_meeting(cur, event, profile)
        if method == "GET":
            cur.execute(
                """SELECT m.id, m.title, m.starts_at AS "startsAt", m.ends_at AS "endsAt",
                    m.owner_id AS "ownerId", m.status, (m.owner_id = %s) AS "canManage",
                    (m.deletion_started_at IS NOT NULL) AS deleting
                    FROM meetings m WHERE m.owner_id = %s OR EXISTS (
                        SELECT 1 FROM meeting_participants p WHERE p.meeting_id = m.id AND p.user_id = %s)
                    ORDER BY m.starts_at DESC, m.id""",
                (user_id, user_id, user_id),
            )
            return response(200, {"meetings": [dict(row) for row in cur.fetchall()]})
    elif path == "/action-items" and method == "GET":
        # Items assigned to you, plus every item in meetings you own.
        cur.execute(
            ACTION_DETAIL_SELECT
            + """ WHERE a.assignee_id = %(user)s OR a.created_by = %(user)s
                OR m.owner_id = %(user)s ORDER BY a.due_at, a.id""",
            {"user": user_id},
        )
        return response(200, {"actionItems": [dict(row) for row in cur.fetchall()]})
    elif (match := re.fullmatch(r"/action-items/([^/]+)", path)) and method == "PATCH":
        return _update_action(cur, event, match[1], profile)
    elif (
        match := re.fullmatch(r"/meetings/([^/]+)/action-items", path)
    ) and method == "POST":
        meeting = _meeting(
            cur, match[1], user_id, owner_only=True, lock=True, editing=True
        )
        return _create_action(cur, event, meeting, user_id)
    elif match := re.fullmatch(
        r"/meetings/([^/]+)/recordings(?:/([^/]+)(/transcripts)?)?", path
    ):
        # Like notes, recordings and transcripts are managed only by the owner.
        # The lock orders these after (and so rejects them during) deletion.
        if match[2] is None and method == "POST":
            meeting = _meeting(
                cur, match[1], user_id, owner_only=True, lock=True, editing=True
            )
            return _start_recording_upload(cur, event, meeting, user_id)
        if match[2] is not None and match[3] is None and method == "PATCH":
            meeting = _meeting(
                cur, match[1], user_id, owner_only=True, lock=True, editing=True
            )
            return _finish_recording_upload(cur, meeting, match[2], user_id)
        if match[3] is not None and method == "POST":
            meeting = _meeting(
                cur, match[1], user_id, owner_only=True, lock=True, editing=True
            )
            return _retry_transcription(cur, meeting, match[2], user_id)
    elif match := re.fullmatch(r"/meetings/([^/]+)/summaries(?:/([^/]+))?", path):
        meeting = _meeting(
            cur, match[1], user_id, owner_only=True, lock=True, editing=True
        )
        if match[2] is None and method == "POST":
            return _generate_summary(cur, event, meeting, user_id)
        if match[2] is not None and method == "PATCH":
            return _review_summary(cur, event, meeting, match[2], user_id)
    elif (
        match := re.fullmatch(r"/meetings/([^/]+)/action-item-drafts/([^/]+)", path)
    ) and method == "PATCH":
        meeting = _meeting(
            cur, match[1], user_id, owner_only=True, lock=True, editing=True
        )
        return _review_action_draft(cur, event, meeting, match[2], user_id)
    elif match := re.fullmatch(r"/meetings/([^/]+)/decisions(?:/([^/]+))?", path):
        # Like notes and recordings, decisions are recorded only by the owner.
        # The lock orders these after (and so rejects them during) deletion.
        if (match[2] is None and method == "POST") or (
            match[2] is not None and method == "PATCH"
        ):
            meeting = _meeting(
                cur, match[1], user_id, owner_only=True, lock=True, editing=True
            )
            if match[2] is None:
                return _record_decision(cur, event, meeting, user_id)
            return _edit_decision(cur, event, meeting, match[2], user_id)
    elif (
        match := re.fullmatch(r"/meetings/([^/]+)/transcripts/([^/]+)", path)
    ) and method == "PATCH":
        meeting = _meeting(
            cur, match[1], user_id, owner_only=True, lock=True, editing=True
        )
        return _review_transcript(cur, event, meeting, match[2], user_id)
    elif match := re.fullmatch(
        r"/meetings/([^/]+)(?:/participants(?:/([^/]+))?)?", path
    ):
        parts = path.split("/")
        if len(parts) == 3 and method in ("GET", "PATCH", "DELETE"):
            meeting = _meeting(
                cur,
                match[1],
                user_id,
                owner_only=method != "GET",
                lock=method != "GET",
                editing=method == "PATCH",
            )
            if method == "DELETE":
                return _delete_meeting(cur, meeting)
            return (
                _meeting_details(cur, meeting, user_id)
                if method == "GET"
                else _update_meeting(cur, event, meeting)
            )
        if (len(parts) == 4 and method == "POST") or (
            len(parts) == 5 and method == "DELETE"
        ):
            meeting = _meeting(
                cur, match[1], user_id, owner_only=True, lock=True, editing=True
            )
            return _participants(cur, event, method, meeting, match[2])
    raise ApiError(404, "Endpoint not found.")


def lambda_handler(event, context):
    try:
        identity = _identity(event)
        method = event.get("httpMethod", "")
        # resource/pathParameters exclude API Gateway's deployment-stage prefix.
        path = event.get("resource") or event.get("path", "")
        for name, value in (event.get("pathParameters") or {}).items():
            path = path.replace("{" + name + "}", value)
        path = path.rstrip("/")
        with (
            _get_conn() as connection,
            connection.cursor(cursor_factory=RealDictCursor) as cur,
        ):
            profile = _profile(cur, identity)
            return _dispatch(cur, event, method, path, profile)
    except ApiError as error:
        return response(error.status, {"message": error.message})
    except Exception as error:  # noqa: BLE001 - Sanitize errors at the API boundary.
        # Never log request payloads, JWTs, connection strings or database errors
        # containing user values. Failed transactions are rolled back by psycopg2.
        logger.error(
            "Application request failed (%s)",
            type(error).__name__,
            extra={"request_id": getattr(context, "aws_request_id", None)},
        )
        return response(
            500, {"message": "We couldn't complete that request. Please try again."}
        )
