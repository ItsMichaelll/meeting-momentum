"""Save Amazon Transcribe results when EventBridge reports a finished job."""

import json
import logging

from botocore.exceptions import BotoCoreError, ClientError
from psycopg2.extras import RealDictCursor

import Handler

logger = logging.getLogger(__name__)
MAX_REASON_CHARS = 500


def _timestamp(seconds):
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
                f"[{_timestamp(segment.get('start_time'))}] "
                f"{_speaker(segment.get('speaker_label'))}{text}"
            )
    if lines:
        return "\n".join(lines)
    return " ".join(
        (item.get("transcript") or "").strip()
        for item in results.get("transcripts") or []
    ).strip()


def _failure_reason(job_name):
    try:
        job = Handler._transcribe().get_transcription_job(
            TranscriptionJobName=job_name
        )["TranscriptionJob"]
        reason = (job.get("FailureReason") or "").strip()
    except (ClientError, BotoCoreError, KeyError):
        reason = ""
    if not reason:
        return "Transcription failed. Please try again."
    return f"Transcription failed: {reason}"[:MAX_REASON_CHARS]


def lambda_handler(event, context):
    detail = event.get("detail") or {}
    job_name = detail.get("TranscriptionJobName")
    status = detail.get("TranscriptionJobStatus")
    if not isinstance(job_name, str) or status not in ("COMPLETED", "FAILED"):
        logger.warning("Ignoring an unexpected Transcribe event.")
        return {"updated": False}

    with (
        Handler._get_conn() as connection,
        connection.cursor(cursor_factory=RealDictCursor) as cur,
    ):
        cur.execute(
            """SELECT id, processing_status, result_s3_bucket, result_s3_key
                FROM ai_results
                WHERE external_job_id = %s AND kind = 'transcript' FOR UPDATE""",
            (job_name,),
        )
        result = cur.fetchone()
        if result is None:
            # The request that started the job may not have committed yet.
            # Raising makes Lambda retry this event a little later.
            raise LookupError("No transcript record exists for this job yet.")
        if result["processing_status"] != "processing":
            # EventBridge may deliver an event more than once.
            return {"updated": False}

        if status == "COMPLETED":
            stored = Handler._s3().get_object(
                Bucket=result["result_s3_bucket"], Key=result["result_s3_key"]
            )
            text = transcript_text(json.loads(stored["Body"].read()))
            if text:
                cur.execute(
                    """UPDATE ai_results SET processing_status = 'succeeded',
                        result_text = %s WHERE id = %s""",
                    (text, result["id"]),
                )
                return {"updated": True}
            error_message = "No speech was detected in this recording."
        else:
            error_message = _failure_reason(job_name)
        cur.execute(
            """UPDATE ai_results SET processing_status = 'failed',
                error_message = %s WHERE id = %s""",
            (error_message, result["id"]),
        )
    return {"updated": True}
