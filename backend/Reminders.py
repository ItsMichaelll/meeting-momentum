"""Send one action-item reminder when its EventBridge Scheduler schedule fires.

The reminder is checked again before sending, because the item, its assignee
or their preferences may have changed since it was scheduled. A reminder marked
"sent" was accepted by SNS for delivery; SNS does not report whether an email
arrived or was read, so neither is recorded.
"""

import logging
import os
from datetime import timezone

from botocore.exceptions import BotoCoreError, ClientError
from psycopg2.extras import RealDictCursor

import Handler

logger = logging.getLogger(__name__)

# SNS email subjects are limited to 100 characters.
MAX_SUBJECT_CHARS = 100


def _due_text(due_at):
    # Schedules and emails both use UTC, so a reminder reads the same
    # wherever the recipient is.
    return due_at.astimezone(timezone.utc).strftime("%a, %b %d, %Y at %H:%M UTC")


def _message(row):
    status = "In progress" if row["item_status"] == "in_progress" else "Open"
    lines = [
        f"Hi {row['display_name']},",
        "",
        "This is a reminder that an action item assigned to you is due soon.",
        "",
        f"Action item: {row['description']}",
        f"Meeting: {row['meeting_title']}",
        f"Due: {_due_text(row['due_at'])}",
        f"Status: {status}",
    ]
    site = os.environ.get("SITE_URL", "").rstrip("/")
    if site:
        lines += ["", f"Update its progress: {site}/action-items/"]
    lines += [
        "",
        "You're receiving this because deadline reminders are turned on in your "
        "Meeting Momentum profile. You can turn them off there at any time.",
    ]
    return "\n".join(lines)


def _skip_reason(row):
    if row["item_status"] not in ("open", "in_progress"):
        return "Not sent: the action item was completed or cancelled."
    if row["assignee_id"] != row["recipient_id"]:
        return "Not sent: the action item was reassigned."
    if not row["notifications_enabled"]:
        return "Not sent: reminders were turned off."
    if row["deleting"]:
        return "Not sent: the meeting is being deleted."
    return None


def _record(cur, reminder_id, status, message=None):
    cur.execute(
        """UPDATE reminders SET status = %s, error_message = %s,
            sent_at = CASE WHEN %s = 'sent' THEN now() END WHERE id = %s""",
        (status, message, status, reminder_id),
    )
    return {"status": status}


def lambda_handler(event, context):
    try:
        reminder_id = Handler._uuid((event or {}).get("reminderId"))
    except Handler.ApiError:
        logger.warning("Ignoring a reminder event without a valid reminder id.")
        return {"status": "ignored"}

    with (
        Handler._get_conn() as connection,
        connection.cursor(cursor_factory=RealDictCursor) as cur,
    ):
        cur.execute(
            """SELECT r.id, r.status, r.recipient_id, a.assignee_id,
                    a.status AS item_status, a.description, a.due_at,
                    m.title AS meeting_title,
                    (m.deletion_started_at IS NOT NULL) AS deleting,
                    u.display_name, u.notifications_enabled, u.sns_subscription_arn
                FROM reminders r JOIN action_items a ON a.id = r.action_item_id
                JOIN meetings m ON m.id = a.meeting_id
                JOIN users u ON u.id = r.recipient_id
                WHERE r.id = %s FOR UPDATE OF r""",
            (reminder_id,),
        )
        row = cur.fetchone()
        # Gone (its meeting was deleted), or already handled: Scheduler can
        # deliver an invocation more than once, so never send twice.
        if row is None or row["status"] != "scheduled":
            return {"status": "ignored"}
        reason = _skip_reason(row)
        if reason:
            return _record(cur, reminder_id, "cancelled", reason)

        # SNS silently drops messages for an unconfirmed subscription, so
        # record why instead of claiming the reminder went out.
        subscription = Handler._subscription_status(row["sns_subscription_arn"])
        if subscription == "pending":
            return _record(
                cur,
                reminder_id,
                "failed",
                "Not sent: the notification email hasn't been confirmed yet.",
            )
        if subscription == "unsubscribed":
            return _record(
                cur,
                reminder_id,
                "failed",
                "Not sent: the notification email is no longer subscribed.",
            )

        try:
            # The filter policy on each subscription matches recipientId, so
            # only the assignee's own address receives this message.
            Handler._sns().publish(
                TopicArn=os.environ["REMINDER_TOPIC_ARN"],
                Subject=f"Reminder: action item due {_due_text(row['due_at'])}"[
                    :MAX_SUBJECT_CHARS
                ],
                Message=_message(row),
                MessageAttributes={
                    "recipientId": {
                        "DataType": "String",
                        "StringValue": str(row["recipient_id"]),
                    }
                },
            )
        except (ClientError, BotoCoreError, KeyError) as error:
            code = Handler._error_code(error)
            logger.warning("Reminder publish failed (%s)", code)
            return _record(
                cur, reminder_id, "failed", f"SNS didn't accept the reminder ({code})."
            )
        return _record(cur, reminder_id, "sent")
