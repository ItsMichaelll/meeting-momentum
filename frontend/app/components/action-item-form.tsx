"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import type {
  ActionItem,
  ActionItemDraft,
  ActionItemInput,
  User,
} from "../lib/api";
import { DateTimePicker } from "./date-time-picker";
import { toLocalDateTime } from "./meeting-form";

// Matches the API limit.
const MAX_DESCRIPTION = 2000;

export function ActionItemForm({
  initial,
  draft,
  allowIncomplete = false,
  people,
  onSave,
  onCancel,
  onPendingChange,
  submitLabel,
}: {
  initial?: ActionItem;
  draft?: ActionItemDraft;
  allowIncomplete?: boolean;
  // Everyone invited to the meeting, including its owner.
  people: User[];
  onSave: (item: Partial<ActionItemInput>) => Promise<void>;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
  submitLabel: string;
}) {
  const id = useId();
  const original = initial ?? draft;
  const originalDescription = original?.description ?? "";
  const originalAssignee = original?.assigneeId ?? "";
  const originalDue = toLocalDateTime(original?.dueAt ?? null);
  const [description, setDescription] = useState(originalDescription);
  const [assigneeId, setAssigneeId] = useState(originalAssignee);
  const [dueAt, setDueAt] = useState(originalDue);
  const descriptionChanged = description.trim() !== originalDescription.trim();
  const assigneeChanged = assigneeId !== originalAssignee;
  const dueChanged = dueAt !== originalDue;
  const unchangedEdit =
    (initial !== undefined || allowIncomplete) &&
    !descriptionChanged &&
    !assigneeChanged &&
    !dueChanged;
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
    if (busy.current || unchangedEdit) return;
    setError("");
    if (!description.trim()) {
      setError("Describe the action item.");
      return;
    }
    if (!assigneeId && !allowIncomplete) {
      setError("Choose who this action item is assigned to.");
      return;
    }
    const due = new Date(dueAt);
    if (dueAt ? Number.isNaN(due.getTime()) : !allowIncomplete) {
      setError("Choose a valid due date and time.");
      return;
    }
    const input: ActionItemInput = {
      description: description.trim(),
      assigneeId,
      dueAt: dueAt ? due.toISOString() : "",
    };
    // When editing, send only what changed.
    const changes: Partial<ActionItemInput> = initial
      ? Object.fromEntries(
          Object.entries({
            description: descriptionChanged ? input.description : undefined,
            assigneeId: assigneeChanged ? assigneeId : undefined,
            dueAt: dueChanged ? input.dueAt : undefined,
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
          <label htmlFor={`${id}-description`}>What needs to be done?</label>
          <textarea
            id={`${id}-description`}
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
            <label htmlFor={`${id}-assignee`}>
              Assigned to
              {allowIncomplete && (
                <span className="meeting-optional"> (optional)</span>
              )}
            </label>
            <select
              id={`${id}-assignee`}
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              required={!allowIncomplete}
            >
              <option value="" disabled={!allowIncomplete}>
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
            id={`${id}-due`}
            label="Due"
            optional={allowIncomplete}
            value={dueAt}
            onChange={setDueAt}
          />
        </div>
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
          disabled={pending || unchangedEdit}
        >
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
