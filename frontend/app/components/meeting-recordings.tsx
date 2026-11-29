"use client";

import { useEffect, useRef, useState } from "react";
import {
  fetchMeeting,
  recordingProblem,
  type MeetingDetails,
  type Recording,
  type Transcript,
} from "../lib/api";
import type { ApplyMeetingPatch } from "../lib/meeting-changes";
import { RecordingTranscript } from "./recording-transcript";
import { Icon } from "./icons";
import { recordingUploadGuidance, useMeetingUploads } from "./upload-provider";
import { WorkStatus } from "./work-status";

// Transcribe reports completion to the backend, not the browser, so the page
// checks for finished transcripts while any are still running.
const TRANSCRIPT_REFRESH_MS = 15_000;

function isTranscribing(transcript?: Transcript | null) {
  return transcript?.status === "queued" || transcript?.status === "processing";
}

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
  onChange: ApplyMeetingPatch;
}) {
  const [fileError, setFileError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const canUpload = meeting.canManage && !meeting.deleting;
  // The API only accepts recordings for completed meetings.
  const uploadOpen = canUpload && meeting.status === "completed";
  const recordings = meeting.recordings ?? [];
  // Uploads run in the app-wide provider, so they continue if the user leaves
  // this page; finished uploads update the meeting while it is open.
  const { uploads, start } = useMeetingUploads(meeting.id, (upload) => {
    const uploaded = upload.meeting?.recordings;
    if (!uploaded) return;
    onChange((current) => {
      const recordings = current.recordings ?? [];
      const known = new Set(recordings.map((recording) => recording.id));
      const missing = uploaded.filter((recording) => !known.has(recording.id));
      return missing.length ? { recordings: [...recordings, ...missing] } : {};
    });
  });
  const active = uploads.find((upload) => upload.state === "uploading");
  const uploading = active !== undefined;
  const last = uploads.filter((upload) => upload.state !== "uploading").pop();
  const notice = last?.state === "done" ? `${last.fileName} uploaded` : "";
  const uploadedRecording = last?.meeting?.recordings
    ?.filter((recording) => recording.fileName === last.fileName)
    .pop();
  const autoTranscribing = isTranscribing(uploadedRecording?.transcript);
  const error =
    fileError || (last?.state === "error" ? (last.error ?? "") : "");
  const transcribing = recordings.some((recording) =>
    isTranscribing(recording.transcript),
  );

  useEffect(() => {
    if (!transcribing) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      fetchMeeting(meeting.id, controller.signal)
        .then(({ meeting: updated }) => {
          if (controller.signal.aborted || !updated.recordings) return;
          const transcripts = new Map(
            updated.recordings.map((recording) => [
              recording.id,
              recording.transcript,
            ]),
          );
          onChange((current) => ({
            recordings: current.recordings?.map((recording) => {
              const before = recording.transcript;
              const after = transcripts.get(recording.id);
              if (
                !before ||
                !after ||
                before.id !== after.id ||
                !isTranscribing(before) ||
                (before.status === "processing" && after.status === "queued")
              )
                return recording;
              return { ...recording, transcript: after };
            }),
          }));
        })
        // A missed refresh is retried on the next interval.
        .catch(() => undefined);
    }, TRANSCRIPT_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [transcribing, meeting.id, onChange]);

  function applyTranscriptChange(
    recording: Recording,
    updated: MeetingDetails,
  ) {
    const transcript = updated.recordings?.find(
      (item) => item.id === recording.id,
    )?.transcript;
    if (!transcript) return;
    onChange((current) => ({
      recordings: current.recordings?.map((item) => {
        if (item.id !== recording.id) return item;
        const before = recording.transcript;
        const latest = item.transcript;
        if (latest?.id !== before?.id && latest?.id !== transcript.id)
          return item;
        // A delayed status check should leave an already settled attempt alone.
        if (
          latest?.id === transcript.id &&
          before?.status !== latest.status &&
          !isTranscribing(latest)
        )
          return item;
        return { ...item, transcript };
      }),
    }));
  }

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
    <section className="meeting-section" aria-labelledby="recordings-heading">
      <div className="meeting-section-heading">
        <h2 id="recordings-heading" tabIndex={-1}>
          Recordings
        </h2>
        <span className="meeting-count">{recordings.length}</span>
        {uploadOpen && (
          <button
            type="button"
            className="button button-secondary action-add recording-upload-button"
            aria-describedby="recording-upload-format recording-upload-hint"
            aria-disabled={uploading || undefined}
            onClick={() => {
              if (!uploading) input.current?.click();
            }}
          >
            <Icon name="upload" size={16} />
            Upload recording
          </button>
        )}
      </div>
      {canUpload && (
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
          {uploadOpen ? (
            <div className="recording-upload-help">
              <p id="recording-upload-format">
                Choose an MP4 up to 2 GB. Upload starts as soon as you select
                the file.
              </p>
              <p id="recording-upload-hint">{recordingUploadGuidance}</p>
            </div>
          ) : (
            !active && (
              <p className="auth-hint">
                {meeting.status === "cancelled"
                  ? "Cancelled meetings can't have recordings uploaded."
                  : "You can upload a recording once this meeting is completed."}
              </p>
            )
          )}
          <p
            className="recording-upload-status notes-saved"
            role="status"
            aria-atomic="true"
          >
            {!active && notice && (
              <>
                <span>{notice}</span>
                {autoTranscribing && (
                  <span className="recording-upload-next">
                    Transcription started automatically.
                  </span>
                )}
              </>
            )}
          </p>
          {active && (
            <div className="recording-progress">
              <WorkStatus
                kind="upload"
                label="Uploading recording"
                detail={active.fileName}
                progress={active.progress}
                progressLabel="Recording upload progress"
                progressDescribedBy="recording-upload-hint"
              />
            </div>
          )}
          {error && (
            <p className="auth-alert" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {recordings.length ? (
        <ul className="meeting-recordings-list">
          {recordings.map((recording) => {
            const id = `recording-${recording.id}`;
            return (
              <li key={recording.id}>
                <article
                  id={id}
                  className="meeting-recording"
                  aria-labelledby={`${id}-title`}
                  tabIndex={-1}
                >
                  <header>
                    <h3 id={`${id}-title`} className="meeting-recording-title">
                      {recording.fileName}
                    </h3>
                    <p className="meeting-record-meta">
                      {formatBytes(recording.sizeBytes)} ·{" "}
                      {recording.uploadedByName} ·{" "}
                      <time dateTime={recording.uploadedAt}>
                        {uploadedAt(recording.uploadedAt)}
                      </time>
                    </p>
                  </header>
                  {recording.transcript !== undefined && (
                    <RecordingTranscript
                      meetingId={meeting.id}
                      recordingId={recording.id}
                      transcript={recording.transcript}
                      canManage={canUpload}
                      onChange={(updated) =>
                        applyTranscriptChange(recording, updated)
                      }
                    />
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No recordings uploaded yet.</p>
      )}
    </section>
  );
}
