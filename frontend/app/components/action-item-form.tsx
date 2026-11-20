"use client";

import { useRef, useState, type FormEvent } from "react";
import type { ActionItem, ActionItemInput, User } from "../lib/api";
import { DateTimePicker } from "./date-time-picker";
import { toLocalDateTime } from "./meeting-form";

// Matches the API limit.
const MAX_DESCRIPTION = 2000;

export function ActionItemForm({
  initial,
  people,
  onSave,
  onCancel,
  onPendingChange,
  submitLabel,
}: {
  initial?: ActionItem;
  // Everyone invited to the meeting, including its owner.
  people: User[];
  onSave: (item: Partial<ActionItemInput>) => Promise<void>;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
  submitLabel: string;
}) {
  const [description, setDescription] = useState(initial?.description ?? "");
  const [assigneeId, setAssigneeId] = useState(initial?.assigneeId ?? "");
  const [dueAt, setDueAt] = useState(toLocalDateTime(initial?.dueAt ?? null));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // A reassigned person may have since left the meeting; keep them selectable.
  const options =
    initial && !people.some((person) => person.id === initial.assigneeId)
      ? [
          ...people,
          { id: initial.assigneeId, displayName: initial.assigneeName },
        ]
      : people;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setError("");
    if (!description.trim()) {
      setError("Describe the action item.");
      return;
    }
    if (!assigneeId) {
      setError("Choose who this action item is assigned to.");
      return;
    }
    const due = new Date(dueAt);
    if (!dueAt || Number.isNaN(due.getTime())) {
      setError("Choose a valid due date and time.");
      return;
    }
    const input: ActionItemInput = {
      description: description.trim(),
      assigneeId,
      dueAt: due.toISOString(),
    };
    // When editing, send only what changed.
    const changes: Partial<ActionItemInput> = initial
      ? Object.fromEntries(
          Object.entries({
            description:
              input.description !== initial.description
                ? input.description
                : undefined,
            assigneeId:
              assigneeId !== initial.assigneeId ? assigneeId : undefined,
            dueAt:
              dueAt !== toLocalDateTime(initial.dueAt)
                ? input.dueAt
                : undefined,
          }).filter(([, value]) => value !== undefined),
        )
      : input;
    busy.current = true;
    setPending(true);
    onPendingChange?.(true);
    try {
      await onSave(changes);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save this action item. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return (
    <form
      className="auth-form meeting-form meeting-editor"
      onSubmit={submit}
      aria-busy={pending}
      noValidate
    >
      <fieldset disabled={pending}>
        <div className="auth-field">
          <label htmlFor="action-description">What needs to be done?</label>
          <textarea
            id="action-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            maxLength={MAX_DESCRIPTION}
            required
            autoFocus
          />
        </div>
        <div className="meeting-form-row">
          <div className="auth-field">
            <label htmlFor="action-assignee">Assigned to</label>
            <select
              id="action-assignee"
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              required
            >
              <option value="" disabled>
                Choose a participant
              </option>
              {options.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
            </select>
          </div>
          <DateTimePicker
            id="action-due"
            label="Due"
            value={dueAt}
            onChange={setDueAt}
          />
        </div>
        <p className="auth-hint">
          Only people invited to this meeting can be assigned. Times are in your
          local timezone.
        </p>
      </fieldset>
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      <div className="meeting-form-actions">
        <button
          type="button"
          className="button button-quiet"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={pending}
        >
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
