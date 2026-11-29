"use client";

import { useId, useLayoutEffect, useRef, useState, type Ref } from "react";
import {
  retryTranscription,
  saveTranscript,
  type MeetingDetails,
  type Transcript,
} from "../lib/api";
import { Icon } from "./icons";
import { PendingLabel } from "./pending-label";
import { WorkStatus } from "./work-status";

const MAX_TRANSCRIPT_CHARS = 500_000;
const emptyTranscript = "The transcript can't be empty.";

const reviewedAt = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function RecordingTranscript({
  meetingId,
  recordingId,
  transcript,
  canManage,
  onChange,
}: {
  meetingId: string;
  recordingId: string;
  transcript: Transcript | null;
  canManage: boolean;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const titleId = useId();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const restoreFocus = useRef(false);
  const status = transcript?.status;
  const running = status === "queued" || status === "processing";
  const failed = status === "failed";

  useLayoutEffect(() => {
    if (starting) return;
    if (error) errorMessage.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      (action.current ?? heading.current)?.focus({ preventScroll: true });
    }
  }, [error, starting, status]);

  async function start() {
    if (!canManage || busy.current) return;
    busy.current = true;
    setStarting(true);
    setError("");
    try {
      const data = await retryTranscription(meetingId, recordingId);
      restoreFocus.current = true;
      onChange(data.meeting);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't start transcription. Please try again.",
      );
    } finally {
      busy.current = false;
      setStarting(false);
    }
  }

  if (status === "succeeded" && transcript) {
    return (
      <TranscriptReview
        key={transcript.id}
        titleId={titleId}
        heading={heading}
        meetingId={meetingId}
        transcript={transcript}
        canManage={canManage}
        onChange={onChange}
      />
    );
  }
  if (!transcript && !canManage) return null;

  return (
    <section className="transcript" aria-labelledby={titleId}>
      <div className="transcript-heading">
        <h4 id={titleId} ref={heading} tabIndex={-1}>
          Transcript
        </h4>
        {canManage && (
          <button
            type="button"
            ref={action}
            className="button button-secondary transcript-start"
            disabled={starting}
            onClick={() => void start()}
          >
            <PendingLabel
              pending={starting}
              label={
                running
                  ? "Check status"
                  : failed
                    ? "Retry transcription"
                    : "Transcribe"
              }
              pendingLabel={running ? "Checking…" : "Starting…"}
            />
          </button>
        )}
      </div>
      {running && (
        <WorkStatus
          kind="transcript"
          label="Transcribing recording"
          detail="This page checks automatically. The transcript will appear here when it’s ready."
        />
      )}
      {failed && (
        <p className="auth-alert" role="alert">
          {transcript?.errorMessage ?? "Transcription failed."}
        </p>
      )}
      {error && (
        <p className="auth-alert" role="alert" ref={errorMessage} tabIndex={-1}>
          {error}
        </p>
      )}
    </section>
  );
}

function TranscriptReview({
  meetingId,
  titleId,
  heading,
  transcript,
  canManage,
  onChange,
}: {
  meetingId: string;
  titleId: string;
  heading: Ref<HTMLHeadingElement>;
  transcript: Transcript;
  canManage: boolean;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const saved = transcript.text ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [operation, setOperation] = useState<"save" | "approve" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const restoreEditFocus = useRef(false);
  const formId = useId();
  const inputId = `transcript-${transcript.id}`;
  const approvalNote = `${inputId}-approval`;
  const errorId = `${inputId}-error`;
  const approved = transcript.reviewStatus === "approved";
  const editing = canManage && draft !== null;
  const dirty = editing && draft !== saved;
  const pending = operation !== null;

  useLayoutEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  useLayoutEffect(() => {
    if (pending) return;
    if (error) errorMessage.current?.focus();
    else if (!editing && restoreEditFocus.current) {
      restoreEditFocus.current = false;
      editButton.current?.focus({ preventScroll: true });
    }
  }, [editing, error, pending]);

  function closeEditor() {
    restoreEditFocus.current = true;
    setDraft(null);
    setError("");
  }

  async function submit(approve: boolean) {
    if (!canManage || busy.current || (!dirty && (!approve || approved)))
      return;
    const text = draft ?? saved;
    if (!text.trim()) {
      setError(emptyTranscript);
      return;
    }
    busy.current = true;
    setOperation(approve ? "approve" : "save");
    setError("");
    setNotice("");
    try {
      const data = await saveTranscript(
        meetingId,
        transcript.id,
        text,
        approve,
      );
      onChange(data.meeting);
      closeEditor();
      setNotice(
        approve
          ? "Transcript approved"
          : approved
            ? "Transcript saved. Approval cleared."
            : "Transcript saved",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save the transcript. Please try again.",
      );
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }

  return (
    <section
      className="transcript transcript-review"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (
          !editing ||
          pending ||
          event.defaultPrevented ||
          event.key !== "Escape"
        )
          return;
        event.preventDefault();
        closeEditor();
      }}
    >
      <div className="transcript-heading">
        <div className="transcript-title">
          <h4 id={titleId} ref={heading} tabIndex={-1}>
            Transcript
          </h4>
          <span
            className={`transcript-badge${approved ? " transcript-approved" : ""}`}
          >
            {approved ? "Approved" : "Needs review"}
          </span>
        </div>
        {canManage && (
          <div
            className="notes-actions transcript-review-actions"
            data-editing={editing || undefined}
          >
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
                    className="button button-secondary"
                    disabled={pending || !dirty}
                  >
                    <PendingLabel
                      pending={operation === "save"}
                      label="Save changes"
                    />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  ref={editButton}
                  className="button button-secondary"
                  disabled={pending}
                  onClick={() => {
                    setNotice("");
                    setError("");
                    setDraft(saved);
                  }}
                >
                  <Icon name="pencil" size={16} />
                  Edit transcript
                </button>
              )}
              {(editing || !approved) && (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={pending || (approved && !dirty)}
                  onClick={() => void submit(true)}
                >
                  <PendingLabel
                    pending={operation === "approve"}
                    label={
                      dirty || approved
                        ? "Save and approve"
                        : "Approve transcript"
                    }
                    pendingLabel="Approving…"
                  />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <p className="meeting-record-meta transcript-provenance">
        {approved && transcript.reviewedByName && transcript.reviewedAt ? (
          <>
            Approved by {transcript.reviewedByName} ·{" "}
            <time dateTime={transcript.reviewedAt}>
              {reviewedAt(transcript.reviewedAt)}
            </time>
          </>
        ) : transcript.edited ? (
          "Edited transcript"
        ) : (
          "Automatic transcript"
        )}
      </p>
      {editing && approved && (
        <p className="auth-hint transcript-approval-note" id={approvalNote}>
          Save changes clears the current approval. Save and approve records a
          new approval for the edited text.
        </p>
      )}
      {error && (
        <p
          className="auth-alert"
          id={errorId}
          role="alert"
          ref={errorMessage}
          tabIndex={-1}
        >
          {error}
        </p>
      )}
      {editing ? (
        <form
          id={formId}
          className="auth-form transcript-form"
          aria-busy={pending}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(false);
          }}
        >
          <label className="visually-hidden" htmlFor={inputId}>
            Transcript text
          </label>
          <textarea
            id={inputId}
            ref={input}
            className="transcript-editor"
            value={draft}
            rows={12}
            maxLength={MAX_TRANSCRIPT_CHARS}
            disabled={pending}
            aria-invalid={error === emptyTranscript || undefined}
            aria-describedby={
              [
                approved ? approvalNote : "",
                error === emptyTranscript ? errorId : "",
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
        </form>
      ) : saved ? (
        <div
          className="meeting-text transcript-text"
          role="region"
          aria-label="Transcript text"
          tabIndex={0}
        >
          {saved}
        </div>
      ) : (
        <p className="meeting-empty-copy">No transcript text available.</p>
      )}
    </section>
  );
}
