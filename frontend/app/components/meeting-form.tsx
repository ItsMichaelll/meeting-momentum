"use client";

import { PendingLabel } from "./pending-label";
import { PickerField } from "./picker-field";
import { useRef, useState, type FormEvent } from "react";
import {
  recordingProblem,
  type MeetingDetails,
  type MeetingInput,
  type MeetingStatus,
  type User,
} from "../lib/api";
import { recordingForStatus } from "../lib/new-meeting-recording";
import { FieldError, useFormProblem } from "./form-problem";
import { DateTimePicker } from "./date-time-picker";

export function toLocalDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export type MeetingEditSection = "meeting" | "schedule" | "participants";

export function MeetingForm({
  initial,
  users,
  ownerId,
  section = "meeting",
  onSave,
  onCancel,
  onPendingChange,
  submitLabel,
}: {
  initial?: MeetingDetails;
  users: User[];
  ownerId: string;
  section?: MeetingEditSection;
  onSave: (meeting: MeetingInput, recording: File | null) => Promise<void>;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
  submitLabel: string;
}) {
  const [recording, setRecording] = useState<File | null>(null);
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
  const problem = useFormProblem();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const recordingInput = useRef<HTMLInputElement>(null);
  const showDetails = section === "meeting";
  const showSchedule = section !== "participants";
  const showParticipants = section !== "schedule";
  const showRecording = showDetails && !initial && status === "completed";
  const selectedRecording = showRecording ? recording : null;
  const recordingError =
    selectedRecording && recordingProblem(selectedRecording);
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
    problem.clear();
    if (showDetails && !title.trim()) {
      problem.report("meeting-title", "Enter a meeting title.");
      return;
    }
    // A saved local time in the repeated DST hour keeps its original offset.
    const start =
      initial && startsAt === toLocalDateTime(initial.startsAt)
        ? initial.startsAt
        : startsAt;
    const end =
      initial && endsAt === toLocalDateTime(initial.endsAt)
        ? initial.endsAt
        : endsAt || null;
    const startDate = new Date(start);
    const endDate = end ? new Date(end) : null;
    if (showSchedule && (!start || Number.isNaN(startDate.getTime()))) {
      problem.report("meeting-start", "Choose a valid start date and time.");
      return;
    }
    if (
      showSchedule &&
      endDate &&
      (Number.isNaN(endDate.getTime()) || endDate <= startDate)
    ) {
      problem.report("meeting-end", "Choose an end time after the start time.");
      return;
    }
    if (recordingError) {
      recordingInput.current?.focus();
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
          startsAt: showSchedule ? startDate.toISOString() : start,
          endsAt: showSchedule ? (endDate?.toISOString() ?? null) : end,
          participantIds: participants,
        },
        selectedRecording,
      );
    } catch (err) {
      problem.report(
        "meeting-save-error",
        err instanceof Error
          ? err.message
          : "We couldn't save this meeting. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return (
    <form
      className="auth-form meeting-form meeting-editor"
      onSubmit={submit}
      aria-busy={pending}
      noValidate
    >
      <fieldset disabled={pending}>
        {showDetails && (
          <div className="meeting-form-row meeting-title-row">
            <div className="auth-field">
              <label htmlFor="meeting-title">Meeting title</label>
              <input
                id="meeting-title"
                value={title}
                aria-invalid={
                  problem.message("meeting-title") ? true : undefined
                }
                aria-describedby={
                  problem.message("meeting-title")
                    ? "meeting-title-error"
                    : undefined
                }
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (event.target.value.trim()) problem.clear("meeting-title");
                }}
                maxLength={200}
                required
                autoFocus
              />
              <FieldError
                id="meeting-title-error"
                message={problem.message("meeting-title")}
              />
            </div>
            <div className="auth-field">
              <PickerField
                label="Status"
                id="meeting-status"
                value={status}
                onChange={(event) => {
                  const nextStatus = event.target.value as MeetingStatus;
                  setStatus(nextStatus);
                  setRecording((file) => recordingForStatus(nextStatus, file));
                }}
              >
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </PickerField>
            </div>
          </div>
        )}
        {showRecording && (
          <div className="auth-field">
            <label htmlFor="meeting-recording">
              Recording <span className="meeting-optional">(optional)</span>
            </label>
            <p id="meeting-recording-hint" className="auth-hint">
              MP4, up to 2 GB. The upload starts after you create the meeting.
              You can keep using the app. Reloading or closing this tab stops
              the upload.
            </p>
            <div className="meeting-recording-picker">
              <input
                ref={recordingInput}
                id="meeting-recording"
                type="file"
                accept="video/mp4,.mp4"
                aria-invalid={recordingError ? true : undefined}
                aria-describedby={
                  recordingError
                    ? "meeting-recording-hint meeting-recording-error"
                    : "meeting-recording-hint"
                }
                onChange={(event) =>
                  setRecording(event.target.files?.[0] ?? null)
                }
              />
              <span aria-hidden="true">
                {recording?.name ?? "No file selected"}
              </span>
              {recording && (
                <button
                  type="button"
                  className="meeting-recording-remove"
                  onClick={() => {
                    if (recordingInput.current) {
                      recordingInput.current.value = "";
                      recordingInput.current.focus();
                    }
                    setRecording(null);
                  }}
                >
                  Remove recording
                </button>
              )}
            </div>
            {recordingError && (
              <p
                id="meeting-recording-error"
                className="auth-field-error"
                role="alert"
              >
                {recordingError}
              </p>
            )}
          </div>
        )}
        {showDetails && (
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
        )}
        {showSchedule && (
          <>
            <div className="meeting-form-row">
              <DateTimePicker
                id="meeting-start"
                label="Starts"
                value={startsAt}
                describedBy="meeting-time-hint"
                error={problem.message("meeting-start")}
                onChange={(next) => {
                  setStartsAt(next);
                  problem.clear("meeting-start");
                }}
              />
              <DateTimePicker
                id="meeting-end"
                label="Ends"
                value={endsAt}
                describedBy="meeting-time-hint"
                error={problem.message("meeting-end")}
                onChange={(next) => {
                  setEndsAt(next);
                  problem.clear("meeting-end");
                }}
                optional
              />
            </div>
            <p id="meeting-time-hint" className="auth-hint">
              Times are in your local timezone.
            </p>
          </>
        )}
        {showDetails && (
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
        )}
        {showParticipants && (
          <fieldset className="participant-picker">
            <legend>
              Participants{" "}
              <span className="participant-count">
                {participants.length + 1}
              </span>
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
        )}
      </fieldset>
      {problem.message("meeting-save-error") && (
        <p
          className="auth-alert"
          id="meeting-save-error"
          role="alert"
          tabIndex={-1}
        >
          {problem.message("meeting-save-error")}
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
          <PendingLabel pending={pending} label={submitLabel} />
        </button>
      </div>
    </form>
  );
}
