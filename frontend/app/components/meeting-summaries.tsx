"use client";

import { PendingLabel } from "./pending-label";
import { PickerField } from "./picker-field";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ApiError,
  fetchMeeting,
  generateMeetingSummary,
  reviewActionItemDraft,
  saveMeetingSummary,
  updateActionItem,
  type ActionItemDraft,
  type ActionItemInput,
  type MeetingDetails,
  type MeetingSummaryDraft,
  type Transcript,
} from "../lib/api";
import {
  upsertMeetingItem,
  type ApplyMeetingPatch,
} from "../lib/meeting-changes";
import { Icon } from "./icons";
import { InPageLink } from "./in-page-link";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";
import { ActionItemForm } from "./action-item-form";
import { WorkStatus } from "./work-status";

function SourceRecording({ name }: { name: string }) {
  return (
    <span className="recap-filename">
      <span className="visually-hidden">Source recording: </span>
      {name}
    </span>
  );
}

function inProgress(summary: MeetingSummaryDraft) {
  return summary.status === "queued" || summary.status === "processing";
}

type SummarySource = {
  id: string;
  name: string;
  recordingId?: string;
  uploadedAt?: string;
  transcript?: Transcript | null;
  result?: MeetingSummaryDraft;
};

function sourceStatus(source: SummarySource, starting: boolean) {
  if (starting || (source.result && inProgress(source.result)))
    return "Generating summary";
  if (source.result?.status === "succeeded")
    return source.result.reviewStatus === "approved"
      ? "Summary shared"
      : "Private draft";
  if (source.transcript?.status === "succeeded") {
    if (source.transcript.reviewStatus !== "approved")
      return "Transcript needs approval";
    return source.result?.status === "failed"
      ? "Summary failed"
      : "Ready to generate";
  }
  if (source.transcript?.status === "failed") return "Transcription failed";
  if (source.transcript) return "Transcribing";
  if (source.result?.status === "failed") return "Summary failed";
  return "No transcript yet";
}

type Props = {
  meeting: MeetingDetails;
  onChange: ApplyMeetingPatch;
  onRefresh: (
    summaries: MeetingDetails["summaries"],
    sourceTranscriptIds: readonly string[],
  ) => void;
};

function latestSummaries(summaries: MeetingSummaryDraft[]) {
  const results = new Map<string, MeetingSummaryDraft>();
  // The API returns the newest attempts first and keeps older failed attempts.
  for (const summary of summaries) {
    if (!results.has(summary.sourceTranscriptId)) {
      results.set(summary.sourceTranscriptId, summary);
    }
  }
  return results;
}

export function MeetingSummaries({ meeting, onChange, onRefresh }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(
    null,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const workPanel = useRef<HTMLDivElement>(null);
  const focusWork = useRef<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<{
    sourceId: string;
    message: string;
  } | null>(null);
  const busy = useRef(false);
  const summaries = meeting.summaries ?? [];
  const resultsByTranscript = latestSummaries(summaries);
  const canManage = meeting.canManage && !meeting.deleting;
  const runningSources = [...resultsByTranscript.values()]
    .filter(inProgress)
    .map((item) => item.sourceTranscriptId)
    .sort()
    .join(",");
  const generating = runningSources.length > 0;
  const sources: SummarySource[] = [];
  const recordingTranscripts = new Set<string>();
  const isVisible = (item?: MeetingSummaryDraft) =>
    canManage ||
    (item?.status === "succeeded" && item.reviewStatus === "approved");
  for (const record of meeting.recordings ?? []) {
    const transcript = record.transcript;
    if (transcript) recordingTranscripts.add(transcript.id);
    const item = transcript
      ? resultsByTranscript.get(transcript.id)
      : undefined;
    if (isVisible(item)) {
      sources.push({
        id: record.id,
        recordingId: record.id,
        name: record.fileName,
        uploadedAt: record.uploadedAt,
        transcript,
        result: item,
      });
    }
  }
  for (const item of resultsByTranscript.values()) {
    if (!recordingTranscripts.has(item.sourceTranscriptId) && isVisible(item)) {
      sources.push({
        id: item.sourceTranscriptId,
        name: "Transcript · " + new Date(item.createdAt).toLocaleDateString(),
        result: item,
      });
    }
  }
  const source =
    sources.find(({ id }) => id === selectedId) ??
    sources.find(({ result }) => result?.id === summaries[0]?.id && result) ??
    sources[0];
  const result = source?.result;
  const working =
    Boolean(source && startingId === source.id) ||
    Boolean(result && inProgress(result));
  const ready =
    source?.transcript?.status === "succeeded" &&
    source.transcript.reviewStatus === "approved";
  const error = failure?.sourceId === source?.id ? failure?.message : "";
  const sourceId = source?.id;
  const [offline, setOffline] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  useLayoutEffect(() => {
    const panel = workPanel.current;
    if (!working || !panel) return;
    const focusTarget = heading.current;
    if (focusWork.current === sourceId) {
      focusWork.current = null;
      panel.focus();
    }
    return () => {
      if (document.activeElement === panel) focusTarget?.focus();
    };
  }, [sourceId, working]);
  useEffect(() => {
    if (!runningSources) return;
    const transcriptIds = runningSources.split(",");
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
          const updates = [
            ...latestSummaries(current.summaries ?? []).values(),
          ].filter((item) => transcriptIds.includes(item.sourceTranscriptId));
          if (updates?.length && !updates.some(inProgress))
            setAnnouncement(
              updates[0]?.status === "failed"
                ? "Summary generation failed. Retry is available."
                : "Your draft summary is ready for review.",
            );
          onRefresh(updates, transcriptIds);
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
  }, [runningSources, meeting.id, onRefresh]);

  async function generate() {
    if (!source?.transcript || !ready || busy.current || generating) return;
    const { id, transcript } = source;
    busy.current = true;
    focusWork.current = id;
    setOffline(false);
    setAnnouncement("");
    setStartingId(id);
    setFailure(null);
    try {
      const data = await generateMeetingSummary(meeting.id, transcript.id);
      onRefresh(data.meeting.summaries, [transcript.id]);
    } catch (err) {
      setAnnouncement("");
      setFailure({
        sourceId: id,
        message:
          err instanceof Error
            ? err.message
            : "Couldn't start the summary. Try again.",
      });
    } finally {
      busy.current = false;
      setStartingId(null);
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
          <h2 id="meeting-summary-heading" ref={heading} tabIndex={-1}>
            Meeting summary
          </h2>
        </div>
        {canManage &&
          ready &&
          !working &&
          (!result || result.status === "failed") && (
            <div className="summary-generation">
              <button
                type="button"
                className="button button-primary action-add"
                disabled={Boolean(startingId) || generating}
                onClick={() => void generate()}
              >
                {result?.status === "failed" || error
                  ? "Retry summary"
                  : "Generate summary"}
              </button>
            </div>
          )}
        <div className="summary-header-actions" ref={setHeaderActions} />
      </header>
      {sources.length > 1 && (
        <div className="recap-source">
          <PickerField
            label="Source recording"
            value={source?.id}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            {sources.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
                {entry.uploadedAt &&
                  sources.some(
                    (other) =>
                      other.id !== entry.id && other.name === entry.name,
                  ) &&
                  ` · ${new Date(entry.uploadedAt).toLocaleString()}`}
                {" · "}
                {sourceStatus(entry, startingId === entry.id)}
              </option>
            ))}
          </PickerField>
        </div>
      )}

      <span className="visually-hidden" role="status">
        {announcement}
      </span>
      {sources.map(({ id, name, result: item }) =>
        item?.status === "succeeded" ? (
          <div hidden={id !== source?.id} key={item.id}>
            <SummaryReview
              summary={item}
              sourceName={name}
              meeting={meeting}
              canManage={canManage}
              onChange={onChange}
              headerActions={id === sourceId ? headerActions : null}
              heading={heading}
            />
          </div>
        ) : null,
      )}
      {working && source ? (
        <div
          className="recap-start"
          ref={workPanel}
          tabIndex={-1}
          role="group"
          aria-label="Summary generation status"
        >
          <WorkStatus
            kind="summary"
            label="Generating summary"
            detail={
              offline
                ? "Connection interrupted. Checking again automatically."
                : source.name
            }
            progressLabel="Generating meeting summary"
          />
        </div>
      ) : (
        result?.status !== "succeeded" && (
          <div className="recap-start">
            <div>
              <p>
                {result?.status === "failed" && ready ? (
                  (result.errorMessage ?? "Couldn’t generate the summary.")
                ) : ready ? (
                  "Generate a private summary from this approved transcript. You can edit it before sharing."
                ) : source?.recordingId ? (
                  <>
                    {sourceStatus(source, false)}.{" "}
                    <InPageLink targetId={"recording-" + source.recordingId}>
                      Open recording
                    </InPageLink>
                  </>
                ) : (
                  <>
                    Upload a recording in{" "}
                    <InPageLink targetId="recordings-heading">
                      Recordings
                    </InPageLink>
                    .
                  </>
                )}
              </p>
              {source && sources.length === 1 && (
                <SourceRecording name={source.name} />
              )}
              {ready && (generating || startingId) && (
                <p className="auth-hint">
                  Another recording’s summary is in progress.
                </p>
              )}
            </div>
          </div>
        )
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
  headerActions,
  heading,
}: {
  summary: MeetingSummaryDraft;
  sourceName: string;
  meeting: MeetingDetails;
  canManage: boolean;
  onChange: Props["onChange"];
  headerActions: HTMLDivElement | null;
  heading: { current: HTMLHeadingElement | null };
}) {
  const approved = summary.reviewStatus === "approved";
  const id = useId();
  const formId = id + "-form";
  const saved = summary.text ?? "";
  const [edit, setEdit] = useState<string | null>(null);
  const [operation, setOperation] = useState<"save" | "share" | "check" | null>(
    null,
  );
  const [error, setError] = useState("");
  const busy = useRef(false);
  const pending = operation !== null;
  const editing = canManage && edit !== null;
  const text = edit ?? saved;
  const dirty = editing && text.trim() !== saved.trim();
  const editBase = useRef(saved);
  const [needsComparison, setNeedsComparison] = useState(false);
  const [comparison, setComparison] = useState<string | null>(null);
  const recovery = useRef<HTMLButtonElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const comparisonHeading = useRef<HTMLHeadingElement>(null);
  const [activeDraft, setActiveDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const sheet = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const summaryInput = useRef<HTMLTextAreaElement>(null);
  const restoreEditFocus = useRef(false);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [message]);
  useLayoutEffect(() => {
    if (editing) {
      summaryInput.current?.focus();
    } else if (restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButton.current?.focus({ preventScroll: true });
    }
  }, [editing]);
  useLayoutEffect(() => {
    if (pending) return;
    if (needsComparison) recovery.current?.focus();
    else if (error) errorMessage.current?.focus();
    else if (comparison !== null) comparisonHeading.current?.focus();
  }, [needsComparison, error, comparison, pending]);

  function closeEditor() {
    restoreEditFocus.current = true;
    setEdit(null);
    setError("");
    setComparison(null);
    setNeedsComparison(false);
  }

  function applySavedSummary(updated: MeetingSummaryDraft) {
    onChange(({ summaries = [] }) => {
      const current = summaries.find(({ id }) => id === updated.id);
      return {
        summaries: upsertMeetingItem(summaries, {
          ...updated,
          drafts: current?.drafts ?? updated.drafts,
        }),
      };
    });
  }

  async function checkSavedVersion() {
    if (!canManage || busy.current) return;
    busy.current = true;
    setOperation("check");
    try {
      const { meeting: current } = await fetchMeeting(meeting.id);
      const latest = current.summaries?.find((item) => item.id === summary.id);
      if (!latest || !current.canManage || current.deleting) {
        setError(
          "This summary can no longer be edited. Copy any changes you want to keep.",
        );
        return;
      }
      applySavedSummary(latest);
      if (edit !== null) {
        editBase.current = latest.text ?? "";
        setComparison(editBase.current);
      } else {
        setMessage("Current summary loaded.");
      }
      setError("");
      setNeedsComparison(false);
    } catch {
      setError("Couldn't load the saved version. Check again.");
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }

  const checkVersionButton = needsComparison && (
    <button
      ref={recovery}
      type="button"
      className="button button-secondary"
      disabled={pending}
      onClick={() => void checkSavedVersion()}
    >
      {operation === "check" ? "Checking…" : "Check saved version"}
    </button>
  );
  async function save(action: "save" | "share") {
    const sharing = action === "share";
    const summaryText = sharing ? saved : text;
    if (
      !canManage ||
      busy.current ||
      needsComparison ||
      !summaryText.trim() ||
      (sharing ? editing || approved : !dirty)
    )
      return;
    busy.current = true;
    setOperation(action);
    setError("");
    setMessage("");
    try {
      const data = await saveMeetingSummary(
        meeting.id,
        summary.id,
        summaryText,
        sharing || approved,
        sharing ? saved : editBase.current,
      );
      const updated = data.meeting.summaries?.find(
        ({ id }) => id === summary.id,
      );
      if (updated) applySavedSummary(updated);
      if (!sharing) closeEditor();
      setMessage(
        approved
          ? "Shared summary updated."
          : sharing
            ? "Summary shared with meeting participants."
            : "Private draft saved.",
      );
      if (sharing && sheet.current && !sheet.current.closest("[hidden]"))
        heading.current?.focus();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setNeedsComparison(true);
        setComparison(null);
        setError(
          sharing
            ? "Check the current version before sharing."
            : "Your edits are still here. Check the current version before saving.",
        );
      } else
        setError(
          err instanceof Error
            ? err.message
            : "Couldn't save the summary. Try again.",
        );
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }

  return (
    <article className="recap-sheet" ref={sheet}>
      <div className="recap-byline">
        <span className={approved ? "recap-shared" : "recap-private"}>
          {approved && <Icon name="check" size={14} />}{" "}
          {approved ? "Shared with participants" : "Private draft"}
        </span>
        <SourceRecording name={sourceName} />
      </div>
      <div
        onKeyDown={(event) => {
          if (event.key === "Escape" && editing && !pending) {
            event.preventDefault();
            closeEditor();
          }
        }}
      >
        {canManage &&
          headerActions &&
          createPortal(
            <div className="notes-actions" data-editing={editing || undefined}>
              <span
                className={dirty ? "notes-status" : "notes-saved"}
                role="status"
                aria-atomic="true"
              >
                {dirty ? "Unsaved changes" : message}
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
                      disabled={
                        pending || needsComparison || !text.trim() || !dirty
                      }
                    >
                      <PendingLabel
                        pending={operation === "save"}
                        label="Save changes"
                      />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="button button-secondary"
                      ref={editButton}
                      disabled={pending}
                      onClick={() => {
                        setError("");
                        setComparison(null);
                        setNeedsComparison(false);
                        setMessage("");
                        editBase.current = saved;
                        setEdit(saved);
                      }}
                    >
                      <Icon name="pencil" size={16} /> Edit summary
                    </button>
                    {!approved && (
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={pending || needsComparison || !saved.trim()}
                        onClick={() => void save("share")}
                      >
                        <Icon name="share" size={16} />
                        <PendingLabel
                          pending={operation === "share"}
                          label="Share with participants"
                          pendingLabel="Sharing…"
                        />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>,
            headerActions,
          )}
        {editing ? (
          <form
            id={formId}
            className="auth-form summary-edit-form"
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault();
              void save("save");
            }}
          >
            {approved && (
              <p className="auth-hint" id={id + "-audience"}>
                Meeting participants will see your saved changes.
              </p>
            )}
            <label className="visually-hidden" htmlFor={id}>
              Summary text
            </label>
            <textarea
              id={id}
              ref={summaryInput}
              aria-describedby={approved ? id + "-audience" : undefined}
              value={text}
              rows={6}
              maxLength={12000}
              disabled={pending}
              onChange={(event) => setEdit(event.target.value)}
            />
          </form>
        ) : (
          <p className="recap-prose">{saved}</p>
        )}
        {(error || checkVersionButton || comparison !== null) && (
          <div className="summary-recovery">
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
            {checkVersionButton}
            {comparison !== null && (
              <section aria-label="Saved version">
                <h4
                  className="recap-subhead"
                  ref={comparisonHeading}
                  tabIndex={-1}
                >
                  Latest saved version
                </h4>
                <p className="recap-prose">{comparison}</p>
                <p className="auth-hint">
                  Compare this with your edits above. Save changes will use the
                  text in the editor.
                </p>
              </section>
            )}
          </div>
        )}
      </div>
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
      {canManage && (
        <section
          className="recap-followups"
          aria-labelledby={id + "-suggestions"}
        >
          <h3 className="recap-subhead" id={id + "-suggestions"}>
            Suggested action items
          </h3>
          {summary.drafts.length === 0 ? (
            <p>No follow-ups found in this transcript.</p>
          ) : (
            <ul className="meeting-action-items-list">
              {summary.drafts.map((draft) => (
                <DraftReview
                  key={draft.id}
                  meeting={meeting}
                  draft={draft}
                  approved={approved}
                  editing={activeDraft === draft.id}
                  onToggle={(open) => setActiveDraft(open ? draft.id : null)}
                  onChange={onChange}
                />
              ))}
            </ul>
          )}
        </section>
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
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  const [editingSuggestion, setEditingSuggestion] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const editorOpen = editing || editingSuggestion;
  useLayoutEffect(() => {
    if (editorOpen || pending) return;
    const trigger = returnFocus.current;
    returnFocus.current = null;
    if (error) errorMessage.current?.focus();
    else if (trigger)
      (trigger.isConnected ? trigger : title.current)?.focus({
        preventScroll: true,
      });
  }, [editorOpen, pending, error]);
  function closeEditor() {
    setEditingSuggestion(false);
    onToggle(false);
  }

  const isAdded = draft.reviewStatus === "accepted";
  const isPending = draft.reviewStatus === "pending";
  const isDismissed = draft.reviewStatus === "rejected";
  const canAdd = isPending && approved;
  const canReview = canAdd || isDismissed;
  const reviewAction = isDismissed
    ? "Restore suggestion"
    : "Dismiss suggestion";
  const addedItem = draft.actionItemId
    ? meeting.actionItems.find((item) => item.id === draft.actionItemId)
    : undefined;
  const canEdit = isPending || addedItem?.canManage;
  const description = addedItem?.description ?? draft.description;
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

  function applyDraftResponse(updated: MeetingDetails) {
    const summary = updated.summaries?.find((entry) =>
      entry.drafts.some(({ id }) => id === draft.id),
    );
    const savedDraft = summary?.drafts.find(({ id }) => id === draft.id);
    if (!summary || !savedDraft) return;
    onChange(({ summaries = [], actionItems }) => {
      const current = summaries.find(({ id }) => id === summary.id) ?? summary;
      const added = updated.actionItems.find(
        ({ id }) => id === savedDraft.actionItemId,
      );
      return {
        summaries: upsertMeetingItem(summaries, {
          ...current,
          drafts: upsertMeetingItem(current.drafts, savedDraft),
        }),
        actionItems:
          added && !actionItems.some(({ id }) => id === added.id)
            ? [...actionItems, added]
            : actionItems,
      };
    });
  }

  async function setReviewStatus(status: "pending" | "rejected") {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const data = await reviewActionItemDraft(meeting.id, draft.id, {
        reviewStatus: status,
      });
      applyDraftResponse(data.meeting);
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
      editProgress={Boolean(addedItem)}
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
          applyDraftResponse(data.meeting);
          closeEditor();
          return;
        }
        if (addedItem) {
          if (Object.keys(input).length) {
            const { actionItem } = await updateActionItem(addedItem.id, input);
            onChange(({ actionItems }) => ({
              actionItems: upsertMeetingItem(actionItems, actionItem),
            }));
          }
          onToggle(false);
          return;
        }
        const data = await reviewActionItemDraft(meeting.id, draft.id, {
          reviewStatus: "accepted",
          ...(input as ActionItemInput),
        });
        applyDraftResponse(data.meeting);
        onToggle(false);
      }}
    />
  );
  return (
    <li
      className="action-item summary-action-item"
      aria-labelledby={titleId}
      aria-busy={pending}
    >
      <div className="meeting-item-heading">
        <h4
          className="meeting-text action-item-title"
          id={titleId}
          ref={title}
          tabIndex={-1}
        >
          {description}
        </h4>
        <div className="summary-item-status" role="status" aria-atomic="true">
          {isAdded && (
            <span className="meeting-status status-completed">
              <Icon name="check" size={14} /> Added to action items
            </span>
          )}
          {isDismissed && <span className="meeting-status">Dismissed</span>}
        </div>
      </div>
      {(addedItem || !isAdded) && (assignee || deadline) && (
        <dl className="action-item-details">
          {assignee && (
            <div>
              <dt>{suggestedOwner ? "Suggested assignee" : "Assigned to"}</dt>
              <dd>{assignee}</dd>
            </div>
          )}
          {deadline && (
            <div>
              <dt>{suggestedDue ? "Suggested due date" : "Due"}</dt>
              <dd>
                {dueAt ? <time dateTime={dueAt}>{deadline}</time> : deadline}
              </dd>
            </div>
          )}
        </dl>
      )}
      {(canAdd || canEdit || canReview) && (
        <div className="action-item-actions">
          {canAdd && (
            <MeetingDialogTrigger
              className="button button-primary"
              disabled={pending}
              aria-label={`Add action item: ${description}`}
              onClick={(event) => {
                setError("");
                returnFocus.current = event.currentTarget;
                onToggle(true);
              }}
            >
              Add action item
            </MeetingDialogTrigger>
          )}
          {canEdit && (
            <MeetingDialogTrigger
              className="button button-secondary"
              disabled={pending}
              aria-label={`Edit action item: ${description}`}
              onClick={(event) => {
                setError("");
                returnFocus.current = event.currentTarget;
                if (addedItem) onToggle(true);
                else setEditingSuggestion(true);
              }}
            >
              <Icon name="pencil" size={16} /> Edit action item
            </MeetingDialogTrigger>
          )}
          {canReview && (
            <button
              type="button"
              className="button button-quiet summary-review-button"
              disabled={pending}
              aria-label={`${reviewAction}: ${description}`}
              onClick={(event) => {
                returnFocus.current = event.currentTarget;
                void setReviewStatus(isDismissed ? "pending" : "rejected");
              }}
            >
              <PendingLabel
                pending={pending && !editorOpen}
                pendingLabel={isDismissed ? "Restoring…" : "Dismissing…"}
                label={isDismissed ? "Restore" : "Dismiss"}
              />
            </button>
          )}
        </div>
      )}
      {error && !editingSuggestion && (
        <p className="auth-alert" role="alert" ref={errorMessage} tabIndex={-1}>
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
          {itemForm}
        </MeetingDialog>
      )}
    </li>
  );
}
