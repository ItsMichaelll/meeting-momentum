"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
import { MeetingDialog } from "./meeting-dialog";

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
  people,
  onChange,
}: {
  item: ActionItem;
  now: number;
  showMeeting?: boolean;
  // The meeting's participants, when already loaded; otherwise editing
  // loads them.
  people?: User[];
  onChange: (item: ActionItem) => void;
}) {
  const [updating, setUpdating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const overdue = isOverdue(item, now);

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

  return (
    <article
      className={`action-item${overdue ? " action-item-overdue" : ""}`}
      aria-labelledby={`action-${item.id}`}
      aria-busy={pending}
    >
      <div className="meeting-item-heading">
        <p id={`action-${item.id}`} className="meeting-text action-item-title">
          {item.description}
        </p>
        <div className="action-item-badges">
          {overdue && (
            <span className="meeting-status status-overdue">Overdue</span>
          )}
          <span className={`meeting-status status-${item.status}`}>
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
        <div>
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
        {item.updatedAt && (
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
      {item.progressNotes && !updating && (
        <div className="action-item-notes">
          <h4>Progress notes</h4>
          <p className="meeting-text">{item.progressNotes}</p>
        </div>
      )}
      {updating ? (
        <ProgressForm
          item={item}
          pending={pending}
          onSave={async (changes) => {
            if (await save(changes)) setUpdating(false);
          }}
          onCancel={() => {
            setUpdating(false);
            setError("");
          }}
        />
      ) : (
        (item.canUpdateProgress || item.canManage) && (
          <div className="action-item-actions">
            {item.canUpdateProgress && (
              <>
                {item.status === "completed" ? (
                  <button
                    type="button"
                    className="button button-quiet"
                    disabled={pending}
                    onClick={() => void save({ status: "in_progress" })}
                  >
                    Reopen
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={pending}
                    onClick={() => void save({ status: "completed" })}
                  >
                    Mark complete
                  </button>
                )}
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={pending}
                  onClick={() => {
                    setError("");
                    setUpdating(true);
                  }}
                >
                  Update progress
                </button>
              </>
            )}
            {item.canManage && (
              <>
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={pending}
                  onClick={() => {
                    setError("");
                    setEditing(true);
                  }}
                >
                  Edit
                </button>
                {item.status === "cancelled" ? (
                  <button
                    type="button"
                    className="button button-quiet"
                    disabled={pending}
                    onClick={() => void save({ status: "open" })}
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button button-quiet action-item-cancel"
                    disabled={pending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Cancel “${item.description}”? It will no longer count toward ${item.assigneeName}'s progress.`,
                        )
                      )
                        void save({ status: "cancelled" });
                    }}
                  >
                    Cancel item
                  </button>
                )}
              </>
            )}
          </div>
        )
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <EditActionItemDialog
          item={item}
          people={people}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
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

function ProgressForm({
  item,
  pending,
  onSave,
  onCancel,
}: {
  item: ActionItem;
  pending: boolean;
  onSave: (changes: ActionItemChanges) => Promise<void>;
  onCancel: () => void;
}) {
  const [status, setStatus] = useState<ActionItemStatus>(item.status);
  const [notes, setNotes] = useState(item.progressNotes);
  const statusId = `action-status-${item.id}`;
  const notesId = `action-notes-${item.id}`;
  return (
    <form
      className="auth-form action-progress-form"
      onSubmit={(event) => {
        event.preventDefault();
        const changes: ActionItemChanges = {};
        if (status !== item.status) changes.status = status;
        if (notes !== item.progressNotes) changes.progressNotes = notes;
        if (Object.keys(changes).length === 0) onCancel();
        else void onSave(changes);
      }}
    >
      <fieldset disabled={pending}>
        <div className="auth-field">
          <label htmlFor={statusId}>Status</label>
          <select
            id={statusId}
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as ActionItemStatus)
            }
          >
            <option value="open">Open</option>
            <option value="in_progress">In progress</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        <div className="auth-field">
          <label htmlFor={notesId}>Progress notes</label>
          <textarea
            id={notesId}
            value={notes}
            rows={3}
            maxLength={20000}
            placeholder="What's done, what's next, anything blocking?"
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      </fieldset>
      <div className="meeting-form-actions">
        <button
          type="button"
          className="button button-quiet"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={pending}
        >
          {pending ? "Saving…" : "Save progress"}
        </button>
      </div>
    </form>
  );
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
  const [loaded, setLoaded] = useState<User[] | null>(people ?? null);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    if (people) return;
    const controller = new AbortController();
    fetchMeeting(item.meetingId, controller.signal).then(
      (data) => setLoaded(data.meeting.participants),
      (error) => {
        if (!controller.signal.aborted)
          setLoadError(
            error instanceof Error ? error.message : "Please try again.",
          );
      },
    );
    return () => controller.abort();
  }, [people, item.meetingId]);
  return (
    <MeetingDialog title="Edit action item" pending={pending} onClose={onClose}>
      {loaded ? (
        <ActionItemForm
          initial={item}
          people={loaded}
          submitLabel="Save changes"
          onPendingChange={setPending}
          onCancel={onClose}
          onSave={async (changes) => {
            if (Object.keys(changes).length === 0) {
              onClose();
              return;
            }
            const data = await updateActionItem(item.id, changes);
            onSaved(data.actionItem);
          }}
        />
      ) : loadError ? (
        <p className="auth-alert" role="alert">
          {loadError}
        </p>
      ) : (
        <p className="meeting-empty-copy" role="status">
          Loading participants…
        </p>
      )}
    </MeetingDialog>
  );
}
