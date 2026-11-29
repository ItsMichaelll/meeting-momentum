"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { searchMeetings, type SearchResult } from "../lib/api";
import { meetingUrl } from "../lib/meeting-links";
import { Icon } from "./icons";

const matchLabel = {
  meeting: "Meeting title",
  decision: "Decision",
  action_item: "Action item",
} as const;
const date = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });

type State =
  | { kind: "idle" }
  | { kind: "loading"; term: string }
  | { kind: "error"; term: string; message: string }
  | { kind: "done"; term: string; results: SearchResult[]; truncated: boolean };

export function MeetingSearch() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const term = query.trim();
  const pending = state.kind === "loading" && state.term === term;
  const failure = state.kind === "error" && state.term === term ? state : null;
  const canClear = query.length > 0 || state.kind !== "idle";
  useEffect(() => () => controller.current?.abort(), []);

  async function run(term: string) {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setState({ kind: "loading", term });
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
    if (term && !pending) void run(term);
  }

  function clear() {
    controller.current?.abort();
    setQuery("");
    setState({ kind: "idle" });
    input.current?.focus();
  }

  let status = "";
  if (state.kind === "loading") status = "Searching…";
  if (state.kind === "done") {
    const count = state.results.length;
    if (!count)
      status = `No meetings, decisions, or action items match “${state.term}”.`;
    else if (state.truncated)
      status = `Showing the first ${count} matches. Try a more specific search.`;
    else status = `${count} ${count === 1 ? "match" : "matches"}`;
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
        <input
          ref={input}
          id="meeting-search-input"
          type="search"
          value={query}
          maxLength={100}
          placeholder="Search meetings"
          enterKeyHint="search"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && canClear) {
              event.preventDefault();
              clear();
            }
          }}
        />
        <button
          type="button"
          className="meeting-search-clear"
          aria-label="Clear search"
          title="Clear search"
          hidden={!canClear}
          onClick={clear}
        >
          <Icon name="close" size={18} />
        </button>
        <button
          type="submit"
          className="meeting-search-submit"
          aria-label="Search"
          title="Search"
          disabled={!term}
          aria-disabled={pending || undefined}
        >
          <Icon name="search" size={19} />
        </button>
      </form>

      <p
        role="status"
        className={
          state.kind === "done" && state.results.length === 0
            ? "meetings-placeholder meeting-search-state"
            : "meeting-record-meta"
        }
      >
        {status}
      </p>
      {failure && (
        <div className="auth-alert meeting-search-error">
          <p role="alert">{failure.message}</p>
          <button
            type="button"
            className="meeting-search-retry"
            onClick={() => {
              input.current?.focus();
              void run(failure.term);
            }}
          >
            Retry
          </button>
        </div>
      )}
      {state.kind === "done" && state.results.length > 0 && (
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
      )}
    </section>
  );
}
