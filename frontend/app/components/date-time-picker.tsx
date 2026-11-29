"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { FieldError } from "./form-problem";
import { Icon } from "./icons";
import { CloseButton } from "./close-button";

const pad = (value: number) => String(value).padStart(2, "0");
const dayKey = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const atNoon = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
function shiftMonth(date: Date, amount: number) {
  const first = new Date(date.getFullYear(), date.getMonth() + amount, 1, 12);
  return new Date(
    first.getFullYear(),
    first.getMonth(),
    Math.min(
      date.getDate(),
      new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(),
    ),
    12,
  );
}

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
  error?: string;
  describedBy?: string;
  hint?: string;
};

export function DateTimePicker({
  id,
  label,
  value,
  onChange,
  optional = false,
  error: fieldError,
  describedBy,
  hint,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const focusRequested = useRef(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(() => atNoon(new Date()));
  const [cursor, setCursor] = useState(() => atNoon(new Date()));
  const [month, setMonth] = useState(() => atNoon(new Date()));
  const [hour, setHour] = useState("9");
  const [minute, setMinute] = useState("00");
  const [period, setPeriod] = useState<"AM" | "PM">("AM");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open && !dialog.current?.open) {
      dialog.current?.showModal();
      dialog.current
        ?.querySelector<HTMLButtonElement>(`[data-day="${dayKey(cursor)}"]`)
        ?.focus();
    } else if (!open && dialog.current?.open) {
      dialog.current.close();
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open, cursor]);

  useEffect(() => {
    if (focusRequested.current) {
      focusRequested.current = false;
      dialog.current
        ?.querySelector<HTMLButtonElement>(`[data-day="${dayKey(cursor)}"]`)
        ?.focus();
    }
  }, [cursor]);

  function begin() {
    const date = value ? new Date(value) : new Date();
    const day = atNoon(date);
    setSelected(day);
    setCursor(day);
    setMonth(day);
    setHour(String(value ? date.getHours() % 12 || 12 : 9));
    setMinute(value ? pad(date.getMinutes()) : "00");
    setPeriod(value && date.getHours() >= 12 ? "PM" : "AM");
    setError("");
    setOpen(true);
  }

  function moveCursor(date: Date, focus: boolean) {
    focusRequested.current = focus;
    setCursor(date);
    setMonth(date);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    const next = new Date(date);
    const movement: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -date.getDay(),
      End: 6 - date.getDay(),
    };
    if (event.key in movement)
      next.setDate(date.getDate() + movement[event.key]);
    else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      moveCursor(shiftMonth(date, event.key === "PageUp" ? -1 : 1), true);
      return;
    } else return;
    event.preventDefault();
    moveCursor(next, true);
  }

  function apply() {
    const h = Number(hour);
    const m = Number(minute);
    if (!hour || !minute || h < 1 || h > 12 || m < 0 || m > 59) {
      setError("Use an hour from 1 to 12 and minutes from 00 to 59.");
      return;
    }
    const time = `${dayKey(selected)}T${pad((h % 12) + (period === "PM" ? 12 : 0))}:${pad(m)}`;
    const parsed = new Date(time);
    if (
      dayKey(parsed) !== dayKey(selected) ||
      parsed.getHours() !== (h % 12) + (period === "PM" ? 12 : 0) ||
      parsed.getMinutes() !== m
    ) {
      setError(
        "That time isn't available in your timezone. Please choose another time.",
      );
      return;
    }
    onChange(time);
    setOpen(false);
  }

  function timeKeys(
    event: KeyboardEvent<HTMLInputElement>,
    kind: "hour" | "minute",
  ) {
    if (event.key === "Enter") {
      event.preventDefault();
      apply();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const direction = event.key === "ArrowUp" ? 1 : -1;
    if (kind === "hour")
      setHour(String((((Number(hour) || 12) - 1 + direction + 12) % 12) + 1));
    else setMinute(pad(((Number(minute) || 0) + direction + 60) % 60));
  }

  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  first.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(first);
    day.setDate(first.getDate() + index);
    return day;
  });
  const today = dayKey(new Date());
  const display = value
    ? new Date(value).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Choose date and time";

  return (
    <div className="auth-field">
      <label id={`${id}-label`} htmlFor={id}>
        {label}
        {optional && <span className="meeting-optional"> (optional)</span>}
      </label>
      <button
        ref={trigger}
        id={id}
        type="button"
        className={`date-picker-trigger${value ? " has-value" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        aria-labelledby={`${id}-label ${id}-value`}
        data-invalid={fieldError ? true : undefined}
        aria-describedby={
          [describedBy, fieldError && `${id}-error`, hint && `${id}-hint`]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onClick={begin}
      >
        <span id={`${id}-value`}>{display}</span>
        <Icon name="calendar" size={18} />
      </button>
      <FieldError id={`${id}-error`} message={fieldError} />
      {hint && (
        <p id={`${id}-hint`} className="auth-hint field-suggestion">
          {hint}
        </p>
      )}
      <dialog
        ref={dialog}
        id={`${id}-dialog`}
        className="date-picker-dialog"
        aria-labelledby={`${id}-heading`}
        aria-describedby={`${id}-help`}
        onCancel={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      >
        <div className="date-picker-heading">
          <h2 id={`${id}-heading`}>
            {label === "Due"
              ? "Due date & time"
              : label === "Starts"
                ? "Start date & time"
                : "End date & time"}
          </h2>
          <CloseButton
            label="Close date picker"
            onClick={() => setOpen(false)}
          />
        </div>
        <p id={`${id}-help`} className="auth-hint">
          Choose a day, then set your local time.
        </p>
        <div className="date-picker-month">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => moveCursor(shiftMonth(cursor, -1), false)}
          >
            <span className="date-picker-back">
              <Icon name="arrow" size={17} />
            </span>
          </button>
          <p aria-live="polite">
            {month.toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
            })}
          </p>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => moveCursor(shiftMonth(cursor, 1), false)}
          >
            <Icon name="arrow" size={17} />
          </button>
        </div>
        <div
          role="grid"
          aria-label={month.toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })}
          className="date-picker-grid"
        >
          <div role="row" className="date-picker-week">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <span role="columnheader" key={day} aria-label={day}>
                {day.slice(0, 2)}
              </span>
            ))}
          </div>
          {Array.from({ length: 6 }, (_, week) => (
            <div role="row" className="date-picker-week" key={week}>
              {days.slice(week * 7, week * 7 + 7).map((day) => (
                <div
                  role="gridcell"
                  aria-selected={dayKey(day) === dayKey(selected)}
                  key={dayKey(day)}
                >
                  <button
                    type="button"
                    data-day={dayKey(day)}
                    tabIndex={dayKey(day) === dayKey(cursor) ? 0 : -1}
                    aria-label={day.toLocaleDateString(undefined, {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                    aria-current={dayKey(day) === today ? "date" : undefined}
                    className={
                      day.getMonth() !== month.getMonth()
                        ? "date-picker-outside"
                        : ""
                    }
                    onKeyDown={(event) => navigate(event, day)}
                    onClick={() => {
                      setSelected(day);
                      moveCursor(day, true);
                    }}
                  >
                    {day.getDate()}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="date-picker-today"
          onClick={() => {
            const day = atNoon(new Date());
            setSelected(day);
            moveCursor(day, true);
          }}
        >
          Today
        </button>
        <div className="date-picker-time">
          <div className="date-picker-clock">
            <label>
              <span>Hour</span>
              <input
                type="text"
                inputMode="numeric"
                role="spinbutton"
                aria-valuemin={1}
                aria-valuemax={12}
                aria-valuenow={
                  Number(hour) >= 1 && Number(hour) <= 12
                    ? Number(hour)
                    : undefined
                }
                value={hour}
                maxLength={2}
                onChange={(event) => {
                  if (/^\d{0,2}$/.test(event.target.value))
                    setHour(event.target.value);
                }}
                onKeyDown={(event) => timeKeys(event, "hour")}
              />
            </label>
            <span className="date-picker-colon" aria-hidden="true">
              :
            </span>
            <label>
              <span>Minute</span>
              <input
                type="text"
                inputMode="numeric"
                role="spinbutton"
                aria-valuemin={0}
                aria-valuemax={59}
                aria-valuenow={
                  minute && Number(minute) <= 59 ? Number(minute) : undefined
                }
                value={minute}
                maxLength={2}
                onChange={(event) => {
                  if (/^\d{0,2}$/.test(event.target.value))
                    setMinute(event.target.value);
                }}
                onKeyDown={(event) => timeKeys(event, "minute")}
              />
            </label>
          </div>
          <div
            className="date-picker-period"
            role="group"
            aria-label="AM or PM"
          >
            {(["AM", "PM"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={period === item}
                onClick={() => setPeriod(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p className="auth-alert date-picker-error" role="alert">
            {error}
          </p>
        )}
        <div className="date-picker-actions">
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              if (optional) onChange("");
              setOpen(false);
            }}
          >
            {optional ? "Clear" : "Cancel"}
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={apply}
          >
            Apply
          </button>
        </div>
      </dialog>
    </div>
  );
}
