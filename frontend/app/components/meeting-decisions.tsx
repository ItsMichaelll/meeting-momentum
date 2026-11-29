"use client";

import { PendingLabel } from "./pending-label";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";
import { Icon } from "./icons";
import { useLayoutEffect, useRef, useState } from "react";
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
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [operation, setOperation] = useState<"add" | "edit" | null>(null);
  const pending = operation !== null;
  const [error, setError] = useState("");
  const busy = useRef(false);
  const errorTarget = useRef<HTMLParagraphElement>(null);
  const restoreEdit = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (error && !pending) errorTarget.current?.focus();
  }, [error, pending]);
  useLayoutEffect(() => {
    if (editingId === null && restoreEdit.current) {
      document.getElementById(restoreEdit.current)?.focus();
      restoreEdit.current = null;
    }
  }, [editingId]);

  async function run(
    kind: "add" | "edit",
    action: () => Promise<MeetingDetails>,
    done: () => void,
  ) {
    if (busy.current) return;
    busy.current = true;
    setOperation(kind);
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
      setOperation(null);
    }
  }

  function add() {
    const description = draft.trim();
    if (!description) {
      setError("Enter a decision before saving.");
      return;
    }
    void run(
      "add",
      async () => (await createDecision(meeting.id, description)).meeting,
      () => {
        closeCreate();
        setNotice("Decision added");
      },
    );
  }

  function closeCreate() {
    setCreating(false);
    setDraft("");
    setError("");
  }

  function closeEdit(decisionId: string) {
    restoreEdit.current = `decision-edit-${decisionId}`;
    setEditingId(null);
    setError("");
  }

  function saveEdit(decisionId: string, current: string) {
    const description = editText.trim();
    if (!description) {
      setError("A decision can't be empty.");
      return;
    }
    if (description === current) {
      closeEdit(decisionId);
      return;
    }
    void run(
      "edit",
      async () =>
        (await updateDecision(meeting.id, decisionId, description)).meeting,
      () => {
        closeEdit(decisionId);
        setNotice("Decision updated");
      },
    );
  }

  return (
    <section className="meeting-section" aria-labelledby="decisions-heading">
      <div className="meeting-section-heading">
        <h2 id="decisions-heading">Decisions</h2>
        <span className="meeting-count">{meeting.decisions.length}</span>
        {canEdit && (
          <MeetingDialogTrigger
            className="button button-secondary action-add"
            disabled={operation === "edit"}
            onClick={() => {
              setNotice("");
              setError("");
              setCreating(true);
            }}
          >
            <span aria-hidden="true">+</span> Add decision
          </MeetingDialogTrigger>
        )}
      </div>
      <p className="notes-saved" role="status" aria-atomic="true">
        {notice}
      </p>
      {meeting.decisions.length ? (
        <ul className="meeting-action-items-list">
          {meeting.decisions.map((decision) => (
            <li key={decision.id}>
              <article
                className="action-item"
                aria-labelledby={`decision-${decision.id}`}
              >
                <div className="meeting-item-heading">
                  <h3
                    id={`decision-${decision.id}`}
                    className="meeting-text action-item-title"
                  >
                    {decision.description}
                  </h3>
                </div>
                <dl className="action-item-details">
                  <div>
                    <dt>Recorded by</dt>
                    <dd>{decision.authorName}</dd>
                  </div>
                  <div>
                    <dt>Recorded on</dt>
                    <dd>
                      <time dateTime={decision.createdAt}>
                        {dateTime(decision.createdAt)}
                      </time>
                    </dd>
                  </div>
                </dl>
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
                    {!creating && error && (
                      <p className="auth-alert" ref={errorTarget} tabIndex={-1}>
                        {error}
                      </p>
                    )}
                    <div className="action-item-actions">
                      <button
                        type="button"
                        className="button button-quiet"
                        disabled={pending}
                        onClick={() => closeEdit(decision.id)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="button button-primary"
                        disabled={pending || !editText.trim()}
                      >
                        <PendingLabel
                          label="Save decision"
                          pending={operation === "edit"}
                        />
                      </button>
                    </div>
                  </form>
                ) : (
                  canEdit && (
                    <div className="action-item-actions">
                      <button
                        id={`decision-edit-${decision.id}`}
                        type="button"
                        className="button button-secondary"
                        disabled={pending || editingId !== null}
                        onClick={() => {
                          setNotice("");
                          setError("");
                          setEditingId(decision.id);
                          setEditText(decision.description);
                        }}
                      >
                        <Icon name="pencil" size={16} /> Edit decision
                      </button>
                    </div>
                  )
                )}
              </article>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meeting-empty-copy">No decisions recorded yet.</p>
      )}
      {canEdit && creating && (
        <MeetingDialog
          title="New decision"
          pending={pending}
          onClose={closeCreate}
          focusFirstField
        >
          <form
            className="auth-form meeting-form meeting-editor"
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <div className="auth-field">
              <label htmlFor="new-decision">Decision</label>
              <textarea
                id="new-decision"
                value={draft}
                maxLength={MAX_DECISION_LENGTH}
                rows={3}
                disabled={pending}
                required
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
            {error && (
              <p className="auth-alert" ref={errorTarget} tabIndex={-1}>
                {error}
              </p>
            )}
            <div className="meeting-form-actions">
              <button
                type="button"
                className="button button-quiet"
                disabled={pending}
                onClick={closeCreate}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button button-primary"
                disabled={pending || !draft.trim()}
              >
                <PendingLabel
                  label="Add decision"
                  pending={operation === "add"}
                />
              </button>
            </div>
          </form>
        </MeetingDialog>
      )}
    </section>
  );
}
