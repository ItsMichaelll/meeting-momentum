"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchMeetings,
  fetchUsers,
  createMeeting,
  type MeetingInput,
  type MeetingSummary,
  type User,
} from "../lib/api";
import { createMeetingWithRecording } from "../lib/new-meeting-recording";
import { Icon } from "./icons";
import { AuthGate } from "./auth-gate";
import { MeetingForm } from "./meeting-form";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";
import { MeetingSearch } from "./meeting-search";
import { SuccessNotice } from "./success-notice";
import { MeetingCalendar, type CalendarView } from "./meeting-calendar";

type MeetingsView = "list" | CalendarView;
const VIEWS: { value: MeetingsView; label: string }[] = [
  { value: "list", label: "List" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];
import { useStartUpload } from "./upload-provider";

export function meetingUrl(id: string) {
  return `/meetings/details/?id=${encodeURIComponent(id)}`;
}

function MeetingCard({ meeting }: { meeting: MeetingSummary }) {
  const start = new Date(meeting.startsAt);
  const end = meeting.endsAt ? new Date(meeting.endsAt) : null;
  const options = { hour: "numeric", minute: "2-digit" } as const;
  return (
    <li>
      <Link
        href={meetingUrl(meeting.id)}
        className="meeting-card meeting-card-link"
      >
        <div className="meeting-date" aria-hidden="true">
          <span>{start.toLocaleDateString(undefined, { month: "short" })}</span>
          <strong>{start.getDate()}</strong>
        </div>
        <div className="meeting-details">
          <h3>{meeting.title}</h3>
          <p className="meeting-day">
            <time dateTime={meeting.startsAt}>
              {start.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </time>
          </p>
          <p className="meeting-time">
            {start.toLocaleTimeString(undefined, options)}
            {end && (
              <>
                {" "}
                – {end.toLocaleTimeString(undefined, options)}
                {end.toDateString() !== start.toDateString() && (
                  <> ({end.toLocaleDateString()})</>
                )}
              </>
            )}
          </p>
        </div>
        <span
          className={`meeting-status status-${meeting.deleting ? "deleting" : (meeting.status ?? "scheduled")}`}
        >
          {meeting.deleting
            ? "Deleting…"
            : meeting.status === "completed"
              ? "Completed"
              : meeting.status === "cancelled"
                ? "Cancelled"
                : "Scheduled"}
        </span>
        <span className="meeting-card-arrow">
          <Icon name="arrow" size={18} />
        </span>
      </Link>
    </li>
  );
}

export function MeetingsContent() {
  const [meetings, setMeetings] = useState<MeetingSummary[]>([]);
  const [directory, setDirectory] = useState<{
    users: User[];
    currentUserId: string;
  }>({ users: [], currentUserId: "" });
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<MeetingSummary | null>(null);
  const [view, setView] = useState<MeetingsView>("list");
  const newMeetingButton = useRef<HTMLButtonElement>(null);
  const viewCreatedMeeting = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (created) viewCreatedMeeting.current?.focus();
  }, [created]);
  const startUpload = useStartUpload();
  const prepare = useCallback(async (signal: AbortSignal) => {
    const [data, users] = await Promise.all([
      fetchMeetings(signal),
      fetchUsers(signal),
    ]);
    if (!signal.aborted) {
      setMeetings(data.meetings);
      setDirectory(users);
    }
  }, []);
  async function create(meeting: MeetingInput, recording: File | null) {
    const savedMeeting = await createMeetingWithRecording(
      meeting,
      recording,
      createMeeting,
      startUpload,
    );
    setMeetings((previous) =>
      [...previous, savedMeeting].sort(
        (a, b) =>
          new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
      ),
    );
    setCreated(savedMeeting);
    setCreating(false);
  }
  return (
    <AuthGate prepare={prepare}>
      <main id="main-content" className="page-width meetings-page">
        <div className="meetings-page-heading">
          <h1>Meetings</h1>
          <MeetingDialogTrigger
            ref={newMeetingButton}
            className="button button-primary"

            onClick={() => setCreating(true)}
          >
            <span aria-hidden="true">+</span> New meeting
          </MeetingDialogTrigger>
        </div>
        <MeetingSearch />
        {created && (
          <SuccessNotice
            className="meeting-confirmation"
            title="Meeting created"
            description={created.title}
            action={{
              href: meetingUrl(created.id),
              label: "View meeting",
            }}
            actionRef={viewCreatedMeeting}
            onDismiss={() => {
              setCreated(null);
              newMeetingButton.current?.focus();
            }}
          />
        )}
        <section
          aria-labelledby="meeting-list-title"
          className="meeting-collection"
        >
          <div className="meetings-list-heading">
            <h2 id="meeting-list-title">Your meetings</h2>
            <span className="meeting-count">{meetings.length}</span>
            <div className="view-toggle" role="group" aria-label="Meeting view">
              {VIEWS.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  aria-pressed={view === option.value}
                  onClick={() => setView(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          {view !== "list" ? (
            <MeetingCalendar
              meetings={meetings}
              view={view}
              onViewChange={setView}
            />
          ) : meetings.length === 0 ? (
            <div className="meetings-placeholder">
              <span className="meeting-empty-icon">
                <Icon name="calendar" size={28} />
              </span>
              <h3>No meetings yet</h3>
              <p>Create a meeting, or ask its owner to add you.</p>
            </div>
          ) : (
            <ul className="meeting-list">
              {meetings.map((meeting) => (
                <MeetingCard meeting={meeting} key={meeting.id} />
              ))}
            </ul>
          )}
        </section>
        {creating && (
          <MeetingDialog
            title="New meeting"
            pending={pending}
            onClose={() => setCreating(false)}
          >
            <MeetingForm
              users={directory.users}
              ownerId={directory.currentUserId}
              onSave={create}
              onCancel={() => setCreating(false)}
              onPendingChange={setPending}
              submitLabel="Create meeting"
            />
          </MeetingDialog>
        )}
      </main>
    </AuthGate>
  );
}
