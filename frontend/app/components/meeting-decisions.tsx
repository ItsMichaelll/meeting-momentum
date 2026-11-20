"use client";

import { useRef, useState } from "react";
import {
  createDecision,
  MAX_DECISION_LENGTH,
  updateDecision,
  type MeetingDetails,
} from "../lib/api";

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function MeetingDecisions({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: (meeting: MeetingDetails) => void;
}) {
  const canEdit = meeting.canManage && !meeting.deleting;
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  async function run(action: () => Promise<MeetingDetails>, done: () => void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      onChange(await action());
      done();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save the decision. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function add() {
    const description = draft.trim();
    if (!description) {
      setError("Enter a decision before saving.");
      return;
    }
    void run(
      async () => (await createDecision(meeting.id, description)).meeting,
      () => setDraft(""),
    );
  }

  function saveEdit(decisionId: string, current: string) {
    const description = editText.trim();
    if (!description) {
      setError("A decision can't be empty.");
      return;
    }
    if (description === current) {
      setEditingId(null);
      return;
    }
    void run(
      async () =>
        (await updateDecision(meeting.id, decisionId, description)).meeting,
      () => setEditingId(null),
    );
  }

  return (
    <section className="meeting-section" aria-labelledby="decisions-heading">
      <div className="meeting-section-heading">
        <h2 id="decisions-heading">Decisions</h2>
        <span className="meeting-count">{meeting.decisions.length}</span>
      </div>
      {meeting.decisions.length ? (
        <ul className="meeting-record-list">
          {meeting.decisions.map((decision) => (
            <li key={decision.id}>
              {editingId === decision.id ? (
                <form
                  className="auth-form"
                  aria-busy={pending}
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveEdit(decision.id, decision.description);
                  }}
                >
                  <label className="visually-hidden" htmlFor="edit-decision">
                    Edit decision
                  </label>
                  <textarea
                    id="edit-decision"
                    value={editText}
                    maxLength={MAX_DECISION_LENGTH}
                    rows={3}
                    disabled={pending}
                    autoFocus
                    onChange={(event) => setEditText(event.target.value)}
                  />
                  <div className="notes-actions">
                    <span />
                    <div>
                      <button
                        type="button"
                        className="button button-quiet"
                        disabled={pending}
                        onClick={() => {
                          setEditingId(null);
                          setError("");
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="button button-primary"
                        disabled={pending || !editText.trim()}
                      >
                        {pending ? "Saving…" : "Save decision"}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <>
                  <p className="meeting-text">{decision.description}</p>
                  <p className="meeting-record-meta">
                    {decision.authorName} ·{" "}
                    <time dateTime={decision.createdAt}>
                      {dateTime(decision.createdAt)}
                    </time>
                    {canEdit && (
                      <>
                        {" · "}
                        <button
                          type="button"
                          className="decision-edit"
                          onClick={() => {
                            setError("");
                            setEditingId(decision.id);
                            setEditText(decision.description);
                          }}
                        >
                          Edit
                        </button>
                      </>
                    )}
                  </p>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No decisions recorded yet.</p>
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {canEdit && (
        <form
          className="auth-form"
          aria-busy={pending}
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <label className="visually-hidden" htmlFor="new-decision">
            Record a decision
          </label>
          <textarea
            id="new-decision"
            value={draft}
            maxLength={MAX_DECISION_LENGTH}
            rows={3}
            disabled={pending}
            placeholder="Record a decision made in this meeting."
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="notes-actions">
            <span />
            <button
              type="submit"
              className="button button-primary"
              disabled={pending || !draft.trim()}
            >
              {pending ? "Saving…" : "Add decision"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
