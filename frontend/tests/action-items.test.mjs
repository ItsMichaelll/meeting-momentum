import assert from "node:assert/strict";
import test from "node:test";
import {
  dueLabel,
  dueSoonest,
  isOverdue,
  progressSummary,
  sortForList,
} from "../app/lib/action-items.ts";

const now = new Date(2026, 11, 10, 12).getTime();
const at = (day, hour = 12) => new Date(2026, 11, day, hour).toISOString();
const items = [
  { id: "late", status: "open", dueAt: at(8) },
  { id: "soon", status: "in_progress", dueAt: at(11) },
  { id: "later", status: "open", dueAt: at(20) },
  { id: "done", status: "completed", dueAt: at(5) },
  { id: "dropped", status: "cancelled", dueAt: at(1) },
];

test("progress ignores cancelled items and counts overdue work", () => {
  assert.deepEqual(progressSummary(items, now), {
    total: 4,
    completed: 1,
    inProgress: 1,
    overdue: 1,
    percent: 25,
  });
  assert.equal(progressSummary([], now).percent, 0);
});

test("finished items are never overdue", () => {
  assert.equal(isOverdue(items[0], now), true);
  assert.equal(isOverdue(items[3], now), false);
  assert.equal(isOverdue(items[4], now), false);
});

test("due soonest lists unfinished work, overdue first", () => {
  assert.deepEqual(
    dueSoonest(items, 2).map((item) => item.id),
    ["late", "soon"],
  );
});

test("lists show unfinished work by due date before finished work", () => {
  assert.deepEqual(
    sortForList(items).map((item) => item.id),
    ["late", "soon", "later", "done", "dropped"],
  );
});

test("due labels are relative to today", () => {
  assert.equal(dueLabel(items[0], now), "Overdue by 2 days");
  assert.equal(
    dueLabel({ status: "open", dueAt: at(10, 9) }, now),
    "Overdue today",
  );
  assert.equal(
    dueLabel({ status: "open", dueAt: at(10, 18) }, now),
    "Due today",
  );
  assert.equal(dueLabel(items[1], now), "Due tomorrow");
  assert.equal(dueLabel(items[2], now), "Due in 10 days");
});
