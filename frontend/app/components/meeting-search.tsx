"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { searchMeetings, type SearchResult } from "../lib/api";
import { meetingUrl } from "../lib/meeting-links";

const matchLabel = {
  meeting: "Meeting title",
  decision: "Decision",
  action_item: "Action item",
} as const;
const date = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; term: string; message: string }
  | { kind: "done"; term: string; results: SearchResult[]; truncated: boolean };

export function MeetingSearch() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function run(term: string) {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setState({ kind: "loading" });
    try {
      const data = await searchMeetings(term, abort.signal);
      if (!abort.signal.aborted) setState({ kind: "done", term, ...data });
    } catch (error) {
      if (abort.signal.aborted) return;
      setState({
        kind: "error",
        term,
        message:
          error instanceof Error
            ? error.message === "Please try again in a moment."
              ? "Search couldn’t load."
              : error.message
            : "Search couldn't load.",
      });
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (term) void run(term);
  }

  function clear() {
    controller.current?.abort();
    setQuery("");
    setState({ kind: "idle" });
  }

  return (
    <section
      className="meeting-search"
      aria-labelledby="meeting-search-heading"
    >
      <h2 id="meeting-search-heading" className="visually-hidden">
        Search meetings
      </h2>
      <form className="meeting-search-form" role="search" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="meeting-search-input">
          Search meeting titles, decisions, and action items
        </label>
        <div className="meeting-search-input">
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" strokeLinecap="round" />
          </svg>
          <input
            id="meeting-search-input"
            type="search"
            value={query}
            maxLength={100}
            placeholder="Search titles, decisions, and action items"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <button
          type="submit"
          className="button button-primary"
          disabled={!query.trim() || state.kind === "loading"}
        >
          {state.kind === "loading" ? "Searching…" : "Search"}
        </button>
        {state.kind !== "idle" && (
          <button type="button" className="button button-quiet" onClick={clear}>
            Clear
          </button>
        )}
      </form>

      <div aria-live="polite">
        {state.kind === "error" && (
          <div className="auth-alert meeting-search-error">
            <p role="alert">{state.message}</p>
            <button
              type="button"
              className="meeting-search-retry"
              onClick={() => {
                setQuery(state.term);
                void run(state.term);
              }}
            >
              Retry
            </button>
          </div>
        )}
        {state.kind === "done" && state.results.length === 0 && (
          <p className="meetings-placeholder meeting-search-state">
            No meetings, decisions, or action items match “{state.term}”.
          </p>
        )}
        {state.kind === "done" && state.results.length > 0 && (
          <>
            <p className="meeting-record-meta">
              {state.truncated
                ? `Showing the first ${state.results.length} matches. Try a more specific search.`
                : `${state.results.length} ${state.results.length === 1 ? "match" : "matches"}`}
            </p>
            <ul className="meeting-record-list meeting-search-results">
              {state.results.map((result) => (
                <li
                  key={`${result.matchType}-${result.itemId ?? result.meetingId}`}
                >
                  <Link href={meetingUrl(result.meetingId)}>
                    <div className="meeting-search-result-title">
                      <strong>{result.title}</strong>
                      <span className="meeting-status">
                        {matchLabel[result.matchType]}
                      </span>
                    </div>
                    <span className="meeting-record-meta">
                      {date(result.startsAt)}
                    </span>
                    {result.matchType !== "meeting" && (
                      <p className="meeting-text">{result.text}</p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
