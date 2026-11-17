"use client";

import { useCallback, useRef, useState, type SubmitEvent } from "react";
import { fetchMeetings, createMeeting } from "../lib/api";
import { Icon } from "./icons";
import { AuthGate } from "./auth-gate";
import { DateTimePicker } from "./date-time-picker";

type Meeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
};

function MeetingCard({ meeting }: { meeting: Meeting }) {
  const start = new Date(meeting.startsAt);
  const end = meeting.endsAt ? new Date(meeting.endsAt) : null;
  const minutes = end
    ? Math.round((end.getTime() - start.getTime()) / 60000)
    : null;
  const duration =
    minutes === null
      ? null
      : minutes < 60
        ? `${minutes} min`
        : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  const timeOptions = { hour: "numeric", minute: "2-digit" } as const;

  return (
    <li>
      <article className="meeting-card">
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
            {start.toLocaleTimeString(undefined, timeOptions)}
            {end && (
              <>
                {" "}
                – {end.toLocaleTimeString(undefined, timeOptions)}
                {end.toDateString() !== start.toDateString() && (
                  <>
                    {" "}
                    (
                    {end.toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                    )
                  </>
                )}
              </>
            )}
          </p>
        </div>
        {duration && <span className="meeting-duration">{duration}</span>}
      </article>
    </li>
  );
}

export function MeetingsContent() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const prepare = useCallback(async (signal: AbortSignal) => {
    // This authenticated endpoint also creates/reuses the caller's profile.
    // Keep the gate's spinner until both authentication and meeting data are ready.
    const data = await fetchMeetings(signal);
    if (!signal.aborted) setMeetings(data.meetings);
  }, []);

  return (
    <AuthGate prepare={prepare}>
      <MeetingsWorkspace
        meetings={meetings}
        onCreated={(meeting) =>
          setMeetings((previous) =>
            [...previous, meeting].sort(
              (a, b) =>
                new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
            ),
          )
        }
      />
    </AuthGate>
  );
}

function MeetingsWorkspace({
  meetings,
  onCreated,
}: {
  meetings: Meeting[];
  onCreated: (meeting: Meeting) => void;
}) {
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setFormError("");
    setNotice("");
    if (!title.trim()) {
      setFormError("Enter a meeting title.");
      return;
    }
    const start = new Date(startsAt);
    const end = endsAt ? new Date(endsAt) : null;
    if (!startsAt || Number.isNaN(start.getTime())) {
      setFormError("Choose a valid start date and time.");
      return;
    }
    if (end && (Number.isNaN(end.getTime()) || end <= start)) {
      setFormError("The end time must be after the start time.");
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      const data = await createMeeting({
        title: title.trim(),
        startsAt: start.toISOString(),
        endsAt: end?.toISOString() ?? null,
      });
      onCreated(data.meeting);
      setTitle("");
      setStartsAt("");
      setEndsAt("");
      setNotice("Meeting created.");
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "We couldn't create the meeting. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <main id="main-content" className="page-width meetings-page">
      <h1>Meetings</h1>
      <div className="meetings-layout">
        <section
          className="meeting-create-panel"
          aria-labelledby="create-meeting-title"
        >
          <div className="meeting-panel-icon">
            <Icon name="calendar" size={22} />
          </div>
          <h2 id="create-meeting-title">New meeting</h2>
          <form
            className="auth-form meeting-form"
            onSubmit={handleSubmit}
            aria-busy={pending}
          >
            <fieldset disabled={pending}>
              <div className="auth-field">
                <label htmlFor="meeting-title">Meeting title</label>
                <input
                  id="meeting-title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="e.g. Weekly check-in"
                  required
                />
              </div>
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
            </fieldset>
            <p id="meeting-time-hint" className="auth-hint">
              Times are in your local timezone.
            </p>
            {formError && (
              <p className="auth-alert" role="alert">
                {formError}
              </p>
            )}
            <p className="meeting-create-notice" role="status">
              {notice}
            </p>
            <button
              className="button button-primary auth-submit"
              type="submit"
              disabled={pending}
            >
              {pending ? "Creating meeting…" : "Create meeting"}
              <Icon name="arrow" size={18} />
            </button>
          </form>
        </section>

        <section
          className="meetings-results"
          aria-labelledby="meeting-list-title"
        >
          <div className="meetings-list-heading">
            <h2 id="meeting-list-title">Your meetings</h2>
            <span className="meeting-count">{meetings.length}</span>
          </div>
          {meetings.length === 0 ? (
            <div className="meetings-placeholder">
              <span className="meeting-empty-icon">
                <Icon name="calendar" size={28} />
              </span>
              <h3>No meetings yet</h3>
              <p>Create a meeting to get started.</p>
            </div>
          ) : (
            <ul className="meeting-list">
              {meetings.map((meeting) => (
                <MeetingCard key={meeting.id} meeting={meeting} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
