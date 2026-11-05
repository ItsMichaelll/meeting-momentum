"use client";

import { useEffect, useState } from "react";
import { fetchMeetings } from "../lib/api";

// The expected data to come from the database
type Meeting = {
  id: string;
  title: string;
  startsAt: string;
  status: "scheduled" | "completed" | "cancelled";
};

export function MeetingsContent() {
  // set setError and setMeetings to be used in useEffect
  const [error, setError] = useState("");
  const [meetings, setMeetings] = useState<Meeting[]>([
    {
      id: "meeting-123",
      title: "Sprint planning",
      startsAt: "2026-11-12T15:00:00Z",
      status: "scheduled",
    }
  ]);
  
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
      });

    return () => controller.abort();
  }, []);
  return (
    <main id="main-content" className="page-width empty-page">
      <h1>Meetings</h1>
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}

      <ul>
        {meetings.map((meeting) => (
          <li key={meeting.id}>
            <h2>{meeting.title}</h2>
            <p>{new Date(meeting.startsAt).toLocaleString()}</p>
            <p>Status: {meeting.status}</p>
          </li>
        ))}
      </ul>

    </main>
  );
}
