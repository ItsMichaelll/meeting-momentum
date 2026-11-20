type Item = { status: string; dueAt: string };

export const isFinished = (item: Item) =>
  item.status === "completed" || item.status === "cancelled";

export const isOverdue = (item: Item, now: number) =>
  !isFinished(item) && new Date(item.dueAt).getTime() < now;

// Cancelled items no longer count toward anyone's progress.
export function progressSummary(items: Item[], now: number) {
  const counted = items.filter((item) => item.status !== "cancelled");
  const completed = counted.filter(
    (item) => item.status === "completed",
  ).length;
  return {
    total: counted.length,
    completed,
    inProgress: counted.filter((item) => item.status === "in_progress").length,
    overdue: counted.filter((item) => isOverdue(item, now)).length,
    percent: counted.length
      ? Math.round((completed / counted.length) * 100)
      : 0,
  };
}

const byDue = (a: Item, b: Item) =>
  new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();

// Unfinished work, earliest due first, so overdue items lead.
export function dueSoonest<T extends Item>(items: T[], limit: number): T[] {
  return items
    .filter((item) => !isFinished(item))
    .sort(byDue)
    .slice(0, limit);
}

// Unfinished work by due date, then finished work most recent first.
export function sortForList<T extends Item>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    isFinished(a) !== isFinished(b)
      ? Number(isFinished(a)) - Number(isFinished(b))
      : isFinished(a)
        ? byDue(b, a)
        : byDue(a, b),
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;
const midnight = (time: number) => {
  const date = new Date(time);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
};

// "Overdue by 2 days", "Due today", "Due tomorrow", "Due in 5 days".
export function dueLabel(item: Item, now: number) {
  const due = new Date(item.dueAt).getTime();
  const days = Math.round((midnight(due) - midnight(now)) / DAY_MS);
  if (isOverdue(item, now)) {
    if (days >= 0) return "Overdue today";
    return `Overdue by ${-days} day${days === -1 ? "" : "s"}`;
  }
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days > 1) return `Due in ${days} days`;
  return `Was due ${-days} day${days === -1 ? "" : "s"} ago`;
}
