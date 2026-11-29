"use client";

import { PendingLabel } from "./pending-label";
import { PickerField } from "./picker-field";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  ActionItem,
  ActionItemChanges,
  ActionItemDraft,
  ActionItemStatus,
  User,
} from "../lib/api";
import { FieldError, useFormProblem } from "./form-problem";
import { DateTimePicker } from "./date-time-picker";
import { toLocalDateTime } from "./meeting-form";

// Matches the API limit.
const MAX_DESCRIPTION = 2000;

export function ActionItemForm({
  initial,
  draft,
  allowIncomplete = false,
  editProgress = false,
  participantsNotice,
  people,
  onSave,
  onCancel,
  onPendingChange,
  submitLabel,
}: {
  initial?: ActionItem;
  draft?: ActionItemDraft;
  allowIncomplete?: boolean;
  editProgress?: boolean;
  participantsNotice?: ReactNode;
  // Everyone invited to the meeting, including its owner.
  people: User[] | null;
  onSave: (item: ActionItemChanges) => Promise<void>;
  onCancel: () => void;
  onPendingChange?: (pending: boolean) => void;
  submitLabel: string;
}) {
  const id = useId();
  const original = initial ?? draft;
  const showDetails = !editProgress || !initial || initial.canManage;
  const showProgress = initial?.canUpdateProgress && editProgress;
  const suggestedAssignee =
    !initial && !draft?.assigneeId && draft?.suggestedOwner;
  const suggestedDue = !initial && !draft?.dueAt && draft?.suggestedDue;
  const assigneeHintId = `${id}-assignee-suggestion`;
  const originalDescription = original?.description ?? "";
  const originalAssignee = original?.assigneeId ?? "";
  const originalDue = toLocalDateTime(original?.dueAt ?? null);
  const [description, setDescription] = useState(originalDescription);
  const [assigneeId, setAssigneeId] = useState(originalAssignee);
  const [dueAt, setDueAt] = useState(originalDue);
  const [originalProgress] = useState(() => ({
    status: initial?.status ?? "open",
    notes: initial?.progressNotes ?? "",
  }));
  const [status, setStatus] = useState<ActionItemStatus>(
    originalProgress.status,
  );
  const [notes, setNotes] = useState(originalProgress.notes);
  const descriptionChanged = description.trim() !== originalDescription.trim();
  const assigneeChanged = assigneeId !== originalAssignee;
  const dueChanged = dueAt !== originalDue;
  const detailsChanged =
    showDetails && (descriptionChanged || assigneeChanged || dueChanged);
  const progressChanged =
    showProgress &&
    (status !== originalProgress.status || notes !== originalProgress.notes);
  const unchangedEdit =
    (initial !== undefined || allowIncomplete) &&
    !detailsChanged &&
    !progressChanged;
  const problem = useFormProblem();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // A reassigned person may have since left the meeting; keep them selectable.
  const available = people ?? [];
  const options =
    initial && !available.some((person) => person.id === initial.assigneeId)
      ? [
          ...available,
          { id: initial.assigneeId, displayName: initial.assigneeName },
        ]
      : available;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || unchangedEdit) return;
    problem.clear();
    const changes: ActionItemChanges = {};
    if (showDetails && (!initial || detailsChanged)) {
      if (!description.trim()) {
        problem.report(`${id}-description`, "Describe the action item.");
        return;
      }
      if (!assigneeId && !allowIncomplete) {
        problem.report(
          `${id}-assignee`,
          "Choose who this action item is assigned to.",
        );
        return;
      }
      const due = new Date(dueAt);
      if (dueAt ? Number.isNaN(due.getTime()) : !allowIncomplete) {
        problem.report(`${id}-due`, "Choose a valid due date and time.");
        return;
      }
      if (!initial || descriptionChanged)
        changes.description = description.trim();
      if (!initial || assigneeChanged) changes.assigneeId = assigneeId;
      if (!initial || dueChanged)
        changes.dueAt = dueAt ? due.toISOString() : "";
    }
    if (showProgress) {
      if (status !== originalProgress.status) changes.status = status;
      if (notes !== originalProgress.notes) changes.progressNotes = notes;
    }
    busy.current = true;
    setPending(true);
    onPendingChange?.(true);
    try {
      await onSave(changes);
    } catch (err) {
      problem.report(
        `${id}-save-error`,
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
      {!showDetails && <p className="meeting-text">{initial?.description}</p>}
      {showDetails && (
        <fieldset disabled={pending}>
          <div className="auth-field">
            <label htmlFor={`${id}-description`}>What needs to be done?</label>
            <textarea
              id={`${id}-description`}
              value={description}
              aria-invalid={
                problem.message(`${id}-description`) ? true : undefined
              }
              aria-describedby={
                problem.message(`${id}-description`)
                  ? `${id}-description-error`
                  : undefined
              }
              onChange={(event) => {
                setDescription(event.target.value);
                if (event.target.value.trim())
                  problem.clear(`${id}-description`);
              }}
              rows={3}
              maxLength={MAX_DESCRIPTION}
              required
              autoFocus
            />
            <FieldError
              id={`${id}-description-error`}
              message={problem.message(`${id}-description`)}
            />
          </div>
          <div className="meeting-form-row">
            <div className="auth-field">
              <PickerField
                label="Assigned to"
                optional={allowIncomplete}
                id={`${id}-assignee`}
                value={assigneeId}
                disabled={people === null}
                aria-invalid={
                  problem.message(`${id}-assignee`) ? true : undefined
                }
                aria-describedby={
                  [
                    problem.message(`${id}-assignee`) && `${id}-assignee-error`,
                    suggestedAssignee && assigneeHintId,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onChange={(event) => {
                  setAssigneeId(event.target.value);
                  if (event.target.value.trim())
                    problem.clear(`${id}-assignee`);
                }}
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
              </PickerField>
              <FieldError
                id={`${id}-assignee-error`}
                message={problem.message(`${id}-assignee`)}
              />
              {suggestedAssignee && (
                <p id={assigneeHintId} className="auth-hint field-suggestion">
                  Transcript suggestion · {suggestedAssignee}
                </p>
              )}
            </div>
            <DateTimePicker
              id={`${id}-due`}
              label="Due"
              optional={allowIncomplete}
              value={dueAt}
              error={problem.message(`${id}-due`)}
              hint={
                suggestedDue
                  ? `Transcript suggestion · ${suggestedDue}`
                  : undefined
              }
              onChange={(next) => {
                setDueAt(next);
                problem.clear(`${id}-due`);
              }}
            />
          </div>
          {participantsNotice}
        </fieldset>
      )}
      {showProgress && (
        <fieldset className="action-edit-progress" disabled={pending}>
          <div className="auth-field">
            <PickerField
              label="Status"
              id={`${id}-status`}
              value={status}
              onChange={(event) =>
                setStatus(event.target.value as ActionItemStatus)
              }
            >
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
            </PickerField>
          </div>
          <div className="auth-field">
            <label htmlFor={`${id}-progress`}>Progress notes</label>
            <textarea
              id={`${id}-progress`}
              value={notes}
              rows={3}
              maxLength={20000}
              placeholder="What's done, what's next, anything blocking?"
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
        </fieldset>
      )}
      {problem.message(`${id}-save-error`) && (
        <p className="auth-alert" id={`${id}-save-error`} tabIndex={-1}>
          {problem.message(`${id}-save-error`)}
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
          <PendingLabel pending={pending} label={submitLabel} />
        </button>
      </div>
    </form>
  );
}
