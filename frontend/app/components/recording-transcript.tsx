"use client";

import { useRef, useState } from "react";
import {
  retryTranscription,
  saveTranscript,
  type MeetingDetails,
  type Transcript,
} from "../lib/api";

const MAX_TRANSCRIPT_CHARS = 500_000;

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
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setStarting(true);
    setError("");
    try {
      const data = await retryTranscription(meetingId, recordingId);
      onChange(data.meeting);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't start transcription. Please try again.",
      );
    } finally {
      setStarting(false);
    }
  }

  const startButton = (label: string) =>
    canManage && (
      <button
        type="button"
        className="button button-secondary"
        disabled={starting}
        onClick={() => void start()}
      >
        {starting ? "Starting…" : label}
      </button>
    );

  if (!transcript || transcript.status === "failed") {
    if (!transcript && !canManage) return null;
    return (
      <div className="transcript">
        {transcript && (
          <p className="auth-alert" role="alert">
            {transcript.errorMessage ?? "Transcription failed."}
          </p>
        )}
        {error && (
          <p className="auth-alert" role="alert">
            {error}
          </p>
        )}
        <div className="transcript-actions">
          {startButton(transcript ? "Retry transcription" : "Transcribe")}
        </div>
      </div>
    );
  }

  if (transcript.status !== "succeeded") {
    return (
      <div className="transcript">
        <p className="transcript-status status-with-spinner" role="status">
          <span className="inline-spinner" aria-hidden="true" />
          <span>
            Transcribing… This usually takes a few minutes and updates
            automatically.
          </span>
        </p>
        {/* Asks AWS directly in case the completion update was missed; it
            never starts a second transcription of a running job. */}
        {canManage && (
          <div className="transcript-actions">
            {error && (
              <span className="notes-status" role="status">
                {error}
              </span>
            )}
            <button
              type="button"
              className="button button-quiet"
              disabled={starting}
              onClick={() => void start()}
            >
              {starting ? "Checking…" : "Check status"}
            </button>
          </div>
        )}
      </div>
    );
  }

  const approved = transcript.reviewStatus === "approved";
  return (
    <details className="transcript">
      <summary>
        Transcript
        <span
          className={`transcript-badge ${approved ? "transcript-approved" : ""}`}
        >
          {approved ? "Approved" : "Needs review"}
        </span>
      </summary>
      <p className="meeting-record-meta">
        {approved && transcript.reviewedByName && transcript.reviewedAt
          ? `Approved by ${transcript.reviewedByName} · ${reviewedAt(transcript.reviewedAt)}`
          : transcript.edited
            ? "Edited, not yet approved"
            : "Automatic transcript, not yet reviewed"}
      </p>
      {canManage ? (
        <TranscriptEditor
          key={transcript.id}
          meetingId={meetingId}
          transcript={transcript}
          onChange={onChange}
        />
      ) : (
        <p className="meeting-text transcript-text">{transcript.text}</p>
      )}
    </details>
  );
}

function TranscriptEditor({
  meetingId,
  transcript,
  onChange,
}: {
  meetingId: string;
  transcript: Transcript;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const saved = transcript.text ?? "";
  const [text, setText] = useState(saved);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const dirty = text !== saved;
  const approved = transcript.reviewStatus === "approved";
  const id = `transcript-${transcript.id}`;

  async function submit(approve: boolean) {
    if (busy.current) return;
    if (!text.trim()) {
      setError("The transcript can't be empty.");
      return;
    }
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const data = await saveTranscript(
        meetingId,
        transcript.id,
        text,
        approve,
      );
      setText(text.trim());
      onChange(data.meeting);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save the transcript. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form
      className="auth-form"
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      <label className="visually-hidden" htmlFor={id}>
        Transcript text
      </label>
      <textarea
        id={id}
        className="transcript-editor"
        value={text}
        rows={12}
        maxLength={MAX_TRANSCRIPT_CHARS}
        disabled={pending}
        onChange={(event) => setText(event.target.value)}
      />
      {approved && dirty && (
        <p className="auth-hint">
          Saving these changes clears the approval until you approve again.
        </p>
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      <div className="notes-actions">
        <span className="notes-status" role="status" aria-atomic="true">
          {dirty ? "Unsaved changes" : ""}
        </span>
        <div>
          {dirty && (
            <button
              type="button"
              className="button button-quiet"
              disabled={pending}
              onClick={() => {
                setText(saved);
                setError("");
              }}
            >
              Discard changes
            </button>
          )}
          <button
            type="submit"
            className="button button-secondary"
            disabled={pending || !dirty}
          >
            Save changes
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={pending || (approved && !dirty)}
            onClick={() => void submit(true)}
          >
            {pending ? "Saving…" : dirty ? "Save and approve" : "Approve"}
          </button>
        </div>
      </div>
    </form>
  );
}
