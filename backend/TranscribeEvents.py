"""Save Amazon Transcribe results when EventBridge reports a finished job."""

import logging

from botocore.exceptions import BotoCoreError, ClientError
from psycopg2.extras import RealDictCursor

import Handler

logger = logging.getLogger(__name__)

# Kept here for existing imports; the formatting lives in Handler so the API
# can save results itself when a completion event is missed.
transcript_text = Handler.transcript_text


def _failure_reason(job_name):
    try:
        job = Handler._transcribe().get_transcription_job(
            TranscriptionJobName=job_name
        )["TranscriptionJob"]
        return job.get("FailureReason") or ""
    except (ClientError, BotoCoreError, KeyError):
        return ""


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
        # A queued attempt is one whose start response was lost; this event
        # shows AWS accepted it. Anything else was already settled, since
        # EventBridge may deliver an event more than once.
        if result["processing_status"] not in ("queued", "processing"):
            return {"updated": False}
        reason = _failure_reason(job_name) if status == "FAILED" else ""
        Handler._settle_transcription(cur, result, status, reason)
    return {"updated": True}
