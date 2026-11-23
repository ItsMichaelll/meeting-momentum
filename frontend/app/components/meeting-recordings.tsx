"use client";

import { useEffect, useRef, useState } from "react";
import {
  fetchMeeting,
  recordingProblem,
  type MeetingDetails,
} from "../lib/api";
import { RecordingTranscript } from "./recording-transcript";
import { useMeetingUploads } from "./upload-provider";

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
  const [fileError, setFileError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const recordings = meeting.recordings ?? [];
  // Uploads run in the app-wide provider, so they continue if the user leaves
  // this page; finished uploads update the meeting while it is open.
  const { uploads, start } = useMeetingUploads(meeting.id, (upload) => {
    if (upload.meeting) onChange(upload.meeting);
  });
  const active = uploads.find((upload) => upload.state === "uploading");
  const uploading = active !== undefined;
  const last = uploads.filter((upload) => upload.state !== "uploading").pop();
  const notice = last?.state === "done" ? `${last.fileName} uploaded` : "";
  const error =
    fileError || (last?.state === "error" ? (last.error ?? "") : "");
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

  function upload(file: File) {
    setFileError("");
    if (input.current) input.current.value = "";
    const problem = recordingProblem(file);
    if (problem) {
      setFileError(problem);
      return;
    }
    start(meeting, file);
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
                  // A meeting being deleted is read-only.
                  canManage={meeting.canManage && !meeting.deleting}
                  onChange={onChange}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No recordings uploaded yet.</p>
      )}
      {meeting.canManage && !meeting.deleting && (
        <div className="recording-upload">
          <input
            ref={input}
            id="recording-file"
            type="file"
            accept="video/mp4,.mp4"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) upload(file);
            }}
          />
          {active ? (
            <div className="recording-progress">
              <progress
                max={100}
                value={active.progress}
                aria-label="Recording upload progress"
              />
              <span role="status">
                Uploading… {active.progress}% · You can leave this page while it
                finishes.
              </span>
            </div>
          ) : meeting.status !== "completed" ? (
            <p className="auth-hint">
              {meeting.status === "cancelled"
                ? "Cancelled meetings can't have recordings uploaded."
                : "You can upload a recording once this meeting is completed."}
            </p>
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
