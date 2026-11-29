"use client";

import { PendingLabel } from "./pending-label";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  fetchMeeting,
  updateActionItem,
  type ActionItem,
  type ActionItemChanges,
  type ActionItemStatus,
  type User,
} from "../lib/api";
import { dueLabel, isOverdue } from "../lib/action-items";
import { ActionItemForm } from "./action-item-form";
import { Icon } from "./icons";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export const actionStatusLabel = (status: string) =>
  status === "in_progress"
    ? "In progress"
    : status.charAt(0).toUpperCase() + status.slice(1);

const meetingUrl = (id: string) =>
  `/meetings/details/?id=${encodeURIComponent(id)}`;

export function ActionItemCard({
  item,
  now,
  showMeeting = false,
  inMeeting = false,
  people,
  onChange,
}: {
  item: ActionItem;
  now: number;
  showMeeting?: boolean;
  inMeeting?: boolean;
  // The meeting's participants, when already loaded; otherwise editing
  // loads them.
  people?: User[];
  onChange: (item: ActionItem) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLElement>(null);
  const keepItem = useRef<HTMLButtonElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const focusAfterStatusChange = useRef<ActionItemStatus | null>(null);
  const overdue = isOverdue(item, now);
  const Title = inMeeting ? "h3" : "p";
  const showUpdated = !inMeeting || item.updatedAt !== item.createdAt;

  useLayoutEffect(() => {
    if ((inMeeting || cancelling) && error && !pending)
      errorMessage.current?.focus();
    if (!cancelling && !pending && focusAfterStatusChange.current) {
      const status = focusAfterStatusChange.current;
      focusAfterStatusChange.current = null;
      if (item.status === status) title.current?.focus();
    }
  }, [cancelling, error, inMeeting, item.status, pending]);
  useLayoutEffect(() => {
    if (cancelling) keepItem.current?.focus();
  }, [cancelling]);

  useLayoutEffect(() => {
    if (!editing && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editTrigger.current?.focus();
    }
  }, [editing]);

  function closeCancellation() {
    setError("");
    setCancelling(false);
  }

  async function save(changes: ActionItemChanges) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const data = await updateActionItem(item.id, changes);
      onChange(data.actionItem);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.");
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function changeStatus(status: ActionItemStatus) {
    if (busy.current) return;
    focusAfterStatusChange.current = status;
    if ((await save({ status })) && cancelling) setCancelling(false);
  }

  return (
    <article
      className={`action-item${overdue ? " action-item-overdue" : ""}`}
      aria-labelledby={`action-${item.id}`}
      aria-busy={pending}
    >
      <div className="meeting-item-heading">
        <Title
          id={`action-${item.id}`}
          className="meeting-text action-item-title"
          tabIndex={-1}
          ref={(node) => {
            title.current = node;
          }}
        >
          {item.description}
        </Title>
        <div className="action-item-badges">
          {overdue && (
            <span className="meeting-status status-overdue">Overdue</span>
          )}
          <span
            className={`meeting-status status-${item.status}`}
            aria-live="polite"
          >
            {actionStatusLabel(item.status)}
          </span>
        </div>
      </div>
      <dl className="action-item-details">
        {showMeeting && (
          <div>
            <dt>Meeting</dt>
            <dd>
              <Link href={meetingUrl(item.meetingId)}>{item.meetingTitle}</Link>
            </dd>
          </div>
        )}
        <div>
          <dt>Assigned to</dt>
          <dd>
            {item.assigneeName}
            {item.assignedToMe && " (you)"}
          </dd>
        </div>
        <div className="action-item-due">
          <dt>Due</dt>
          <dd>
            <time dateTime={item.dueAt}>{dateTime(item.dueAt)}</time>
            {item.status !== "completed" && item.status !== "cancelled" && (
              <small>{dueLabel(item, now)}</small>
            )}
          </dd>
        </div>
        {item.completedAt && (
          <div>
            <dt>Completed</dt>
            <dd>
              <time dateTime={item.completedAt}>
                {dateTime(item.completedAt)}
              </time>
            </dd>
          </div>
        )}
        <div>
          <dt>Created by</dt>
          <dd>
            {item.createdByName}
            {item.createdByMe && " (you)"}
            {item.createdAt && (
              <small>
                <time dateTime={item.createdAt}>
                  {dateTime(item.createdAt)}
                </time>
              </small>
            )}
          </dd>
        </div>
        {showUpdated && item.updatedAt && (
          <div>
            <dt>Last updated</dt>
            <dd>
              <time dateTime={item.updatedAt}>{dateTime(item.updatedAt)}</time>
            </dd>
          </div>
        )}
        {item.reminderStatus && (
          <div>
            <dt>Email reminder</dt>
            <dd className={`reminder-${item.reminderStatus}`}>
              <ReminderStatusText item={item} />
            </dd>
          </div>
        )}
      </dl>
      {item.progressNotes && (
        <div className="action-item-notes">
          <h4>Progress notes</h4>
          <p className="meeting-text">{item.progressNotes}</p>
        </div>
      )}
      {(item.canUpdateProgress || item.canManage) && (
        <div className="action-item-actions">
          {item.canUpdateProgress &&
            (item.status === "completed" ? (
              <button
                type="button"
                className={
                  inMeeting ? "button button-secondary" : "button button-quiet"
                }
                disabled={pending}
                onClick={() => void changeStatus("in_progress")}
              >
                {inMeeting ? "Reopen item" : "Reopen"}
              </button>
            ) : (
              <button
                type="button"
                className="button button-primary"
                disabled={pending}
                onClick={() => void changeStatus("completed")}
              >
                {inMeeting && <Icon name="check" size={16} />}
                Mark complete
              </button>
            ))}
          <MeetingDialogTrigger
            className="button button-secondary"
            ref={editTrigger}
            disabled={pending}
            onClick={() => {
              setError("");
              setEditing(true);
            }}
          >
            <Icon name="pencil" size={16} />
            Edit item
          </MeetingDialogTrigger>
          {item.canManage &&
            (item.status === "cancelled" ? (
              <button
                type="button"
                className={
                  inMeeting ? "button button-secondary" : "button button-quiet"
                }
                disabled={pending}
                onClick={() => void changeStatus("open")}
              >
                {inMeeting ? "Restore item" : "Restore"}
              </button>
            ) : (
              <MeetingDialogTrigger
                className="button button-quiet action-item-cancel"
                disabled={pending}
                onClick={() => {
                  setError("");
                  setCancelling(true);
                }}
              >
                Cancel item
              </MeetingDialogTrigger>
            ))}
        </div>
      )}
      {error && !cancelling && (
        <p
          className="auth-alert action-item-error"
          role="alert"
          ref={errorMessage}
          tabIndex={inMeeting ? -1 : undefined}
        >
          {error}
        </p>
      )}
      {cancelling && (
        <MeetingDialog
          title="Cancel action item?"
          closeLabel="Close cancellation"
          pending={pending}
          onClose={closeCancellation}
        >
          <div className="action-item-cancel-confirmation" aria-busy={pending}>
            <p>
              “{item.description}” will stop counting toward{" "}
              {item.assignedToMe ? "your" : `${item.assigneeName}’s`} progress.
            </p>
            {error && (
              <p className="auth-alert" ref={errorMessage} tabIndex={-1}>
                {error}
              </p>
            )}
            <div className="meeting-manage-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={pending}
                ref={keepItem}
                onClick={closeCancellation}
              >
                Keep item
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={pending}
                onClick={() => void changeStatus("cancelled")}
              >
                <PendingLabel
                  label="Cancel item"
                  pending={pending}
                  pendingLabel="Cancelling…"
                />
              </button>
            </div>
          </div>
        </MeetingDialog>
      )}
      {editing && (
        <EditActionItemDialog
          item={item}
          people={people}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            restoreEditFocus.current = true;
            onChange(updated);
            setEditing(false);
          }}
        />
      )}
    </article>
  );
}

// "Sent" means the email service accepted the reminder; whether it was
// delivered or read isn't known.
function ReminderStatusText({ item }: { item: ActionItem }) {
  switch (item.reminderStatus) {
    case "scheduled":
    case "pending":
      return item.reminderScheduledFor ? (
        <>
          Scheduled for{" "}
          <time dateTime={item.reminderScheduledFor}>
            {dateTime(item.reminderScheduledFor)}
          </time>
        </>
      ) : (
        <>Scheduled</>
      );
    case "sent":
      return (
        <>
          Sent to the email service
          {item.reminderSentAt && (
            <small>
              <time dateTime={item.reminderSentAt}>
                {dateTime(item.reminderSentAt)}
              </time>
            </small>
          )}
        </>
      );
    case "failed":
      return <>{item.reminderError ?? "Not sent."}</>;
    case "cancelled":
      return (
        <>
          Cancelled
          {item.reminderError && <small>{item.reminderError}</small>}
        </>
      );
    default:
      return null;
  }
}

function EditActionItemDialog({
  item,
  people,
  onClose,
  onSaved,
}: {
  item: ActionItem;
  people?: User[];
  onClose: () => void;
  onSaved: (item: ActionItem) => void;
}) {
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState<User[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const participants = people ?? loaded;
  const needsParticipants = item.canManage && !participants;
  useEffect(() => {
    if (people || !item.canManage) return;
    const controller = new AbortController();
    fetchMeeting(item.meetingId, controller.signal).then(
      (data) => setLoaded(data.meeting.participants),
      () => {
        if (!controller.signal.aborted) setLoadFailed(true);
      },
    );
    return () => controller.abort();
  }, [people, item.canManage, item.meetingId, loadAttempt]);
  return (
    <MeetingDialog title="Edit action item" pending={pending} onClose={onClose}>
      <ActionItemForm
        initial={item}
        editProgress
        people={participants}
        participantsNotice={
          needsParticipants &&
          (loadFailed ? (
            <div className="auth-alert">
              <p role="alert">
                Participants couldn’t load. Retry to change the assignee.
              </p>
              <button
                type="button"
                className="button button-quiet"
                onClick={(event) => {
                  event.currentTarget.form?.querySelector("textarea")?.focus();
                  setLoadFailed(false);
                  setLoadAttempt((attempt) => attempt + 1);
                }}
              >
                Retry loading participants
              </button>
            </div>
          ) : (
            <p className="auth-hint" role="status">
              Loading participants…
            </p>
          ))
        }
        submitLabel="Save changes"
        onPendingChange={setPending}
        onCancel={onClose}
        onSave={async (changes) => {
          const data = await updateActionItem(item.id, changes);
          onSaved(data.actionItem);
        }}
      />
    </MeetingDialog>
  );
}
