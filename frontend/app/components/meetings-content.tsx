"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  fetchMeetings,
  fetchUsers,
  createMeeting,
  type MeetingInput,
  type MeetingSummary,
  type User,
} from "../lib/api";
import { Icon } from "./icons";
import { AuthGate } from "./auth-gate";
import { MeetingForm } from "./meeting-form";
import { MeetingDialog } from "./meeting-dialog";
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
  const [uploadStarted, setUploadStarted] = useState(false);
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
    const data = await createMeeting(meeting);
    // The recording uploads in the app-wide provider, so the user can keep
    // working (or leave this page) while it finishes; its toast reports the result.
    if (recording) startUpload(data.meeting, recording);
    setUploadStarted(recording !== null);
    setMeetings((previous) =>
      [...previous, data.meeting].sort(
        (a, b) =>
          new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
      ),
    );
    setCreated(data.meeting);
    setCreating(false);
  }
  return (
    <AuthGate prepare={prepare}>
      <main id="main-content" className="page-width meetings-page">
        <div className="meetings-page-heading">
          <h1>Meetings</h1>
          <button
            className="button button-primary"
            type="button"
            onClick={() => setCreating(true)}
          >
            <span aria-hidden="true">+</span> New meeting
          </button>
        </div>
        <MeetingSearch />
        {created && (
          <SuccessNotice
            className="meeting-confirmation"
            title="Meeting created"
            description={
              uploadStarted
                ? `${created.title} · Its recording is uploading; you can keep using the app.`
                : created.title
            }
            action={{ href: meetingUrl(created.id), label: "View meeting" }}
            onDismiss={() => setCreated(null)}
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
              allowRecording
            />
          </MeetingDialog>
        )}
      </main>
    </AuthGate>
  );
}
