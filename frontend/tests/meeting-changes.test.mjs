import assert from "node:assert/strict";
import test from "node:test";
import { meetingChanges } from "../app/lib/meeting-changes.ts";

const initial = {
  title: "Original",
  description: "Description",
  agenda: "Agenda",
  status: "scheduled",
  startsAt: "2026-12-02T10:00:00Z",
  endsAt: "2026-12-02T11:00:00Z",
  ownerId: "owner",
  participants: [{ id: "member" }, { id: "owner" }],
};
const input = {
  title: initial.title,
  description: initial.description,
  agenda: initial.agenda,
  status: initial.status,
  startsAt: "2026-12-02T10:00:00.000Z",
  endsAt: "2026-12-02T11:00:00.000Z",
  participantIds: ["member"],
};

test("unchanged fields, equivalent dates, and reordered members produce no update", () => {
  assert.deepEqual(meetingChanges(initial, input), {});
  assert.deepEqual(
    meetingChanges(initial, {
      ...input,
      participantIds: ["owner", "member", "member"],
    }),
    {},
  );
});

test("separate stale forms preserve each other's unrelated edits", () => {
  const titlePatch = meetingChanges(initial, { ...input, title: "New title" });
  const participantPatch = meetingChanges(initial, {
    ...input,
    participantIds: ["other"],
  });
  assert.deepEqual(titlePatch, { title: "New title" });
  assert.deepEqual(participantPatch, { participantIds: ["other"] });
  assert.equal(
    { ...initial, ...titlePatch, ...participantPatch }.title,
    "New title",
  );
});

test("cleared optional fields and removed participants are included", () => {
  assert.deepEqual(
    meetingChanges(initial, {
      ...input,
      description: "",
      agenda: "",
      endsAt: null,
      participantIds: [],
    }),
    {
      description: "",
      agenda: "",
      endsAt: null,
      participantIds: [],
    },
  );
});

test("changed times and status are included", () => {
  assert.deepEqual(
    meetingChanges(initial, {
      ...input,
      startsAt: "2026-12-02T09:00:00Z",
      status: "cancelled",
    }),
    {
      startsAt: "2026-12-02T09:00:00Z",
      status: "cancelled",
    },
  );
});

test("legacy owner membership is implicit and does not trigger a replacement", () => {
  assert.deepEqual(
    meetingChanges({ ...initial, participants: [{ id: "member" }] }, input),
    {},
  );
});
