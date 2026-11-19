"use client";

import { useEffect, useRef, useState } from "react";
import {
  fetchMeeting,
  recordingProblem,
  uploadRecording,
  type MeetingDetails,
} from "../lib/api";
import { RecordingTranscript } from "./recording-transcript";

// Transcribe reports completion to the backend, not the browser, so the page
// checks for finished transcripts while any are still running.
const TRANSCRIPT_REFRESH_MS = 15_000;

export function formatBytes(bytes: number) {
  const units = ["bytes", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

const uploadedAt = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function MeetingRecordings({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const uploading = progress !== null;
  const recordings = meeting.recordings ?? [];
  const transcribing = recordings.some(
    (recording) =>
      recording.transcript?.status === "queued" ||
      recording.transcript?.status === "processing",
  );

  useEffect(() => {
    if (!transcribing) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      fetchMeeting(meeting.id, controller.signal)
        .then((data) => onChange(data.meeting))
        // A missed refresh is retried on the next interval.
        .catch(() => undefined);
    }, TRANSCRIPT_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [transcribing, meeting.id, onChange]);

  // Leaving the page would silently cancel a long upload.
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  async function upload(file: File) {
    setError("");
    setNotice("");
    const problem = recordingProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setProgress(0);
    try {
      const data = await uploadRecording(meeting.id, file, setProgress);
      onChange(data.meeting);
      setNotice(`${file.name} uploaded`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't upload that recording. Please try again.",
      );
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section
      className="meeting-section"
      aria-labelledby="recordings-heading"
      aria-busy={uploading}
    >
      <div className="meeting-section-heading">
        <h2 id="recordings-heading">Recordings</h2>
        <span className="meeting-count">{recordings.length}</span>
      </div>
      {recordings.length ? (
        <ul className="meeting-record-list">
          {recordings.map((recording) => (
            <li key={recording.id}>
              <p className="meeting-text">{recording.fileName}</p>
              <p className="meeting-record-meta">
                {formatBytes(recording.sizeBytes)} · {recording.uploadedByName}{" "}
                ·{" "}
                <time dateTime={recording.uploadedAt}>
                  {uploadedAt(recording.uploadedAt)}
                </time>
              </p>
              {recording.transcript !== undefined && (
                <RecordingTranscript
                  meetingId={meeting.id}
                  recordingId={recording.id}
                  transcript={recording.transcript}
                  canManage={meeting.canManage}
                  onChange={onChange}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No recordings uploaded yet.</p>
      )}
      {meeting.canManage && (
        <div className="recording-upload">
          <input
            ref={input}
            id="recording-file"
            type="file"
            accept="video/mp4,.mp4"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          {uploading ? (
            <div className="recording-progress">
              <progress
                max={100}
                value={progress}
                aria-label="Recording upload progress"
              />
              <span role="status">Uploading… {progress}%</span>
            </div>
          ) : (
            <div className="notes-actions">
              <span className="notes-saved" role="status" aria-atomic="true">
                {notice}
              </span>
              <div>
                <span className="auth-hint">MP4, up to 2 GB</span>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => input.current?.click()}
                >
                  Upload recording
                </button>
              </div>
            </div>
          )}
          {error && (
            <p className="auth-alert" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
