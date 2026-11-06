"use client";

import { useEffect, useState, type SubmitEvent } from "react";
import { fetchMeetings, createMeeting } from "../lib/api";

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

  // create meeting fields
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [formError, setFormError] = useState("");
  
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
  
  // FormEvent tells function it is from a form element
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");


    if(!title.trim()){
      setFormError("Enter meeting title")
    }

    // Validating start and end dates
    if (!startsAt || (endsAt && new Date(endsAt) <= new Date(startsAt))) {
      setFormError("Enter valid start and end times");
      return;
    }

    try {
      const data = await createMeeting({
        title: title.trim(),
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      });

      setMeetings((previous) => [...previous, data.meeting]);

      setTitle("");
      setStartsAt("");
      setEndsAt("");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not create meeting.",);
    }
    console.log("New meeting:", title);
  }

  return (
    <main id="main-content" className="page-width empty-page">
      <h1>Meetings</h1>

      <h2>Create Meeting</h2>
      <form onSubmit={handleSubmit}>
        <div style={{display: "flex", flexDirection:"column", width: "25%"}}>
          <label htmlFor="title">Meeting title</label>
          <input id="title" value={title} onChange={(event) => setTitle(event.target.value)} required/>

          <label htmlFor="title">Start Time</label>
          <input id="meeting-start" type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required/>

          <label htmlFor="title">End Time</label>
          <input id="meeting-end" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required/>
        </div>
        
        {/* Display form error after invalid submit */}
        {formError && <p role="alert">{formError}</p>}

        <button type="submit">Create meeting</button>
      </form>

      {loading && <p>Loading meetings…</p>}

      {error && (<p className="auth-alert" role="alert">{error}</p>)}

      {/* Add back !error to condition after backend done, bypasses sign in */}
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
