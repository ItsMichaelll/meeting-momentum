"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  fetchMeeting,
  type MeetingDetails,
  type MeetingSummary,
} from "../lib/api";
import { Icon } from "./icons";
import { MeetingDialog } from "./meeting-dialog";

export type CalendarView = "month" | "week";

const MINUTES_PER_DAY = 24 * 60;
const HOUR_HEIGHT = 32;
const MIN_EVENT_HEIGHT = 24;
const DEFAULT_DURATION_MINUTES = 30;
const MORNING = 8;
const HOURS_PER_DAY = 24;
const MONTH_CHIP_LIMIT = 3;
const timeFormat = { hour: "numeric", minute: "2-digit" } as const;
const narrowWeek = "(max-width: 760px)";

function watchWeekWidth(onChange: () => void) {
  const media = matchMedia(narrowWeek);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isNarrowWeek() {
  return matchMedia(narrowWeek).matches;
}

function initialWeekWidth() {
  return false;
}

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
    // Reserve the clickable area as well as the duration, including short
    // back-to-back meetings near midnight.
    const minimumMinutes = (MIN_EVENT_HEIGHT / HOUR_HEIGHT) * 60;
    const top = Math.min(segment.top, MINUTES_PER_DAY - minimumMinutes);
    const bottom = Math.max(segment.bottom, top + minimumMinutes);
    if (top >= groupEnd) closeGroup();
    let column = columnEnds.findIndex((end) => end <= top);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = bottom;
    groupEnd = Math.max(groupEnd, bottom);
    const item = { ...segment, top, bottom, column, columns: 1 };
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
  const time = meeting.endsAt
    ? formatRange(start, end)
    : start.toLocaleTimeString(undefined, timeFormat);
  return `${meeting.title}, ${day}, ${time}, ${statusLabel(meeting.status)}`;
}

function segmentTime(segment: Segment, day: Date) {
  if (segment.start < day) {
    return segment.end >= addDays(day, 1)
      ? "Continues all day"
      : `Continues until ${segment.end.toLocaleTimeString(undefined, timeFormat)}`;
  }
  return segment.meeting.endsAt
    ? formatRange(segment.start, segment.end)
    : segment.start.toLocaleTimeString(undefined, timeFormat);
}

function eventId(day: Date, meeting: MeetingSummary) {
  return `calendar-event-${day.getTime()}-${meeting.id}`;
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
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  function openPreview(meeting: MeetingSummary, trigger: HTMLButtonElement) {
    previewTrigger.current = trigger;
    setSelected(meeting);
  }
  useEffect(() => {
    if (!selected && previewTrigger.current) {
      previewTrigger.current.focus({ preventScroll: true });
      previewTrigger.current = null;
    }
  }, [selected]);
  const revealEvent = useRef<string | null>(null);
  useEffect(() => {
    if (view === "week" && revealEvent.current) {
      document.getElementById(revealEvent.current)?.focus();
      revealEvent.current = null;
    }
  }, [anchor, view]);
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
            <Icon name="chevron-left" size={18} />
          </button>
          <button
            type="button"
            className="calendar-nav-button"
            onClick={() => move(1)}
            aria-label={`Next ${view}`}
          >
            <Icon name="chevron-right" size={18} />
          </button>
        </div>
        <h3 className="calendar-heading" aria-live="polite">
          {headingFor(view, anchor)}
        </h3>
        <button
          type="button"
          className="button button-quiet calendar-today"
          onClick={() => setAnchor(startOfDay(new Date()))}
        >
          Today
        </button>
      </div>
      {view === "month" ? (
        <MonthGrid
          meetings={meetings}
          anchor={anchor}
          onSelect={openPreview}
          onShowWeek={(day, meeting) => {
            revealEvent.current = eventId(day, meeting);
            setAnchor(day);
            onViewChange("week");
          }}
        />
      ) : (
        <WeekGrid meetings={meetings} anchor={anchor} onSelect={openPreview} />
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
  onSelect: (meeting: MeetingSummary, trigger: HTMLButtonElement) => void;
  onShowWeek: (day: Date, firstHidden: MeetingSummary) => void;
}) {
  const today = startOfDay(new Date());
  const first = startOfWeek(
    new Date(anchor.getFullYear(), anchor.getMonth(), 1),
  );
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const weekCount = Math.ceil(
    (new Date(anchor.getFullYear(), anchor.getMonth(), 1).getDay() +
      last.getDate()) /
      7,
  );
  const weeks = Array.from({ length: weekCount }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) =>
      addDays(first, week * 7 + weekday),
    ),
  );
  return (
    <div className="calendar-month-viewport">
      <table
        className="calendar-month"
        aria-label={headingFor("month", anchor)}
      >
        <thead>
          <tr className="calendar-weekdays">
            {weeks[0].map((day) => (
              <th scope="col" key={day.getDay()}>
                {day.toLocaleDateString(undefined, { weekday: "short" })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((days) => (
            <tr key={days[0].getTime()}>
              {days.map((day) => {
                const segments = segmentsForDay(meetings, day);
                const visible =
                  segments.length > MONTH_CHIP_LIMIT
                    ? segments.slice(0, MONTH_CHIP_LIMIT - 1)
                    : segments;
                const firstHidden = segments[visible.length];
                const more = segments.length - visible.length;
                const dateLabel = day.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                });
                const outside = day.getMonth() !== anchor.getMonth();
                return (
                  <td
                    key={day.getTime()}
                    className={`calendar-day${outside ? " calendar-day-outside" : ""}${sameDay(day, today) ? " calendar-day-today" : ""}`}
                  >
                    <span className="calendar-day-number">
                      <time
                        dateTime={`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`}
                        aria-label={dateLabel}
                        aria-current={sameDay(day, today) ? "date" : undefined}
                      >
                        {day.getDate()}
                      </time>
                    </span>
                    <ul className="calendar-day-events">
                      {visible.map(({ meeting, start }) => (
                        <li key={meeting.id}>
                          <button
                            type="button"
                            className={`calendar-chip status-${meeting.status ?? "scheduled"}`}
                            onClick={(event) =>
                              onSelect(meeting, event.currentTarget)
                            }
                            aria-label={meetingLabel(meeting)}
                            title={meetingLabel(meeting)}
                          >
                            {sameDay(start, day) && (
                              <span className="calendar-chip-time">
                                {start.toLocaleTimeString(
                                  undefined,
                                  timeFormat,
                                )}
                              </span>
                            )}
                            <span className="calendar-chip-title">
                              {meeting.title}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {firstHidden && (
                      <button
                        type="button"
                        className="calendar-more"
                        aria-label={`+${more} more meetings on ${dateLabel}`}
                        onClick={() => onShowWeek(day, firstHidden.meeting)}
                      >
                        +{more} more
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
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
  onSelect: (meeting: MeetingSummary, trigger: HTMLButtonElement) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const narrow = useSyncExternalStore(
    watchWeekWidth,
    isNarrowWeek,
    initialWeekWidth,
  );
  const [layout, setLayout] = useState<"grid" | "agenda">("grid");
  const agenda = narrow && layout === "agenda";
  const first = startOfWeek(anchor);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(first, index);
    return { day, segments: placeSegments(segmentsForDay(meetings, day)) };
  });
  const dayWidths = days.map(({ segments }) => {
    const lanes = Math.max(1, ...segments.map(({ columns }) => columns));
    return `max(var(--calendar-min-day, 0px), ${lanes === 1 ? 0 : lanes * 48 + 1}px)`;
  });
  const empty = days.every(({ segments }) => segments.length === 0);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  useLayoutEffect(() => {
    if (!agenda && scroller.current) {
      scroller.current.scrollTop = MORNING * HOUR_HEIGHT;
    }
  }, [anchor, agenda]);
  return (
    <div className={`calendar-week${agenda ? " calendar-week-agenda" : ""}`}>
      <div
        className="view-toggle calendar-week-layout"
        role="group"
        aria-label="Week layout"
      >
        <button
          type="button"
          aria-pressed={!agenda}
          onClick={() => setLayout("grid")}
        >
          Time grid
        </button>
        <button
          type="button"
          aria-pressed={agenda}
          onClick={() => setLayout("agenda")}
        >
          Agenda
        </button>
      </div>
      {empty && <p className="calendar-empty">No meetings this week.</p>}
      <div
        className="calendar-week-inner"
        ref={scroller}
        style={
          {
            "--calendar-week-columns": dayWidths
              .map((width) => `minmax(${width}, 1fr)`)
              .join(" "),
            "--calendar-week-min-width": `calc(var(--calendar-time-column) + ${dayWidths.join(" + ")})`,
          } as CSSProperties
        }
        tabIndex={agenda ? undefined : 0}
        role={agenda ? undefined : "region"}
        aria-label={agenda ? undefined : "Week time grid"}
        onKeyDown={(event) => {
          if (
            agenda ||
            event.target !== event.currentTarget ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            (event.key !== "Home" && event.key !== "End")
          )
            return;
          event.preventDefault();
          event.currentTarget.scrollTo({
            top: event.key === "Home" ? 0 : event.currentTarget.scrollHeight,
            behavior: "instant",
          });
        }}
        onFocus={(event) => {
          if (
            !agenda &&
            event.target.matches(".calendar-event:focus-visible")
          ) {
            event.target.scrollIntoView({
              block: "nearest",
              inline: "nearest",
            });
          }
        }}
      >
        <div className="calendar-week-header">
          <span aria-hidden="true" />
          {days.map(({ day }) => (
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
          style={
            {
              "--hour-height": `${HOUR_HEIGHT}px`,
              "--week-hours": HOURS_PER_DAY,
            } as CSSProperties
          }
        >
          <div className="calendar-hours" aria-hidden="true">
            {Array.from({ length: HOURS_PER_DAY }, (_, hour) => (
              <span key={hour}>
                {new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, {
                  hour: "numeric",
                })}
              </span>
            ))}
          </div>
          {days.map(({ day, segments }) => (
            <div
              className={`calendar-week-day${segments.length ? "" : " calendar-day-empty"}`}
              key={day.getTime()}
              aria-label={day.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
              role="group"
            >
              <h4 className="calendar-agenda-day">
                {day.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "short",
                  day: "numeric",
                })}
              </h4>
              {segments.map((segment) => {
                const height =
                  ((segment.bottom - segment.top) / 60) * HOUR_HEIGHT;
                return (
                  <button
                    type="button"
                    key={segment.meeting.id}
                    id={eventId(day, segment.meeting)}
                    className={`calendar-event status-${segment.meeting.status ?? "scheduled"}${height < 40 ? " calendar-event-short" : ""}`}
                    style={
                      {
                        "--event-top": `${(segment.top / 60) * HOUR_HEIGHT}px`,
                        "--event-height": `${height}px`,
                        "--event-left": `calc(${(segment.column / segment.columns) * 100}% + 2px)`,
                        "--event-width": `calc(${100 / segment.columns}% - 4px)`,
                      } as CSSProperties
                    }
                    onClick={(event) =>
                      onSelect(segment.meeting, event.currentTarget)
                    }
                    aria-label={meetingLabel(segment.meeting)}
                    title={meetingLabel(segment.meeting)}
                  >
                    <span className="calendar-event-title">
                      {segment.meeting.title}
                    </span>
                    <span className="calendar-event-time">
                      {segmentTime(segment, day)}
                      <span className="calendar-agenda-status">
                        {" "}
                        · {statusLabel(segment.meeting.status)}
                      </span>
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
                <strong>{details.decisions.length}</strong>{" "}
                {details.decisions.length === 1 ? "decision" : "decisions"}
              </span>
              <span>
                <strong>{openItems}</strong>{" "}
                {openItems === 1 ? "open action item" : "open action items"}
              </span>
              {details.recordings && (
                <span>
                  <strong>{details.recordings.length}</strong>{" "}
                  {details.recordings.length === 1 ? "recording" : "recordings"}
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
