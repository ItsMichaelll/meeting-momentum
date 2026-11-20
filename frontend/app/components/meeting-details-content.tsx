"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createActionItem,
  deleteMeeting,
  fetchMeeting,
  fetchUsers,
  updateMeeting,
  type ActionItemInput,
  type MeetingDetails,
  type MeetingInput,
  type User,
} from "../lib/api";
import { sortForList } from "../lib/action-items";
import { meetingChanges } from "../lib/meeting-changes";
import { ActionItemCard } from "./action-item-card";
import { ActionItemForm } from "./action-item-form";
import { AuthGate } from "./auth-gate";
import { Icon } from "./icons";
import { MeetingDialog } from "./meeting-dialog";
import { MeetingForm } from "./meeting-form";
import { MeetingRecordings } from "./meeting-recordings";
import { SuccessNotice } from "./success-notice";
import { useUploadsInProgress } from "./upload-provider";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const statusLabel = (status: string) =>
  status === "in_progress"
    ? "In progress"
    : status.charAt(0).toUpperCase() + status.slice(1);

export function MeetingDetailsContent() {
  const id = useSearchParams().get("id") ?? "";
  const [meeting, setMeeting] = useState<MeetingDetails | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const prepare = useCallback(
    async (signal: AbortSignal) => {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          id,
        )
      )
        throw new Error(
          "Choose a meeting from the Meetings page to view its details.",
        );
      const [data, directory] = await Promise.all([
        fetchMeeting(id, signal),
        fetchUsers(signal),
      ]);
      if (!signal.aborted) {
        setMeeting(data.meeting);
        setUsers(directory.users);
      }
    },
    [id],
  );
  return (
    <AuthGate
      key={id}
      prepare={prepare}
      errorLink={{ href: "/meetings/", label: "Back to meetings" }}
    >
      {meeting && (
        <MeetingDetailView
          key={meeting.id}
          meeting={meeting}
          users={users}
          onChange={setMeeting}
        />
      )}
    </AuthGate>
  );
}

function MeetingDetailView({
  meeting,
  users,
  onChange,
}: {
  meeting: MeetingDetails;
  users: User[];
  onChange: (meeting: MeetingDetails) => void;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deletingRef = useRef(false);
  async function removeMeeting() {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deleteMeeting(meeting.id);
      router.replace("/meetings/");
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "Please try again.",
      );
      deletingRef.current = false;
      setDeletePending(false);
      // A partial failure leaves the meeting marked as deleting; show that
      // state so the owner can retry from the page.
      fetchMeeting(meeting.id).then(
        (data) => onChange(data.meeting),
        () => undefined,
      );
    }
  }
  const uploading = useUploadsInProgress(meeting.id);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  async function saveDetails(input: MeetingInput) {
    const changes = meetingChanges(meeting, input);
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      return;
    }
    const data = await updateMeeting(meeting.id, changes);
    onChange(data.meeting);
    setEditing(false);
    setNotice("Meeting updated");
  }
  return (
    <main id="main-content" className="page-width meeting-detail-page">
      <Link className="meeting-back" href="/meetings/">
        <span aria-hidden="true">←</span> Meetings
      </Link>
      <header className="meeting-detail-heading">
        <div>
          <span
            className={`meeting-status status-${meeting.deleting ? "deleting" : meeting.status}`}
          >
            {meeting.deleting ? "Deleting…" : statusLabel(meeting.status)}
          </span>
          <h1>{meeting.title}</h1>
          {meeting.description && (
            <p className="meeting-description">{meeting.description}</p>
          )}
        </div>
        {meeting.canManage && !meeting.deleting && (
          <div className="meeting-manage-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setNotice("");
                setEditing(true);
              }}
            >
              Edit meeting
            </button>
            <button
              type="button"
              className="button button-danger-outline"
              disabled={uploading}
              title={
                uploading
                  ? "Wait for the recording upload to finish."
                  : undefined
              }
              onClick={() => {
                setDeleteError("");
                setDeleting(true);
              }}
            >
              Delete meeting
            </button>
          </div>
        )}
      </header>
      {meeting.deleting && (
        <div className="auth-alert meeting-deleting-notice" role="status">
          <p>
            This meeting is being deleted and can&apos;t be changed.
            {meeting.canManage &&
              " Some recordings couldn't be removed yet; retry to finish."}
          </p>
          {meeting.canManage && (
            <button
              type="button"
              className="button button-danger"
              disabled={deletePending}
              onClick={() => void removeMeeting()}
            >
              {deletePending ? "Deleting…" : "Retry deletion"}
            </button>
          )}
          {!deleting && deleteError && <p role="alert">{deleteError}</p>}
        </div>
      )}
      {notice && (
        <SuccessNotice
          className="meeting-confirmation"
          title={notice}
          description={meeting.title}
          onDismiss={() => setNotice("")}
        />
      )}
      <div className="meeting-detail-layout">
        <div className="meeting-main-column">
          <section className="meeting-section" aria-labelledby="agenda-heading">
            <h2 id="agenda-heading">Agenda</h2>
            {meeting.agenda ? (
              <p className="meeting-text">{meeting.agenda}</p>
            ) : (
              <p className="meeting-empty-copy">No agenda added yet.</p>
            )}
          </section>
          <MeetingNotes meeting={meeting} onChange={onChange} />
          <MeetingRecordings meeting={meeting} onChange={onChange} />
          <section
            className="meeting-section"
            aria-labelledby="decisions-heading"
          >
            <div className="meeting-section-heading">
              <h2 id="decisions-heading">Decisions</h2>
              <span className="meeting-count">{meeting.decisions.length}</span>
            </div>
            {meeting.decisions.length ? (
              <ul className="meeting-record-list">
                {meeting.decisions.map((decision) => (
                  <li key={decision.id}>
                    <p className="meeting-text">{decision.description}</p>
                    <p className="meeting-record-meta">
                      {decision.authorName} ·{" "}
                      <time dateTime={decision.createdAt}>
                        {dateTime(decision.createdAt)}
                      </time>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meeting-empty-copy">No decisions recorded yet.</p>
            )}
          </section>
          <MeetingActionItems meeting={meeting} onChange={onChange} />
        </div>
        <aside className="meeting-side-column">
          <section
            className="meeting-section meeting-overview"
            aria-labelledby="when-heading"
          >
            <h2 id="when-heading">Meeting details</h2>
            <div className="meeting-schedule">
              <Icon name="calendar" size={20} />
              <div>
                <time dateTime={meeting.startsAt}>
                  {dateTime(meeting.startsAt)}
                </time>
                {meeting.endsAt && (
                  <p>
                    to{" "}
                    <time dateTime={meeting.endsAt}>
                      {dateTime(meeting.endsAt)}
                    </time>
                  </p>
                )}
                <p className="meeting-record-meta">
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </p>
              </div>
            </div>
            <dl className="meeting-owner-details">
              <dt>Organized by</dt>
              <dd>{meeting.ownerName}</dd>
            </dl>
          </section>
          <section
            className="meeting-section"
            aria-labelledby="participants-heading"
          >
            <div className="meeting-section-heading">
              <h2 id="participants-heading">Participants</h2>
              <span className="meeting-count">
                {meeting.participants.length}
              </span>
            </div>
            <ul className="meeting-people">
              {meeting.participants.map((user) => (
                <li key={user.id}>
                  <span className="person-avatar" aria-hidden="true">
                    {user.displayName.trim().charAt(0).toUpperCase()}
                  </span>
                  <span>
                    {user.displayName}
                    {user.isOwner && <small>Meeting owner</small>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
      {deleting && (
        <MeetingDialog
          title="Delete meeting?"
          pending={deletePending}
          onClose={() => {
            if (!deletingRef.current) setDeleting(false);
          }}
        >
          <div
            className="meeting-delete-confirmation"
            aria-busy={deletePending}
          >
            <p>
              Permanently delete “{meeting.title}” and its notes, decisions,
              action items, and recordings? This cannot be undone.
            </p>
            {deleteError && (
              <p className="auth-alert" role="alert">
                {deleteError}
              </p>
            )}
            <div className="meeting-manage-actions">
              <button
                type="button"
                className="button button-secondary"
                disabled={deletePending}
                autoFocus
                onClick={() => setDeleting(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={deletePending}
                onClick={() => void removeMeeting()}
              >
                {deletePending ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </div>
        </MeetingDialog>
      )}
      {editing && (
        <MeetingDialog
          title="Edit meeting"
          pending={pending}
          onClose={() => setEditing(false)}
        >
          <MeetingForm
            initial={meeting}
            users={users}
            ownerId={meeting.ownerId}
            onSave={saveDetails}
            onCancel={() => setEditing(false)}
            onPendingChange={setPending}
            submitLabel="Save changes"
          />
        </MeetingDialog>
      )}
    </main>
  );
}

function MeetingNotes({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const [notes, setNotes] = useState(meeting.notes);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const dirty = notes !== meeting.notes;
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  async function save() {
    if (busy.current || !dirty) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const data = await updateMeeting(meeting.id, { notes });
      onChange(data.meeting);
      setNotes(data.meeting.notes);
      setNotice("Notes saved");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save your notes. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <section
      className="meeting-section meeting-notes"
      aria-labelledby="notes-heading"
    >
      <h2 id="notes-heading">Notes</h2>
      {meeting.canManage && !meeting.deleting ? (
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          aria-busy={pending}
        >
          <label className="visually-hidden" htmlFor="meeting-notes">
            Meeting notes
          </label>
          <textarea
            id="meeting-notes"
            value={notes}
            maxLength={20000}
            rows={8}
            disabled={pending}
            placeholder="Add your meeting notes here."
            onChange={(event) => {
              setNotes(event.target.value);
              setNotice("");
            }}
          />
          {error && (
            <p className="auth-alert" role="alert">
              {error}
            </p>
          )}
          <div className="notes-actions">
            <span
              className={dirty ? "notes-status" : "notes-saved"}
              role="status"
              aria-atomic="true"
            >
              {dirty ? "Unsaved changes" : notice}
            </span>
            <div>
              {dirty && (
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={pending}
                  onClick={() => {
                    setNotes(meeting.notes);
                    setError("");
                  }}
                >
                  Discard changes
                </button>
              )}
              <button
                type="submit"
                className="button button-primary"
                disabled={pending || !dirty}
              >
                {pending ? "Saving…" : "Save notes"}
              </button>
            </div>
          </div>
        </form>
      ) : meeting.notes ? (
        <p className="meeting-text">{meeting.notes}</p>
      ) : (
        <p className="meeting-empty-copy">No notes added yet.</p>
      )}
    </section>
  );
}

function MeetingActionItems({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const [now] = useState(() => Date.now());
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const canAdd = meeting.canManage && !meeting.deleting;
  async function create(input: Partial<ActionItemInput>) {
    const data = await createActionItem(meeting.id, input as ActionItemInput);
    onChange(data.meeting);
    setCreating(false);
    setNotice("Action item added");
  }
  return (
    <section className="meeting-section" aria-labelledby="action-items-heading">
      <div className="meeting-section-heading">
        <h2 id="action-items-heading">Action items</h2>
        <span className="meeting-count">{meeting.actionItems.length}</span>
        {canAdd && (
          <button
            type="button"
            className="button button-secondary action-add"
            onClick={() => {
              setNotice("");
              setCreating(true);
            }}
          >
            <span aria-hidden="true">+</span> Add action item
          </button>
        )}
      </div>
      <p className="notes-saved" role="status" aria-atomic="true">
        {notice}
      </p>
      {meeting.actionItems.length ? (
        <ul className="meeting-record-list">
          {sortForList(meeting.actionItems).map((item) => (
            <li key={item.id}>
              <ActionItemCard
                item={item}
                now={now}
                people={meeting.participants}
                onChange={(updated) => {
                  setNotice("");
                  onChange({
                    ...meeting,
                    actionItems: meeting.actionItems.map((existing) =>
                      existing.id === updated.id ? updated : existing,
                    ),
                  });
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">
          {canAdd
            ? "No action items yet. Add one and assign it to a participant."
            : "No action items assigned yet."}
        </p>
      )}
      {creating && (
        <MeetingDialog
          title="New action item"
          pending={pending}
          onClose={() => setCreating(false)}
        >
          <ActionItemForm
            people={meeting.participants}
            onSave={create}
            onCancel={() => setCreating(false)}
            onPendingChange={setPending}
            submitLabel="Add action item"
          />
        </MeetingDialog>
      )}
    </section>
  );
}
