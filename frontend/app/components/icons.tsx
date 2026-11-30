import type { ReactNode } from "react";

type IconName =
  | "arrow"
  | "calendar"
  | "check"
  | "chevron-left"
  | "chevron-right"
  | "moon"
  | "more"
  | "summary"
  | "pencil"
  | "person"
  | "note"
  | "sun"
  | "check-circle"
  | "close"
  | "upload"
  | "share"
  | "search"
  | "trash"
  | "refresh"
  | "mic"
  | "mic-off"
  | "video-camera"
  | "video-camera-off";
const mic = (
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6" />
  </>
);
const camera = (
  <>
    <rect x="3" y="6" width="12" height="12" rx="2" />
    <path d="m15 10 6-4v12l-6-4" />
  </>
);
const slash = <path d="m3 3 18 18" />;

const paths: Record<IconName, ReactNode> = {
  mic,
  "mic-off": (
    <>
      {mic}
      {slash}
    </>
  ),
  "video-camera": camera,
  "video-camera-off": (
    <>
      {camera}
      {slash}
    </>
  ),
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </g>
  ),
  trash: <path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3M6 7l1 13h10l1-13" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  share: (
    <>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.7 10.5 6.6-4m-6.6 7 6.6 4" />
    </>
  ),
  upload: (
    <path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
  ),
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
  "chevron-left": <path d="m15 5-7 7 7 7" />,
  "chevron-right": <path d="m9 5 7 7-7 7" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M20.9 13.4A9 9 0 0 1 10.6 3.1 9 9 0 1 0 20.9 13.4Z" />,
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
