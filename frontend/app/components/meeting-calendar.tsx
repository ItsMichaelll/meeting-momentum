"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  fetchMeeting,
  type MeetingDetails,
  type MeetingSummary,
} from "../lib/api";
import { MeetingDialog } from "./meeting-dialog";

export type CalendarView = "month" | "week";

const MINUTES_PER_DAY = 24 * 60;
const HOUR_HEIGHT = 48;
const DEFAULT_DURATION_MINUTES = 30;
const FIRST_VISIBLE_HOUR = 7;
const MONTH_CHIP_LIMIT = 3;
const timeFormat = { hour: "numeric", minute: "2-digit" } as const;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}
function startOfWeek(date: Date) {
  return addDays(startOfDay(date), -date.getDay());
}
function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

function meetingRange(meeting: MeetingSummary) {
  const start = new Date(meeting.startsAt);
  let end = meeting.endsAt ? new Date(meeting.endsAt) : null;
  if (!end || end <= start) {
    end = new Date(start.getTime() + DEFAULT_DURATION_MINUTES * 60000);
  }
  return { start, end };
}

type Segment = {
  meeting: MeetingSummary;
  start: Date;
  end: Date;
  // Minutes from midnight of the day the segment is drawn on.
  top: number;
  bottom: number;
};

// The part of each meeting that falls on the given day, earliest first.
function segmentsForDay(meetings: MeetingSummary[], day: Date): Segment[] {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const segments: Segment[] = [];
  for (const meeting of meetings) {
    const { start, end } = meetingRange(meeting);
    if (end <= dayStart || start >= dayEnd) continue;
    const top =
      start <= dayStart ? 0 : start.getHours() * 60 + start.getMinutes();
    const bottom =
      end >= dayEnd
        ? MINUTES_PER_DAY
        : Math.max(top + 1, end.getHours() * 60 + end.getMinutes());
    segments.push({ meeting, start, end, top, bottom });
  }
  return segments.sort((a, b) => a.top - b.top || b.bottom - a.bottom);
}

type PlacedSegment = Segment & { column: number; columns: number };

// Overlapping meetings share the day's width instead of covering each other.
function placeSegments(segments: Segment[]): PlacedSegment[] {
  const placed: PlacedSegment[] = [];
  let group: PlacedSegment[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -1;
  const closeGroup = () => {
    for (const item of group) item.columns = columnEnds.length;
    group = [];
    columnEnds = [];
  };
  for (const segment of segments) {
    if (segment.top >= groupEnd) closeGroup();
    let column = columnEnds.findIndex((end) => end <= segment.top);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = segment.bottom;
    groupEnd = Math.max(groupEnd, segment.bottom);
    const item = { ...segment, column, columns: 1 };
    group.push(item);
    placed.push(item);
  }
  closeGroup();
  return placed;
}

function formatRange(start: Date, end: Date) {
  const startText = start.toLocaleTimeString(undefined, timeFormat);
  const endText = end.toLocaleTimeString(undefined, timeFormat);
  return sameDay(start, end)
    ? `${startText} – ${endText}`
    : `${startText} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${endText}`;
}

function meetingLabel(meeting: MeetingSummary) {
  const { start, end } = meetingRange(meeting);
  const day = start.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return `${meeting.title}, ${day}, ${formatRange(start, end)}`;
}

function statusLabel(status: MeetingSummary["status"]) {
  if (status === "completed") return "Completed";
  if (status === "cancelled") return "Cancelled";
  return "Scheduled";
}

function headingFor(view: CalendarView, anchor: Date) {
  if (view === "month") {
    return anchor.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });
  }
  const first = startOfWeek(anchor);
  const last = addDays(first, 6);
  const sameYear = first.getFullYear() === last.getFullYear();
  const firstText = first.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const lastText = last.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${firstText} – ${lastText}`;
}

export function MeetingCalendar({
  meetings,
  view,
  onViewChange,
}: {
  meetings: MeetingSummary[];
  view: CalendarView;
  onViewChange: (view: CalendarView) => void;
}) {
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [selected, setSelected] = useState<MeetingSummary | null>(null);
  function move(step: number) {
    setAnchor((current) =>
      view === "month"
        ? new Date(current.getFullYear(), current.getMonth() + step, 1)
        : addDays(current, step * 7),
    );
  }
  return (
    <div className="calendar">
      <div className="calendar-toolbar">
        <div className="calendar-nav">
          <button
            type="button"
            className="calendar-nav-button"
            onClick={() => move(-1)}
            aria-label={`Previous ${view}`}
          >
            ‹
          </button>
          <button
            type="button"
            className="calendar-nav-button"
            onClick={() => move(1)}
            aria-label={`Next ${view}`}
          >
            ›
          </button>
          <button
            type="button"
            className="button button-quiet calendar-today"
            onClick={() => setAnchor(startOfDay(new Date()))}
          >
            Today
          </button>
        </div>
        <h3 className="calendar-heading" aria-live="polite">
          {headingFor(view, anchor)}
        </h3>
      </div>
      {view === "month" ? (
        <MonthGrid
          meetings={meetings}
          anchor={anchor}
          onSelect={setSelected}
          onShowWeek={(day) => {
            setAnchor(day);
            onViewChange("week");
          }}
        />
      ) : (
        <WeekGrid meetings={meetings} anchor={anchor} onSelect={setSelected} />
      )}
      {selected && (
        <MeetingPreview meeting={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

function MonthGrid({
  meetings,
  anchor,
  onSelect,
  onShowWeek,
}: {
  meetings: MeetingSummary[];
  anchor: Date;
  onSelect: (meeting: MeetingSummary) => void;
  onShowWeek: (day: Date) => void;
}) {
  const today = startOfDay(new Date());
  const first = startOfWeek(
    new Date(anchor.getFullYear(), anchor.getMonth(), 1),
  );
  const days = Array.from({ length: 42 }, (_, index) => addDays(first, index));
  return (
    <div className="calendar-month" role="grid" aria-readonly="true">
      <div className="calendar-weekdays" role="row">
        {days.slice(0, 7).map((day) => (
          <span role="columnheader" key={day.getDay()}>
            {day.toLocaleDateString(undefined, { weekday: "short" })}
          </span>
        ))}
      </div>
      <div className="calendar-month-days">
        {days.map((day) => {
          const segments = segmentsForDay(meetings, day);
          const hidden = segments.length - MONTH_CHIP_LIMIT;
          const outside = day.getMonth() !== anchor.getMonth();
          return (
            <div
              role="gridcell"
              key={day.getTime()}
              className={`calendar-day${outside ? " calendar-day-outside" : ""}${sameDay(day, today) ? " calendar-day-today" : ""}`}
            >
              <span className="calendar-day-number">
                <time dateTime={day.toISOString().slice(0, 10)}>
                  {day.getDate()}
                </time>
              </span>
              <ul className="calendar-day-events">
                {segments
                  .slice(0, hidden > 0 ? MONTH_CHIP_LIMIT - 1 : undefined)
                  .map(({ meeting, start }) => (
                    <li key={meeting.id}>
                      <button
                        type="button"
                        className={`calendar-chip status-${meeting.status ?? "scheduled"}`}
                        onClick={() => onSelect(meeting)}
                        aria-label={meetingLabel(meeting)}
                      >
                        {sameDay(start, day) && (
                          <span className="calendar-chip-time">
                            {start.toLocaleTimeString(undefined, timeFormat)}
                          </span>
                        )}
                        <span className="calendar-chip-title">
                          {meeting.title}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
              {hidden > 0 && (
                <button
                  type="button"
                  className="calendar-more"
                  onClick={() => onShowWeek(day)}
                >
                  +{hidden + 1} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeekGrid({
  meetings,
  anchor,
  onSelect,
}: {
  meetings: MeetingSummary[];
  anchor: Date;
  onSelect: (meeting: MeetingSummary) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const first = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, index) => addDays(first, index));
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  useEffect(() => {
    if (scroller.current) {
      scroller.current.scrollTop = FIRST_VISIBLE_HOUR * HOUR_HEIGHT;
    }
  }, []);
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  return (
    <div className="calendar-week">
      <div className="calendar-week-inner">
        <div className="calendar-week-header">
          <span aria-hidden="true" />
          {days.map((day) => (
            <span
              key={day.getTime()}
              className={sameDay(day, now) ? "calendar-week-today" : undefined}
            >
              <small>
                {day.toLocaleDateString(undefined, { weekday: "short" })}
              </small>
              <strong>{day.getDate()}</strong>
            </span>
          ))}
        </div>
        <div
          className="calendar-week-body"
          ref={scroller}
          style={{ "--hour-height": `${HOUR_HEIGHT}px` } as CSSProperties}
        >
          <div className="calendar-hours" aria-hidden="true">
            {hours.map((hour) => (
              <span key={hour}>
                {hour === 0
                  ? ""
                  : new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, {
                      hour: "numeric",
                    })}
              </span>
            ))}
          </div>
          {days.map((day) => (
            <div
              className="calendar-week-day"
              key={day.getTime()}
              aria-label={day.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
              role="group"
            >
              {placeSegments(segmentsForDay(meetings, day)).map((segment) => {
                const height = Math.max(
                  ((segment.bottom - segment.top) / 60) * HOUR_HEIGHT,
                  20,
                );
                return (
                  <button
                    type="button"
                    key={segment.meeting.id}
                    className={`calendar-event status-${segment.meeting.status ?? "scheduled"}${height < 40 ? " calendar-event-short" : ""}`}
                    style={{
                      top: (segment.top / 60) * HOUR_HEIGHT,
                      height,
                      left: `calc(${(segment.column / segment.columns) * 100}% + 2px)`,
                      width: `calc(${100 / segment.columns}% - 4px)`,
                    }}
                    onClick={() => onSelect(segment.meeting)}
                    aria-label={meetingLabel(segment.meeting)}
                  >
                    <span className="calendar-event-title">
                      {segment.meeting.title}
                    </span>
                    <span className="calendar-event-time">
                      {formatRange(segment.start, segment.end)}
                    </span>
                  </button>
                );
              })}
              {sameDay(day, now) && (
                <span
                  className="calendar-now"
                  style={{ top: (nowMinutes / 60) * HOUR_HEIGHT }}
                  aria-hidden="true"
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MeetingPreview({
  meeting,
  onClose,
}: {
  meeting: MeetingSummary;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<MeetingDetails | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetchMeeting(meeting.id, controller.signal)
      .then((data) => setDetails(data.meeting))
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [meeting.id]);
  const { start, end } = meetingRange(meeting);
  const openItems =
    details?.actionItems.filter(
      (item) => item.status === "open" || item.status === "in_progress",
    ).length ?? 0;
  return (
    <MeetingDialog
      title={meeting.title}
      pending={false}
      onClose={onClose}
      closeLabel="Close meeting preview"
    >
      <div className="calendar-preview">
        <p className="calendar-preview-when">
          <span
            className={`meeting-status status-${meeting.status ?? "scheduled"}`}
          >
            {statusLabel(meeting.status)}
          </span>
          <time dateTime={meeting.startsAt}>
            {start.toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
            {" · "}
            {meeting.endsAt
              ? formatRange(start, end)
              : start.toLocaleTimeString(undefined, timeFormat)}
          </time>
        </p>
        {error && (
          <p className="meeting-empty-copy">
            More details couldn&apos;t load. Open the meeting to see them.
          </p>
        )}
        {!details && !error && (
          <p className="meeting-empty-copy" role="status">
            Loading details…
          </p>
        )}
        {details && (
          <dl className="calendar-preview-details">
            <div>
              <dt>Owner</dt>
              <dd>{details.ownerName}</dd>
            </div>
            {details.description && (
              <div>
                <dt>Description</dt>
                <dd className="calendar-preview-text">{details.description}</dd>
              </div>
            )}
            {details.agenda && (
              <div>
                <dt>Agenda</dt>
                <dd className="calendar-preview-text">{details.agenda}</dd>
              </div>
            )}
            <div>
              <dt>Participants ({details.participants.length})</dt>
              <dd>
                {details.participants.length === 0
                  ? "None yet"
                  : details.participants
                      .map((person) => person.displayName)
                      .join(", ")}
              </dd>
            </div>
            <div className="calendar-preview-stats">
              <span>
                <strong>{details.decisions.length}</strong> decisions
              </span>
              <span>
                <strong>{openItems}</strong> open action items
              </span>
              {details.recordings && (
                <span>
                  <strong>{details.recordings.length}</strong> recordings
                </span>
              )}
            </div>
          </dl>
        )}
        <div className="meeting-form-actions">
          <button
            type="button"
            className="button button-quiet"
            onClick={onClose}
          >
            Close
          </button>
          <Link
            className="button button-primary"
            href={`/meetings/details/?id=${encodeURIComponent(meeting.id)}`}
          >
            Open meeting
          </Link>
        </div>
      </div>
    </MeetingDialog>
  );
}
