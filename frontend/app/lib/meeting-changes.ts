import type { MeetingDetails, MeetingInput } from "./api";

export type ApplyMeetingPatch = (
  patch: (current: MeetingDetails) => Partial<MeetingDetails>,
) => void;

export function upsertMeetingItem<T extends { id: string }>(
  items: T[],
  item: T,
): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

/** Omit untouched fields so a stale form cannot overwrite unrelated edits. */
export function meetingChanges(
  initial: MeetingDetails,
  input: MeetingInput,
): Partial<MeetingInput> {
  const changes: Partial<MeetingInput> = {};
  for (const key of ["title", "description", "agenda", "status"] as const) {
    if (input[key] !== initial[key])
      Object.assign(changes, { [key]: input[key] });
  }
  for (const key of ["startsAt", "endsAt"] as const) {
    const before = initial[key];
    const after = input[key];
    if (
      (before === null) !== (after === null) ||
      (before !== null &&
        after !== null &&
        Date.parse(before) !== Date.parse(after))
    )
      Object.assign(changes, { [key]: after });
  }
  const before = new Set([
    initial.ownerId,
    ...initial.participants.map((user) => user.id),
  ]);
  const after = new Set([...input.participantIds, initial.ownerId]);
  if (before.size !== after.size || [...before].some((id) => !after.has(id))) {
    changes.participantIds = input.participantIds;
  }
  return changes;
}
