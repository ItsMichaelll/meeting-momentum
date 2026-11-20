import type { ReactNode } from "react";

type IconName =
  | "arrow"
  | "calendar"
  | "check"
  | "summary"
  | "pencil"
  | "person"
  | "note"
  | "check-circle"
  | "close"
  | "refresh";
const paths: Record<IconName, ReactNode> = {
  pencil: (
    <>
      <path d="m4 20 4.5-1 12-12a2.5 2.5 0 0 0-3.5-3.5l-12 12L4 20Z" />
      <path d="m15 5.5 3.5 3.5" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
    </>
  ),
  summary: (
    <>
      <path d="M11.5 21H4.8A1.8 1.8 0 0 1 3 19.2V4a2 2 0 0 1 2-2h8l5 5v5M13 2v5h5M6.5 9h4.8m-4.8 3h7.2m-7.2 3h5.4" />
      <g fill="currentColor" stroke="none">
        <path d="M17.2 12.7c.6 3.1 1.7 4.3 4.5 5-2.8.7-3.9 1.9-4.5 5-.7-3.1-1.8-4.3-4.6-5 2.8-.7 3.9-1.9 4.6-5Z" />
        <path d="m21.5 10.6.6 1.7 1.7.7-1.7.6-.6 1.8-.7-1.8-1.7-.6 1.7-.7Z" />
      </g>
    </>
  ),
  refresh: (
    <>
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M6.1 6.1A8 8 0 0 1 20 12M4 12a8 8 0 0 0 13.9 5.9" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M7 3v4m10-4v4M3 11h18m-13 5h2m4 0h2" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  note: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
      <path d="M14 3v6h6M8 13h8m-8 4h5" />
    </>
  ),
  "check-circle": (
    <>
      <path d="M21 11a9 9 0 1 1-5-7" />
      <path d="m8 11 4 4L22 5" />
    </>
  ),
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
