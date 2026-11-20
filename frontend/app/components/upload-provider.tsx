"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { uploadRecording, type MeetingDetails } from "../lib/api";
import { CloseButton } from "./close-button";

export type RecordingUpload = {
  id: number;
  meetingId: string;
  meetingTitle: string;
  fileName: string;
  progress: number;
  state: "uploading" | "done" | "error";
  error?: string;
  // Set when the upload finishes, so pages only apply results they haven't loaded.
  finishedAt?: number;
  meeting?: MeetingDetails;
};

type UploadContext = {
  uploads: RecordingUpload[];
  start: (meeting: { id: string; title: string }, file: File) => void;
  dismiss: (id: number) => void;
  watch: (meetingId: string) => () => void;
};

const Uploads = createContext<UploadContext | null>(null);

function useUploadContext() {
  const context = useContext(Uploads);
  if (!context) throw new Error("UploadProvider is missing.");
  return context;
}

// Uploads live in the root layout, so in-app navigation no longer cancels them.
export function UploadProvider({ children }: { children: ReactNode }) {
  const [uploads, setUploads] = useState<RecordingUpload[]>([]);
  const [watched, setWatched] = useState<Record<string, number>>({});
  const nextId = useRef(1);
  const uploading = uploads.some((upload) => upload.state === "uploading");

  // A full reload or closing the tab is the one thing that still cancels them.
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  const update = useCallback(
    (id: number, changes: Partial<RecordingUpload>) =>
      setUploads((previous) =>
        previous.map((upload) =>
          upload.id === id ? { ...upload, ...changes } : upload,
        ),
      ),
    [],
  );

  const start = useCallback(
    (meeting: { id: string; title: string }, file: File) => {
      const id = nextId.current++;
      setUploads((previous) => [
        // A new upload replaces finished notices for the same meeting.
        ...previous.filter(
          (upload) =>
            upload.meetingId !== meeting.id || upload.state === "uploading",
        ),
        {
          id,
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          fileName: file.name,
          progress: 0,
          state: "uploading",
        },
      ]);
      uploadRecording(meeting.id, file, (progress) =>
        update(id, { progress }),
      ).then(
        (data) =>
          update(id, {
            state: "done",
            progress: 100,
            meeting: data.meeting,
            finishedAt: Date.now(),
          }),
        (error: unknown) =>
          update(id, {
            state: "error",
            finishedAt: Date.now(),
            error:
              error instanceof Error
                ? error.message
                : "We couldn't upload that recording. Please try again.",
          }),
      );
    },
    [update],
  );

  const dismiss = useCallback(
    (id: number) =>
      setUploads((previous) => previous.filter((upload) => upload.id !== id)),
    [],
  );

  // Pages showing a meeting's recordings hide its toast to avoid duplicates.
  const watch = useCallback((meetingId: string) => {
    setWatched((previous) => ({
      ...previous,
      [meetingId]: (previous[meetingId] ?? 0) + 1,
    }));
    return () =>
      setWatched((previous) => {
        const next = { ...previous };
        if (next[meetingId] > 1) next[meetingId] -= 1;
        else delete next[meetingId];
        return next;
      });
  }, []);

  const value = useMemo(
    () => ({ uploads, start, dismiss, watch }),
    [uploads, start, dismiss, watch],
  );
  const toasts = uploads.filter((upload) => !watched[upload.meetingId]);

  return (
    <Uploads.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <aside className="upload-toasts" aria-label="Recording uploads">
          {toasts.map((upload) => (
            <UploadToast
              key={upload.id}
              upload={upload}
              onDismiss={() => dismiss(upload.id)}
            />
          ))}
        </aside>
      )}
    </Uploads.Provider>
  );
}

function UploadToast({
  upload,
  onDismiss,
}: {
  upload: RecordingUpload;
  onDismiss: () => void;
}) {
  const href = `/meetings/details/?id=${encodeURIComponent(upload.meetingId)}`;
  return (
    <div
      className={`upload-toast upload-toast-${upload.state}`}
      role={upload.state === "error" ? "alert" : "status"}
    >
      <div className="upload-toast-heading">
        <strong>
          {upload.state === "uploading"
            ? `Uploading recording… ${upload.progress}%`
            : upload.state === "done"
              ? "Recording uploaded"
              : "Recording didn't upload"}
        </strong>
        {upload.state !== "uploading" && (
          <CloseButton label="Dismiss upload notice" onClick={onDismiss} />
        )}
      </div>
      <p>
        {upload.fileName} · {upload.meetingTitle}
      </p>
      {upload.state === "uploading" && (
        <progress
          max={100}
          value={upload.progress}
          aria-label={`Upload progress for ${upload.fileName}`}
        />
      )}
      {upload.state === "error" && (
        <p className="upload-toast-error">
          {upload.error} You can upload it again from the meeting page.
        </p>
      )}
      {upload.state !== "uploading" && (
        <Link href={href} onClick={onDismiss}>
          View meeting
        </Link>
      )}
    </div>
  );
}

/** Whether any upload (or one for the given meeting) is still running. */
export function useUploadsInProgress(meetingId?: string) {
  return useUploadContext().uploads.some(
    (upload) =>
      upload.state === "uploading" &&
      (meetingId === undefined || upload.meetingId === meetingId),
  );
}

export function useStartUpload() {
  return useUploadContext().start;
}

/**
 * Uploads for one meeting while its page is open. `onFinished` receives each
 * upload that completes after the page mounted (the page's own fetch already
 * includes anything that finished earlier).
 */
export function useMeetingUploads(
  meetingId: string,
  onFinished: (upload: RecordingUpload) => void,
) {
  const { uploads, start, dismiss, watch } = useUploadContext();
  const mountedAt = useRef(0);
  const handled = useRef(new Set<number>());
  const finished = useRef(onFinished);
  const mine = uploads.filter((upload) => upload.meetingId === meetingId);
  const latest = useRef(mine);
  useEffect(() => {
    finished.current = onFinished;
    latest.current = mine;
  });
  useEffect(() => {
    mountedAt.current = Date.now();
    const unwatch = watch(meetingId);
    return () => {
      unwatch();
      // Results shown on this page shouldn't reappear as toasts elsewhere.
      for (const upload of latest.current) {
        if (upload.state !== "uploading") dismiss(upload.id);
      }
    };
  }, [meetingId, watch, dismiss]);
  useEffect(() => {
    for (const upload of mine) {
      if (
        upload.finishedAt &&
        upload.finishedAt >= mountedAt.current &&
        !handled.current.has(upload.id)
      ) {
        handled.current.add(upload.id);
        finished.current(upload);
      }
    }
  }, [mine]);
  return { uploads: mine, start, dismiss };
}
