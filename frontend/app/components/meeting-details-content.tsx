"use client";

import { PendingLabel } from "./pending-label";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
import {
  meetingChanges,
  upsertMeetingItem,
  type ApplyMeetingPatch,
} from "../lib/meeting-changes";
import { ActionItemCard } from "./action-item-card";
import { ActionItemForm } from "./action-item-form";
import { AuthGate } from "./auth-gate";
import { Icon } from "./icons";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";
import { MeetingDecisions } from "./meeting-decisions";
import { MeetingForm, type MeetingEditSection } from "./meeting-form";
import { MeetingRecordings } from "./meeting-recordings";
import { MeetingSummaries } from "./meeting-summaries";
import { MeetingVideo } from "./meeting-video";
import { SuccessNotice } from "./success-notice";
import { useUploadsInProgress } from "./upload-provider";

const statusLabel = (status: string) =>
  status === "in_progress"
    ? "In progress"
    : status.charAt(0).toUpperCase() + status.slice(1);

type MeetingFields = Parameters<typeof updateMeeting>[1];
const editorCopy = {
  meeting: { title: "Edit meeting", notice: "Meeting updated" },
  schedule: { title: "Edit schedule", notice: "Schedule updated" },
  participants: { title: "Edit participants", notice: "Participants updated" },
};

function MeetingHeaderActions({
  uploading,
  onEdit,
  onDelete,
}: {
  uploading: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const uploadHint = useId();

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const menu = disclosure.current;
      if (
        menu?.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      ) {
        menu.open = false;
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, []);

  function closeActions() {
    if (disclosure.current) disclosure.current.open = false;
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className="meeting-header-actions">
      <MeetingDialogTrigger
        className="button button-secondary"
        onClick={onEdit}
      >
        <Icon name="pencil" size={16} />
        Edit meeting
      </MeetingDialogTrigger>
      <details
        className="meeting-actions-disclosure"
        ref={disclosure}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            event.currentTarget.open = false;
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && event.currentTarget.open) {
            event.preventDefault();
            closeActions();
          }
        }}
      >
        <summary aria-label="More meeting actions" ref={trigger}>
          <Icon name="more" size={19} />
        </summary>
        <div className="meeting-actions-popover">
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={uploading}
            aria-describedby={uploading ? uploadHint : undefined}
            onClick={() => {
              closeActions();
              onDelete();
            }}
          >
            <Icon name="trash" size={17} />
            Delete meeting
          </button>
          {uploading && (
            <p id={uploadHint}>Wait for the recording upload to finish.</p>
          )}
        </div>
      </details>
    </div>
  );
}

function MeetingSchedule({
  startsAt,
  endsAt,
}: Pick<MeetingDetails, "startsAt" | "endsAt">) {
  const start = new Date(startsAt);
  const end = endsAt ? new Date(endsAt) : null;
  const dates = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const times = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const zoneNames = new Intl.DateTimeFormat(undefined, {
    timeZoneName: "long",
  });
  const zoneName = (date: Date) =>
    zoneNames.formatToParts(date).find(({ type }) => type === "timeZoneName")
      ?.value;
  const startDay = dates.format(start);
  const startZone = zoneName(start);
  const endZone = end && zoneName(end);
  const sameDay = !end || startDay === dates.format(end);
  const sameZone =
    !end ||
    (startZone === endZone &&
      start.getTimezoneOffset() === end.getTimezoneOffset());

  return (
    <div className="meeting-schedule">
      <Icon name="calendar" size={20} />
      <div className="meeting-schedule-copy">
        {sameDay && (
          <p className="meeting-schedule-date">
            <time dateTime={startsAt}>{startDay}</time>
          </p>
        )}
        {!end ? (
          <p>
            Starts at <time dateTime={startsAt}>{times.format(start)}</time>
          </p>
        ) : sameDay && sameZone ? (
          <p>{times.formatRange(start, end)}</p>
        ) : (
          <dl className="meeting-schedule-endpoints">
            <div>
              <dt>Starts</dt>
              <dd>
                <time dateTime={startsAt}>
                  {!sameDay && <span>{startDay}</span>}
                  <span>{times.format(start)}</span>
                </time>
                {!sameZone && (
                  <span className="meeting-schedule-zone">{startZone}</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Ends</dt>
              <dd>
                <time dateTime={endsAt ?? undefined}>
                  {!sameDay && <span>{dates.format(end)}</span>}
                  <span>{times.format(end)}</span>
                </time>
                {!sameZone && (
                  <span className="meeting-schedule-zone">{endZone}</span>
                )}
              </dd>
            </div>
          </dl>
        )}
        {sameZone && <p className="meeting-schedule-zone">{startZone}</p>}
      </div>
    </div>
  );
}

export function MeetingDetailsContent() {
  const id = useSearchParams().get("id") ?? "";
  const validId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const [meeting, setMeeting] = useState<MeetingDetails | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const applyMeetingPatch = useCallback<ApplyMeetingPatch>(
    (patch) => {
      setMeeting((current) =>
        current?.id === id ? { ...current, ...patch(current) } : current,
      );
    },
    [id],
  );
  const applyMeetingChange = useCallback(
    (updated: MeetingDetails, changes: MeetingFields) => {
      setMeeting((current) => {
        if (current?.id !== updated.id) return current;
        const { participantIds, ...fields } = changes;
        const savedFields = Object.fromEntries(
          (Object.keys(fields) as (keyof typeof fields)[]).map((field) => [
            field,
            updated[field],
          ]),
        );
        return {
          ...current,
          ...savedFields,
          participants:
            participantIds === undefined
              ? current.participants
              : updated.participants,
        };
      });
    },
    [],
  );
  const refreshSummaries = useCallback(
    (
      summaries: MeetingDetails["summaries"],
      sourceTranscriptIds: readonly string[],
    ) => {
      const updated = new Set(sourceTranscriptIds);
      const received = summaries?.filter((summary) =>
        updated.has(summary.sourceTranscriptId),
      );
      if (!received?.length) return;
      setMeeting((current) =>
        current?.id === id
          ? {
              ...current,
              summaries: [
                ...received,
                ...(current.summaries ?? []).filter(
                  (summary) => !updated.has(summary.sourceTranscriptId),
                ),
              ],
            }
          : current,
      );
    },
    [id],
  );
  const prepare = useCallback(
    async (signal: AbortSignal) => {
      if (!validId)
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
    [id, validId],
  );
  return (
    <AuthGate
      key={id}
      allowRetry={validId}
      prepare={prepare}
      errorLink={{ href: "/meetings/", label: "Back to meetings" }}
    >
      {meeting && (
        <MeetingDetailView
          key={meeting.id}
          meeting={meeting}
          users={users}
          onSaveMeeting={applyMeetingChange}
          onChange={applyMeetingPatch}
          onSummaryRefresh={refreshSummaries}
        />
      )}
    </AuthGate>
  );
}

function MeetingDetailView({
  meeting,
  users,
  onSaveMeeting,
  onChange,
  onSummaryRefresh,
}: {
  meeting: MeetingDetails;
  users: User[];
  onSaveMeeting: (meeting: MeetingDetails, changes: MeetingFields) => void;
  onChange: ApplyMeetingPatch;
  onSummaryRefresh: (
    summaries: MeetingDetails["summaries"],
    sourceTranscriptIds: readonly string[],
  ) => void;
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
        ({ meeting: latest }) =>
          onChange(() => ({ deleting: latest.deleting })),
        () => undefined,
      );
    }
  }
  const uploading = useUploadsInProgress(meeting.id);
  const [initialEdit, setInitialEdit] = useState<{
    meeting: MeetingDetails;
    section: MeetingEditSection;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const canEdit = meeting.canManage && !meeting.deleting;

  function editMeeting(section: MeetingEditSection) {
    setNotice("");
    setInitialEdit({ meeting, section });
  }

  function saveMeeting(changes: MeetingFields) {
    // Meeting patches share one database row, so wait for the prior write.
    const save = saveQueue.current.then(async () => {
      const { meeting: updated } = await updateMeeting(meeting.id, changes);
      onSaveMeeting(updated, changes);
    });
    saveQueue.current = save.catch(() => undefined);
    return save;
  }

  async function saveDetails(input: MeetingInput) {
    if (!initialEdit) return;
    const { meeting: initial, section } = initialEdit;
    const allChanges = meetingChanges(initial, input);
    const changes =
      section === "meeting"
        ? allChanges
        : Object.fromEntries(
            Object.entries(allChanges).filter(([field]) =>
              section === "schedule"
                ? field === "startsAt" || field === "endsAt"
                : field === "participantIds",
            ),
          );
    if (Object.keys(changes).length === 0) {
      setInitialEdit(null);
      return;
    }
    await saveMeeting(changes);
    setInitialEdit(null);
    setNotice(editorCopy[section].notice);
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
        {canEdit && (
          <MeetingHeaderActions
            uploading={uploading}
            onEdit={() => editMeeting("meeting")}
            onDelete={() => {
              setDeleteError("");
              setDeleting(true);
            }}
          />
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
              <PendingLabel
                pending={deletePending}
                label="Retry deletion"
                pendingLabel="Deleting…"
              />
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
          <MeetingVideo meeting={meeting} onChange={onChange} />
          <MeetingSummaries
            meeting={meeting}
            onChange={onChange}
            onRefresh={onSummaryRefresh}
          />
          <MeetingTextSection
            field="agenda"
            meeting={meeting}
            onSave={saveMeeting}
          />
          <MeetingTextSection
            field="notes"
            meeting={meeting}
            onSave={saveMeeting}
          />
          <MeetingRecordings meeting={meeting} onChange={onChange} />

          <MeetingDecisions
            meeting={meeting}
            onChange={({ decisions }) => onChange(() => ({ decisions }))}
          />
          <MeetingActionItems meeting={meeting} onChange={onChange} />
        </div>
        <aside className="meeting-side-column">
          <section
            className="meeting-section meeting-overview"
            aria-labelledby="when-heading"
          >
            <div className="meeting-section-heading meeting-side-heading">
              <h2 id="when-heading">Meeting details</h2>
              {canEdit && (
                <MeetingDialogTrigger
                  className="button button-quiet meeting-side-edit"
                  aria-label="Edit schedule"
                  title="Edit schedule"
                  onClick={() => editMeeting("schedule")}
                >
                  <Icon name="pencil" size={17} />
                </MeetingDialogTrigger>
              )}
            </div>
            <MeetingSchedule
              startsAt={meeting.startsAt}
              endsAt={meeting.endsAt}
            />
            <dl className="meeting-owner-details">
              <dt>Organized by</dt>
              <dd>{meeting.ownerName}</dd>
            </dl>
          </section>
          <section
            className="meeting-section"
            aria-labelledby="participants-heading"
          >
            <div className="meeting-section-heading meeting-side-heading">
              <h2 id="participants-heading">Participants</h2>
              <span className="meeting-count">
                {meeting.participants.length}
              </span>
              {canEdit && (
                <MeetingDialogTrigger
                  className="button button-quiet meeting-side-edit"
                  aria-label="Edit participants"
                  title="Edit participants"
                  onClick={() => editMeeting("participants")}
                >
                  <Icon name="pencil" size={17} />
                </MeetingDialogTrigger>
              )}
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
          initialFocus=".meeting-delete-confirmation .button-secondary"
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
                <PendingLabel
                  pending={deletePending}
                  label="Delete permanently"
                  pendingLabel="Deleting…"
                />
              </button>
            </div>
          </div>
        </MeetingDialog>
      )}
      {initialEdit && (
        <MeetingDialog
          compact
          title={editorCopy[initialEdit.section].title}
          initialFocus={
            initialEdit.section === "schedule"
              ? "#meeting-start"
              : initialEdit.section === "participants"
                ? "#participant-search"
                : undefined
          }
          pending={pending}
          onClose={() => setInitialEdit(null)}
        >
          <MeetingForm
            initial={initialEdit.meeting}
            section={initialEdit.section}
            users={users}
            ownerId={meeting.ownerId}
            onSave={saveDetails}
            onCancel={() => setInitialEdit(null)}
            onPendingChange={setPending}
            submitLabel="Save changes"
          />
        </MeetingDialog>
      )}
    </main>
  );
}

function MeetingTextSection({
  field,
  meeting,
  onSave,
}: {
  field: "agenda" | "notes";
  meeting: MeetingDetails;
  onSave: (changes: MeetingFields) => Promise<void>;
}) {
  const formId = useId();
  const title = field === "agenda" ? "Agenda" : "Notes";
  const headingId = `${field}-heading`;
  const inputId =
    field === "agenda" ? "meeting-agenda-inline" : "meeting-notes";
  const saved = meeting[field];
  const canEdit = meeting.canManage && !meeting.deleting;
  const [edit, setEdit] = useState<{ initial: string; draft: string } | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreEditFocus = useRef(false);
  const editing = canEdit && edit !== null;
  const dirty = editing && edit.draft !== edit.initial;
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus();
    } else if (restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButton.current?.focus({ preventScroll: true });
    }
  }, [editing]);
  useLayoutEffect(() => {
    if (error && !pending) errorMessage.current?.focus();
  }, [error, pending]);

  function closeEditor() {
    restoreEditFocus.current = true;
    setEdit(null);
    setError("");
  }

  async function save() {
    if (busy.current || !dirty) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await onSave({ [field]: edit.draft });
      closeEditor();
      setNotice(`${title} saved`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `We couldn't save your ${field}. Please try again.`,
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <section
      className="meeting-section meeting-notes"
      aria-labelledby={headingId}
    >
      <div className="meeting-section-heading meeting-notes-heading">
        <h2 id={headingId}>{title}</h2>
        {canEdit && (
          <div className="notes-actions" data-editing={editing || undefined}>
            <span
              className={dirty ? "notes-status" : "notes-saved"}
              role="status"
              aria-atomic="true"
            >
              {dirty ? "Unsaved changes" : notice}
            </span>
            <div>
              {editing ? (
                <>
                  <button
                    type="button"
                    className="button button-quiet"
                    disabled={pending}
                    onClick={closeEditor}
                  >
                    {dirty ? "Discard changes" : "Cancel"}
                  </button>
                  <button
                    type="submit"
                    form={formId}
                    className="button button-primary"
                    disabled={pending || !dirty}
                  >
                    <PendingLabel pending={pending} label={`Save ${field}`} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  ref={editButton}
                  className="button button-secondary"
                  onClick={() => {
                    setNotice("");
                    setEdit({ initial: saved, draft: saved });
                  }}
                >
                  <Icon name="pencil" size={16} />
                  Edit {field}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {editing ? (
        <form
          id={formId}
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          aria-busy={pending}
        >
          {error && (
            <p
              className="auth-alert"
              role="alert"
              ref={errorMessage}
              tabIndex={-1}
            >
              {error}
            </p>
          )}
          <label className="visually-hidden" htmlFor={inputId}>
            Meeting {field}
          </label>
          <textarea
            id={inputId}
            ref={input}
            value={edit.draft}
            maxLength={20000}
            rows={8}
            disabled={pending}
            placeholder={`Add your meeting ${field} here.`}
            onChange={(event) => {
              setEdit({ ...edit, draft: event.target.value });
              setError("");
            }}
          />
        </form>
      ) : saved ? (
        <p className="meeting-text">{saved}</p>
      ) : (
        <p className="meeting-empty-copy">No {field} added yet.</p>
      )}
    </section>
  );
}

function MeetingActionItems({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: ApplyMeetingPatch;
}) {
  const [now] = useState(() => Date.now());
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const canAdd = meeting.canManage && !meeting.deleting;
  async function create(input: Partial<ActionItemInput>) {
    const data = await createActionItem(meeting.id, input as ActionItemInput);
    onChange(({ actionItems }) => {
      const existing = new Set(actionItems.map(({ id }) => id));
      return {
        actionItems: [
          ...actionItems,
          ...data.meeting.actionItems.filter(({ id }) => !existing.has(id)),
        ],
      };
    });
    setCreating(false);
    setNotice("Action item added");
  }
  return (
    <section className="meeting-section" aria-labelledby="action-items-heading">
      <div className="meeting-section-heading">
        <h2 id="action-items-heading">Action items</h2>
        <span className="meeting-count">{meeting.actionItems.length}</span>
        {canAdd && (
          <MeetingDialogTrigger
            className="button button-secondary action-add"
            onClick={() => {
              setNotice("");
              setCreating(true);
            }}
          >
            <span aria-hidden="true">+</span> Add action item
          </MeetingDialogTrigger>
        )}
      </div>
      <p className="notes-saved" role="status" aria-atomic="true">
        {notice}
      </p>
      {meeting.actionItems.length ? (
        <ul className="meeting-action-items-list">
          {sortForList(meeting.actionItems).map((item) => (
            <li key={item.id}>
              <ActionItemCard
                item={item}
                now={now}
                inMeeting
                people={meeting.participants}
                onChange={(updated) => {
                  setNotice("");
                  onChange(({ actionItems }) => ({
                    actionItems: upsertMeetingItem(actionItems, updated),
                  }));
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No action items yet.</p>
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
