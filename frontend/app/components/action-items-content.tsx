"use client";

import Link from "next/link";
import { flushSync } from "react-dom";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { fetchActionItems, type ActionItem } from "../lib/api";
import {
  dueLabel,
  dueSoonest,
  isOverdue,
  progressSummary,
  sortForList,
} from "../lib/action-items";
import { ActionItemCard } from "./action-item-card";
import { AuthGate } from "./auth-gate";
import { Icon } from "./icons";
import { InPageLink } from "./in-page-link";

type Tab = "assigned" | "created";
const SOONEST_LIMIT = 5;

const shortDate = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function ActionItemsContent() {
  const [items, setItems] = useState<ActionItem[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const prepare = useCallback(async (signal: AbortSignal) => {
    const data = await fetchActionItems(signal);
    if (!signal.aborted) {
      setItems(data.actionItems);
      setNow(Date.now());
    }
  }, []);
  return (
    <AuthGate prepare={prepare}>
      <ActionItemsView
        items={items}
        now={now}
        onChange={(updated) =>
          setItems((previous) =>
            previous.map((item) => (item.id === updated.id ? updated : item)),
          )
        }
      />
    </AuthGate>
  );
}

function ActionItemsView({
  items,
  now,
  onChange,
}: {
  items: ActionItem[];
  now: number;
  onChange: (item: ActionItem) => void;
}) {
  const assigned = items.filter((item) => item.assignedToMe);
  const created = items.filter((item) => item.createdByMe);
  const [tab, setTab] = useState<Tab>(
    assigned.length === 0 && created.length > 0 ? "created" : "assigned",
  );
  const activeFilter = useRef<HTMLButtonElement>(null);
  const restoreFilterFocus = useRef(false);
  useLayoutEffect(() => {
    if (restoreFilterFocus.current) {
      restoreFilterFocus.current = false;
      activeFilter.current?.focus();
    }
  }, [items]);

  function updateItem(item: ActionItem) {
    const remainsVisible =
      tab === "assigned" ? item.assignedToMe : item.createdByMe;
    if (!remainsVisible) restoreFilterFocus.current = true;
    onChange(item);
  }

  const progress = progressSummary(assigned, now);
  const soonest = dueSoonest(assigned, SOONEST_LIMIT);
  const shown = sortForList(tab === "assigned" ? assigned : created);
  const tabs: { value: Tab; label: string; count: number }[] = [
    { value: "assigned", label: "Assigned to me", count: assigned.length },
    { value: "created", label: "Created by me", count: created.length },
  ];

  return (
    <main id="main-content" className="page-width meetings-page">
      <div className="meetings-page-heading">
        <h1>Action items</h1>
      </div>
      <div className="action-summary">
        <section
          className="meeting-section"
          aria-labelledby="action-progress-heading"
        >
          <h2 id="action-progress-heading">Your progress</h2>
          {progress.total ? (
            <>
              <p className="action-progress-figure">
                <strong>{progress.completed}</strong> of {progress.total}{" "}
                completed
                <span>{progress.percent}%</span>
              </p>
              <div
                className="action-progress-bar"
                role="progressbar"
                aria-label="Action items completed"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.completed}
                aria-valuetext={`${progress.completed} of ${progress.total} completed`}
              >
                <span
                  style={{ transform: `scaleX(${progress.percent / 100})` }}
                />
              </div>
              <ul className="action-progress-counts">
                <li>
                  <strong>
                    {progress.total - progress.completed - progress.inProgress}
                  </strong>{" "}
                  Open
                </li>
                <li>
                  <strong>{progress.inProgress}</strong> In progress
                </li>
                <li className={progress.overdue ? "is-overdue" : undefined}>
                  <strong>{progress.overdue}</strong> Overdue
                </li>
              </ul>
            </>
          ) : (
            <p className="meeting-empty-copy">
              Nothing has been assigned to you yet.
            </p>
          )}
        </section>
        <section
          className="meeting-section"
          aria-labelledby="action-soonest-heading"
        >
          <h2 id="action-soonest-heading">Due soonest</h2>
          {soonest.length ? (
            <ol className="action-soonest">
              {soonest.map((item) => (
                <li
                  key={item.id}
                  className={isOverdue(item, now) ? "is-overdue" : undefined}
                >
                  <InPageLink
                    targetId={`item-${item.id}`}
                    context={tab}
                    showTarget={() => {
                      if (tab !== "assigned")
                        flushSync(() => setTab("assigned"));
                    }}
                    restoreContext={(previous) => {
                      if (previous === "assigned" || previous === "created") {
                        flushSync(() => setTab(previous));
                      }
                    }}
                  >
                    {item.description}
                  </InPageLink>
                  <span>
                    <time dateTime={item.dueAt}>{shortDate(item.dueAt)}</time>
                    {" · "}
                    {dueLabel(item, now)}
                  </span>
                  <span>{item.meetingTitle}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="meeting-empty-copy">
              {progress.total
                ? "You're all caught up."
                : "Assigned items will appear here by due date."}
            </p>
          )}
        </section>
      </div>
      <section aria-labelledby="action-list-heading" className="action-list">
        <div className="meetings-list-heading">
          <h2 id="action-list-heading">Your action items</h2>
          <div
            className="action-tabs"
            role="group"
            aria-label="Which action items"
          >
            {tabs.map((option) => (
              <button
                type="button"
                key={option.value}
                ref={tab === option.value ? activeFilter : undefined}
                aria-pressed={tab === option.value}
                onClick={() => setTab(option.value)}
              >
                {option.label}
                <span className="meeting-count">{option.count}</span>
              </button>
            ))}
          </div>
        </div>
        {shown.length ? (
          <ul className="meeting-list">
            {shown.map((item) => (
              <li
                key={item.id}
                id={`item-${item.id}`}
                tabIndex={-1}
                aria-labelledby={`action-${item.id}`}
              >
                <ActionItemCard
                  item={item}
                  now={now}
                  showMeeting
                  onChange={updateItem}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="meetings-placeholder">
            <span className="meeting-empty-icon">
              <Icon name="check-circle" size={28} />
            </span>
            <h3>
              {tab === "assigned"
                ? "No action items assigned to you"
                : "You haven't created any action items"}
            </h3>
            <p>
              {tab === "assigned"
                ? "Items a meeting owner assigns to you will appear here."
                : "Open one of your meetings to add action items for its participants."}
            </p>
            {tab === "created" && (
              <Link className="button button-secondary" href="/meetings/">
                Go to meetings
              </Link>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
