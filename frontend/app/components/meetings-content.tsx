"use client";

import { useEffect, useState } from "react";
import { fetchMeetings } from "../lib/api";

export function MeetingsContent() {
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetchMeetings(controller.signal).catch((err: unknown) => {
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
