"""Keep video calls in sync with Chime events and finished S3 recordings."""

from datetime import datetime, timezone
import logging
import os
import re
from urllib.parse import unquote_plus
from uuid import uuid4

from psycopg2.extras import RealDictCursor

import Handler

logger = logging.getLogger(__name__)

UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
RECORDING_KEY = re.compile(
    rf"{Handler.VIDEO_RECORDING_PREFIX}/({UUID_PATTERN})/({UUID_PATTERN})/.+\.mp4"
)


def _save_recording(cur, bucket, key, size):
    match = RECORDING_KEY.fullmatch(key)
    if bucket != os.environ["MEDIA_BUCKET"] or not match:
        logger.warning("Ignoring an unexpected recording object.")
        return False
    meeting_id, call_id = match.groups()
    # The same lock order as the API, so this can't race a meeting deletion.
    cur.execute(
        "SELECT deletion_started_at FROM meetings WHERE id = %s FOR UPDATE",
        (meeting_id,),
    )
    meeting = cur.fetchone()
    cur.execute(
        "SELECT * FROM video_calls WHERE id = %s AND meeting_id = %s FOR UPDATE",
        (call_id, meeting_id),
    )
    call = cur.fetchone()
    if not meeting or meeting["deletion_started_at"] or not call:
        # The meeting was deleted while Chime was still building this file.
        Handler._s3().delete_object(Bucket=bucket, Key=key)
        return False
    # S3 may deliver an event more than once.
    if call["recording_file_id"]:
        return False
    file_id = str(uuid4())
    label = datetime.now(timezone.utc).strftime("%Y-%m-%d %H%M UTC")
    cur.execute(
        """INSERT INTO uploaded_files (id, meeting_id, uploaded_by, kind, original_name,
            content_type, size_bytes, s3_bucket, s3_key, upload_status)
            VALUES (%s, %s, %s, 'recording', %s, 'video/mp4', %s, %s, %s, 'uploaded')""",
        (
            file_id,
            meeting_id,
            call["started_by"],
            f"Video call {label}.mp4",
            size,
            bucket,
            key,
        ),
    )
    cur.execute(
        """UPDATE video_calls SET recording_status = 'ready', recording_file_id = %s
            WHERE id = %s""",
        (file_id, call_id),
    )
    Handler._start_transcription(
        cur,
        meeting_id,
        {"id": file_id, "s3_bucket": bucket, "s3_key": key},
        call["started_by"],
    )
    return True


def _apply_chime_event(cur, detail):
    event_type = detail.get("eventType")
    if event_type == "chime:MeetingEnded":
        # Ending a call updates its meeting, so lock in the API's order.
        cur.execute(
            """SELECT m.id FROM meetings m JOIN video_calls c ON c.meeting_id = m.id
                WHERE c.chime_meeting_id = %s FOR UPDATE OF m""",
            (detail.get("meetingId"),),
        )
        cur.execute(
            "SELECT id FROM video_calls WHERE chime_meeting_id = %s AND status = 'active' FOR UPDATE",
            (detail.get("meetingId"),),
        )
        call = cur.fetchone()
        if not call:
            return False
        Handler._mark_video_call_ended(cur, call["id"])
        return True
    if event_type == "chime:MediaPipelinePermanentFailure":
        pipeline_id = detail.get("mediaPipelineId")
        cur.execute(
            """UPDATE video_calls SET recording_status = 'failed'
                WHERE (capture_pipeline_id = %s OR concatenation_pipeline_id = %s)
                    AND recording_status IN ('recording', 'processing')""",
            (pipeline_id, pipeline_id),
        )
        return cur.rowcount > 0
    logger.warning("Ignoring an unexpected Chime event.")
    return False


def lambda_handler(event, context):
    updated = 0
    with (
        Handler._get_conn() as connection,
        connection.cursor(cursor_factory=RealDictCursor) as cur,
    ):
        for record in event.get("Records") or []:
            stored = record["s3"]
            if _save_recording(
                cur,
                stored["bucket"]["name"],
                unquote_plus(stored["object"]["key"]),
                stored["object"]["size"],
            ):
                updated += 1
        if event.get("source") == "aws.chime":
            updated += int(_apply_chime_event(cur, event.get("detail") or {}))
    return {"updated": updated}
