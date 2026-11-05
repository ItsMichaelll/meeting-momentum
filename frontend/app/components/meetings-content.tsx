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
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  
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
    </main>
  );
}
