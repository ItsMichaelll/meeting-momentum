"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  recordingProblem,
  type MeetingDetails,
  type MeetingInput,
  type MeetingStatus,
  type User,
} from "../lib/api";
import { DateTimePicker } from "./date-time-picker";

export function toLocalDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function MeetingForm({
  initial,
  users,
  ownerId,
  onSave,
  onCancel,
  onPendingChange,
  submitLabel,
  allowRecording = false,
}: {
  initial?: MeetingDetails;
  users: User[];
  ownerId: string;
  onSave: (
    meeting: MeetingInput,
    recording: File | null,
    onUploadProgress: (percent: number) => void,
  ) => Promise<void>;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
  submitLabel: string;
  allowRecording?: boolean;
}) {
  const [recording, setRecording] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [agenda, setAgenda] = useState(initial?.agenda ?? "");
  const [status, setStatus] = useState<MeetingStatus>(
    initial?.status ?? "scheduled",
  );
  const [startsAt, setStartsAt] = useState(
    toLocalDateTime(initial?.startsAt ?? null),
  );
  const [endsAt, setEndsAt] = useState(
    toLocalDateTime(initial?.endsAt ?? null),
  );
  const [participants, setParticipants] = useState<string[]>(
    initial?.participants
      .filter((user) => user.id !== ownerId)
      .map((user) => user.id) ?? [],
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const visibleUsers = users.filter(
    (user) =>
      user.id !== ownerId &&
      user.displayName
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setError("");
    if (!title.trim()) {
      setError("Enter a meeting title.");
      form.current?.querySelector<HTMLInputElement>("#meeting-title")?.focus();
      return;
    }
    const start = new Date(startsAt);
    const end = endsAt ? new Date(endsAt) : null;
    if (!startsAt || Number.isNaN(start.getTime())) {
      setError("Choose a valid start date and time.");
      return;
    }
    if (end && (Number.isNaN(end.getTime()) || end <= start)) {
      setError("The end time must be after the start time.");
      return;
    }
    const recordingError = recording && recordingProblem(recording);
    if (recordingError) {
      setError(recordingError);
      return;
    }
    busy.current = true;
    setPending(true);
    onPendingChange?.(true);
    try {
      await onSave(
        {
          title: title.trim(),
          description,
          agenda,
          status,
          startsAt:
            initial && startsAt === toLocalDateTime(initial.startsAt)
              ? initial.startsAt
              : start.toISOString(),
          endsAt:
            initial && endsAt === toLocalDateTime(initial.endsAt)
              ? initial.endsAt
              : (end?.toISOString() ?? null),
          participantIds: participants,
        },
        recording,
        setUploadProgress,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save this meeting. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
      setUploadProgress(null);
      onPendingChange?.(false);
    }
  }

  return (
    <form
      ref={form}
      className="auth-form meeting-form meeting-editor"
      onSubmit={submit}
      aria-busy={pending}
      noValidate
    >
      <fieldset disabled={pending}>
        <div className="meeting-form-row meeting-title-row">
          <div className="auth-field">
            <label htmlFor="meeting-title">Meeting title</label>
            <input
              id="meeting-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              required
              autoFocus
            />
          </div>
          <div className="auth-field">
            <label htmlFor="meeting-status">Status</label>
            <select
              id="meeting-status"
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as MeetingStatus)
              }
            >
              <option value="scheduled">Scheduled</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
        <div className="auth-field">
          <label htmlFor="meeting-description">
            Description <span className="meeting-optional">(optional)</span>
          </label>
          <textarea
            id="meeting-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            maxLength={20000}
          />
        </div>
        <div className="meeting-form-row">
          <DateTimePicker
            id="meeting-start"
            label="Starts"
            value={startsAt}
            onChange={setStartsAt}
          />
          <DateTimePicker
            id="meeting-end"
            label="Ends"
            value={endsAt}
            onChange={setEndsAt}
            optional
          />
        </div>
        <p id="meeting-time-hint" className="auth-hint">
          Times are in your local timezone.
        </p>
        <div className="auth-field">
          <label htmlFor="meeting-agenda">Agenda</label>
          <textarea
            id="meeting-agenda"
            value={agenda}
            onChange={(event) => setAgenda(event.target.value)}
            rows={3}
            maxLength={20000}
            placeholder="What will you cover?"
          />
        </div>
        {allowRecording && (
          <div className="auth-field">
            <label htmlFor="meeting-recording">
              Recording <span className="meeting-optional">(optional)</span>
            </label>
            <input
              id="meeting-recording"
              type="file"
              accept="video/mp4,.mp4"
              aria-describedby="meeting-recording-hint"
              onChange={(event) =>
                setRecording(event.target.files?.[0] ?? null)
              }
            />
            <p id="meeting-recording-hint" className="auth-hint">
              MP4, up to 2 GB. It uploads after the meeting is created.
            </p>
          </div>
        )}
        <fieldset className="participant-picker">
          <legend>
            Participants{" "}
            <span className="participant-count">{participants.length + 1}</span>
          </legend>
          <label
            className="participant-search-label"
            htmlFor="participant-search"
          >
            Find a person
          </label>
          <input
            id="participant-search"
            className="participant-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            placeholder="Search by name"
          />
          <div className="participant-options">
            <label className="participant-option participant-owner">
              <input type="checkbox" checked disabled />
              <span>
                {users.find((user) => user.id === ownerId)?.displayName ??
                  "You"}
                <small>Meeting owner · always included</small>
              </span>
            </label>
            {visibleUsers.map((user) => (
              <label className="participant-option" key={user.id}>
                <input
                  type="checkbox"
                  checked={participants.includes(user.id)}
                  onChange={(event) =>
                    setParticipants((previous) =>
                      event.target.checked
                        ? [...previous, user.id]
                        : previous.filter((id) => id !== user.id),
                    )
                  }
                />
                <span>{user.displayName}</span>
              </label>
            ))}
            {visibleUsers.length === 0 && (
              <p className="participant-empty" role="status">
                {search
                  ? "No people match that name."
                  : "Other users will appear here after they sign in."}
              </p>
            )}
          </div>
        </fieldset>
      </fieldset>
      {uploadProgress !== null && (
        <div className="recording-progress">
          <progress
            max={100}
            value={uploadProgress}
            aria-label="Recording upload progress"
          />
          <span role="status">Uploading recording… {uploadProgress}%</span>
        </div>
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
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
          {pending
            ? uploadProgress !== null
              ? "Uploading…"
              : "Saving…"
            : submitLabel}
        </button>
      </div>
    </form>
  );
}
