"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  fetchMeeting,
  generateMeetingSummary,
  reviewActionItemDraft,
  saveMeetingSummary,
  updateActionItem,
  type ActionItemDraft,
  type ActionItemInput,
  type MeetingDetails,
  type MeetingSummaryDraft,
} from "../lib/api";
import { Icon } from "./icons";
import { MeetingDialog } from "./meeting-dialog";
import { ActionItemForm } from "./action-item-form";

function SourceRecording({ name }: { name: string }) {
  return (
    <span className="recap-filename">
      <span className="sr-only">Source recording: </span>
      {name}
    </span>
  );
}

function inProgress(summary: MeetingSummaryDraft) {
  return summary.status === "queued" || summary.status === "processing";
}

function transcriptNextStep(
  recordings: NonNullable<MeetingDetails["recordings"]>,
) {
  if (!recordings.length) return "Upload a recording";
  if (recordings.some((r) => r.transcript?.status === "succeeded"))
    return "Review and approve a transcript";
  if (
    recordings.some(
      (r) =>
        r.transcript && ["queued", "processing"].includes(r.transcript.status),
    )
  )
    return "Transcription is in progress";
  if (recordings.some((r) => r.transcript?.status === "failed"))
    return "Retry transcription";
  return "Start transcription";
}

type Props = {
  meeting: MeetingDetails;
  onChange: (meeting: MeetingDetails) => void;
  onRefresh: (summaries: MeetingDetails["summaries"]) => void;
};

export function MeetingSummaries({ meeting, onChange, onRefresh }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const summaries = meeting.summaries ?? [];
  const canManage = meeting.canManage && !meeting.deleting;
  const generating = summaries.some(inProgress);
  const sources = new Map<string, string>();
  for (const rec of meeting.recordings ?? []) {
    if (
      rec.transcript?.reviewStatus === "approved" &&
      rec.transcript.status === "succeeded"
    )
      sources.set(rec.transcript.id, rec.fileName);
  }
  const approvedTranscriptIds = new Set(sources.keys());
  for (const result of summaries) {
    if (!sources.has(result.sourceTranscriptId))
      sources.set(
        result.sourceTranscriptId,
        "Transcript · " + new Date(result.createdAt).toLocaleString(),
      );
  }
  const visibleSources = [...sources].filter(
    ([id]) => canManage || summaries.some((s) => s.sourceTranscriptId === id),
  );
  const sourceId = visibleSources.some(([id]) => id === selectedId)
    ? selectedId
    : (summaries[0]?.sourceTranscriptId ?? visibleSources[0]?.[0]);
  const result = summaries.find((s) => s.sourceTranscriptId === sourceId);
  const working = starting || Boolean(result && inProgress(result));
  const [offline, setOffline] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (!generating) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const { meeting: current } = await fetchMeeting(
          meeting.id,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setOffline(false);
          if (!current.summaries?.some(inProgress))
            setAnnouncement(
              current.summaries?.[0]?.status === "failed"
                ? "Summary generation failed. Retry is available."
                : "Your draft summary is ready for review.",
            );
          onRefresh(current.summaries);
        }
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 3000);
    }
    timer = setTimeout(refresh, 3000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [generating, meeting.id, onRefresh]);

  async function generate() {
    if (!sourceId || busy.current || generating) return;
    busy.current = true;
    setOffline(false);
    setAnnouncement("Generating a private summary.");
    setStarting(true);
    setError("");
    try {
      const data = await generateMeetingSummary(meeting.id, sourceId);
      onChange(data.meeting);
    } catch (err) {
      setAnnouncement("");
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't start the summary. Try again.",
      );
    } finally {
      busy.current = false;
      setStarting(false);
    }
  }

  if (meeting.summaries === undefined || (!canManage && !summaries.length))
    return null;

  return (
    <section
      className="meeting-section recap"
      aria-labelledby="meeting-summary-heading"
    >
      <header className="recap-mast">
        <div className="recap-title">
          <Icon name="summary" size={32} />
          <h2 id="meeting-summary-heading">Meeting summary</h2>
        </div>
        {canManage &&
          sourceId &&
          (working ||
            (approvedTranscriptIds.has(sourceId) &&
              (!result || result.status === "failed"))) && (
            <div className="summary-generation">
              {working ? (
                <div
                  className="summary-progress"
                  role="progressbar"
                  aria-label="Generating meeting summary"
                >
                  <span aria-hidden="true">Generating…</span>
                  <span className="summary-progress-track" aria-hidden="true" />
                </div>
              ) : (
                <button
                  type="button"
                  className="button button-primary action-add"
                  disabled={generating}
                  onClick={() => void generate()}
                >
                  {result?.status === "failed"
                    ? "Retry summary"
                    : "Generate summary"}
                </button>
              )}
            </div>
          )}
      </header>
      {visibleSources.length > 1 && (
        <label className="recap-source">
          Recording
          <select
            value={sourceId}
            disabled={starting}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setError("");
            }}
          >
            {visibleSources.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}

      <span className="sr-only" role="status">
        {announcement}
      </span>
      {visibleSources.map(([id, name]) => {
        const item = summaries.find((s) => s.sourceTranscriptId === id);
        return item?.status === "succeeded" &&
          (canManage || item.reviewStatus === "approved") ? (
          <div hidden={id !== sourceId} key={item.id}>
            <SummaryReview
              summary={item}
              sourceName={name}
              meeting={meeting}
              canManage={canManage}
              onChange={onChange}
            />
          </div>
        ) : null;
      })}
      {result?.status !== "succeeded" && (
        <div className="recap-start">
          <div>
            <p>
              {working && offline ? (
                "Connection interrupted. Checking again automatically."
              ) : !working &&
                result?.status === "failed" &&
                approvedTranscriptIds.has(result.sourceTranscriptId) ? (
                (result.errorMessage ?? "Couldn’t generate the summary.")
              ) : sourceId && approvedTranscriptIds.has(sourceId) ? (
                "Get the key points and suggested action items from the approved transcript. You can edit the summary before sharing it."
              ) : (
                <>
                  {transcriptNextStep(meeting.recordings ?? [])} in{" "}
                  <a href="#recordings-heading">Recordings</a>.
                </>
              )}
            </p>
            {sourceId && visibleSources.length === 1 && (
              <SourceRecording name={visibleSources[0][1]} />
            )}
          </div>
        </div>
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function SummaryReview({
  summary,
  sourceName,
  meeting,
  canManage,
  onChange,
}: {
  summary: MeetingSummaryDraft;
  sourceName: string;
  meeting: MeetingDetails;
  canManage: boolean;
  onChange: Props["onChange"];
}) {
  const approved = summary.reviewStatus === "approved";
  const id = useId();
  const saved = summary.text ?? "";
  const [edit, setEdit] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const text = edit ?? saved;
  const editBase = useRef(saved);
  const [activeDraft, setActiveDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (edit === null && wasEditing.current)
      editButton.current?.focus({ preventScroll: true });
    wasEditing.current = edit !== null;
  }, [edit]);
  async function save(share: boolean) {
    if (busy.current || !text.trim()) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const data = await saveMeetingSummary(
        meeting.id,
        summary.id,
        text,
        share,
        edit === null ? saved : editBase.current,
      );
      onChange(data.meeting);
      setEdit(null);
      setMessage(
        share
          ? "Summary shared with meeting participants."
          : "Private draft saved.",
      );
      if (edit === null) heading.current?.focus({ preventScroll: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't save the summary. Try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <article className="recap-sheet">
      <div className="recap-byline">
        <span className={approved ? "recap-shared" : "recap-private"}>
          {approved && <Icon name="check" size={14} />}{" "}
          {approved ? "Shared with participants" : "Private draft"}
        </span>
        <SourceRecording name={sourceName} />
      </div>
      <div className="summary-section-title">
        <h3 ref={heading} tabIndex={-1} className="recap-subhead">
          Summary
        </h3>
        {canManage && (
          <button
            type="button"
            className="summary-icon-button"
            ref={editButton}
            aria-label="Edit summary"
            title="Edit summary"
            disabled={pending}
            aria-haspopup="dialog"
            onClick={() => {
              setError("");
              editBase.current = saved;
              setEdit(saved);
            }}
          >
            <Icon name="pencil" size={16} />
          </button>
        )}
      </div>
      <p className="recap-prose">{saved}</p>
      {edit !== null && (
        <MeetingDialog
          title="Edit summary"
          pending={pending}
          focusFirstField
          onClose={() => {
            setEdit(null);
            setError("");
          }}
        >
          <form
            className="auth-form meeting-form meeting-editor summary-edit-form"
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim() !== saved.trim()) void save(approved);
            }}
          >
            <fieldset disabled={pending}>
              <div className="auth-field">
                <label htmlFor={id}>Summary text</label>
                <textarea
                  id={id}
                  value={text}
                  rows={6}
                  maxLength={12000}
                  onChange={(e) => setEdit(e.target.value)}
                />
              </div>
            </fieldset>
            {error && (
              <p className="auth-alert" role="alert">
                {error}
              </p>
            )}
            <div className="meeting-form-actions">
              <button
                type="submit"
                className="button button-primary"
                disabled={
                  pending || !text.trim() || text.trim() === saved.trim()
                }
              >
                {pending ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        </MeetingDialog>
      )}
      {edit === null && error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {canManage && (
        <div className="recap-tools">
          {approved &&
            summary.originalText &&
            summary.originalText !== saved && (
              <details>
                <summary>Original AI draft</summary>
                <p className="recap-prose">{summary.originalText}</p>
              </details>
            )}
        </div>
      )}
      <span className="sr-only" role="status">
        {message}
      </span>
      {canManage && (
        <section className="recap-followups">
          <h3 className="recap-subhead">Suggested action items</h3>
          {summary.drafts.length === 0 ? (
            <p>No follow-ups found in this transcript.</p>
          ) : (
            <ul>
              {summary.drafts.map((draft) => (
                <li key={draft.id}>
                  <DraftReview
                    meeting={meeting}
                    draft={draft}
                    approved={approved}
                    editing={activeDraft === draft.id}
                    onToggle={(open) => setActiveDraft(open ? draft.id : null)}
                    onChange={onChange}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {canManage && !approved && (
        <footer className="recap-footer">
          <button
            className="button button-primary"
            disabled={pending || !text.trim()}
            onClick={() => void save(true)}
          >
            {pending && edit === null ? "Saving…" : "Share with participants"}
          </button>
        </footer>
      )}
    </article>
  );
}

function DraftReview({
  meeting,
  draft,
  approved,
  editing,
  onToggle,
  onChange,
}: {
  meeting: MeetingDetails;
  draft: ActionItemDraft;
  approved: boolean;
  editing: boolean;
  onToggle: (open: boolean) => void;
  onChange: Props["onChange"];
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  const [editingSuggestion, setEditingSuggestion] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const editorWasOpen = useRef(false);
  const editorOpen = editing || editingSuggestion;
  useEffect(() => {
    if (editorWasOpen.current && !editorOpen)
      editButton.current?.focus({ preventScroll: true });
    editorWasOpen.current = editorOpen;
  }, [editorOpen]);
  function closeEditor() {
    setEditingSuggestion(false);
    onToggle(false);
  }

  const isDismissed = draft.reviewStatus === "rejected";
  const reviewAction = isDismissed
    ? "Restore suggestion"
    : "Dismiss suggestion";
  const addedItem = draft.actionItemId
    ? meeting.actionItems.find((item) => item.id === draft.actionItemId)
    : undefined;
  const savedAssignee =
    addedItem?.assigneeName ??
    meeting.participants.find((person) => person.id === draft.assigneeId)
      ?.displayName;
  const dueAt = addedItem?.dueAt ?? draft.dueAt;
  const suggestedOwner =
    !savedAssignee && !addedItem ? draft.suggestedOwner : null;
  const suggestedDue = !dueAt && !addedItem ? draft.suggestedDue : null;
  const assignee = savedAssignee ?? suggestedOwner;
  const deadline = dueAt
    ? new Date(dueAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : suggestedDue;

  async function setReviewStatus(status: "pending" | "rejected") {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const data = await reviewActionItemDraft(meeting.id, draft.id, {
        reviewStatus: status,
      });
      onChange(data.meeting);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't update the suggestion. Try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const itemForm = editorOpen && (
    <ActionItemForm
      initial={addedItem}
      draft={draft}
      allowIncomplete={editingSuggestion}
      people={meeting.participants}
      onCancel={closeEditor}
      onPendingChange={setPending}
      submitLabel={
        addedItem || editingSuggestion ? "Save changes" : "Add action item"
      }
      onSave={async (input) => {
        if (editingSuggestion) {
          const data = await reviewActionItemDraft(meeting.id, draft.id, {
            reviewStatus: "pending",
            ...input,
          });
          onChange(data.meeting);
          closeEditor();
          return;
        }
        if (addedItem) {
          if (Object.keys(input).length) {
            const { actionItem } = await updateActionItem(addedItem.id, input);
            onChange({
              ...meeting,
              actionItems: meeting.actionItems.map((item) =>
                item.id === actionItem.id ? actionItem : item,
              ),
            });
          }
          onToggle(false);
          return;
        }
        const data = await reviewActionItemDraft(meeting.id, draft.id, {
          reviewStatus: "accepted",
          ...(input as ActionItemInput),
        });
        onChange(data.meeting);
        onToggle(false);
      }}
    />
  );
  return (
    <>
      <div className="summary-draft-row">
        <div className="summary-draft-content">
          <p className="meeting-text">
            {addedItem?.description ?? draft.description}
          </p>
          {(addedItem || draft.reviewStatus !== "accepted") &&
            (assignee || deadline) && (
              <p className="summary-task-meta">
                {assignee && (
                  <span>
                    <Icon name="person" size={15} />
                    {suggestedOwner ? (
                      "Suggested assignee: "
                    ) : (
                      <span className="sr-only">Assigned to: </span>
                    )}
                    {assignee}
                  </span>
                )}
                {deadline && (
                  <span>
                    <Icon name="calendar" size={15} />
                    {suggestedDue ? "Suggested due date: " : "Due "}
                    {deadline}
                  </span>
                )}
              </p>
            )}
          {draft.reviewStatus === "accepted" && (
            <span
              role="status"
              className="transcript-badge transcript-approved"
            >
              <Icon name="check" size={14} /> Added to action items
            </span>
          )}
        </div>
        <div className="summary-row-controls">
          {(draft.reviewStatus === "pending" || addedItem?.canManage) && (
            <button
              type="button"
              className="button button-secondary"
              disabled={pending}

              ref={editButton}
              aria-haspopup="dialog"
              aria-label={`Edit action item: ${addedItem?.description ?? draft.description}`}
              onClick={() => {
                setError("");
                if (addedItem) onToggle(true);
                else setEditingSuggestion(true);
              }}
            >
              Edit action item
            </button>
          )}

          {draft.reviewStatus !== "accepted" &&
            (approved || draft.reviewStatus === "rejected") && (
              <div className="summary-actions">
                {draft.reviewStatus === "rejected" ? (
                  <span className="meeting-record-meta">Dismissed</span>
                ) : (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={pending}
                    aria-haspopup="dialog"
                    title="Add action item"
                    aria-label={`Add action item: ${draft.description}`}
                    onClick={() => onToggle(true)}
                  >
                    <span aria-hidden="true">+</span>{" "}
                    <span>
                      Add
                      <span className="summary-add-detail"> action item</span>
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="summary-icon-button summary-review-toggle"
                  title={reviewAction}
                  disabled={pending}
                  aria-label={`${reviewAction}: ${draft.description}`}
                  onClick={() =>
                    void setReviewStatus(isDismissed ? "pending" : "rejected")
                  }
                >
                  {isDismissed ? "Restore" : "Dismiss"}
                </button>
              </div>
            )}
        </div>
      </div>
      {error && !editingSuggestion && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {editorOpen && (
        <MeetingDialog
          focusFirstField
          title={
            addedItem || editingSuggestion
              ? "Edit action item"
              : "Add action item"
          }
          pending={pending}
          onClose={closeEditor}
        >
          {(suggestedOwner || suggestedDue) && (
            <p className="recap-assignment-hint">
              {[
                suggestedOwner && `Suggested assignee: ${suggestedOwner}`,
                suggestedDue && `Suggested due date: ${suggestedDue}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {itemForm}
        </MeetingDialog>
      )}
    </>
  );
}
