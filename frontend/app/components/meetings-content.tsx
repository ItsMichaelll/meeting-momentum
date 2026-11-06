"use client";

import { useEffect, useState } from "react";
import { fetchMeetings } from "../lib/api";

// The expected data to come from the database
type Meeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
};

// Meeting card component to display meeting details from props passed down
function MeetingCard({meeting}: {meeting: Meeting}) {
  return (
    <article className="meeting-card">
      <h2>{meeting.title}</h2>
      <p>{new Date(meeting.startsAt).toLocaleString()}</p>
      <p>Expected Duration: {" "} {(new Date(meeting.endsAt).getTime() - new Date(meeting.startsAt).getTime()) / 3600000}{" "}hours</p>
    </article>
  );
  // {" "} is a space
}

export function MeetingsContent() {
  // set setError and setMeetings to be used in useEffect
  const [error, setError] = useState("");
  const [meetings, setMeetings] = useState<Meeting[]>([
    {
      id: "1",
      title: "Sprint planning",
      startsAt: "2026-11-12T15:00:00Z",
      endsAt: "2026-11-12T18:00:00Z"
    }
  ]);

  const [loading, setLoading] = useState(true);
  
  useEffect(() => {
    const controller = new AbortController();

    void fetchMeetings(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted){
          // Populate interface with meeting data
          setMeetings(data.meetings);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(
            err instanceof Error
              ? err.message
              : "We couldn't load meetings. Please try again.",
          );
      })
      .finally(() => {
        // No longer loading by the end of fetchMeetings
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, []);
  return (
    <main id="main-content" className="page-width empty-page">
      <h1>Meetings</h1>

      {loading && <p>Loading meetings…</p>}

      {error && (<p className="auth-alert" role="alert">{error}</p>)}

      {/* Add back !error to condition after backend done */}
      {!loading && (
      meetings.length === 0 ? (
        <p>No meetings yet.</p>
      ) : (
        <div className="meeting-list">
          {meetings.map((meeting) => (
            <MeetingCard key={meeting.id} meeting={meeting} />
          ))}
        </div>
      )
    )}

    </main>
  );
}
