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
import { signOutStatusEvent } from "../lib/auth";
import { CloseButton } from "./close-button";
import { WorkStatus } from "./work-status";

export const recordingUploadGuidance =
  "You can move around the app. Keep this tab open and avoid reloading until the upload finishes.";

export type RecordingUpload = {
  id: number;
  meetingId: string;
  meetingTitle: string;
  fileName: string;
  progress: number;
  state: "uploading" | "done" | "error";
  error?: string;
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
  const [session, setSession] = useState(() => new AbortController());
  const currentSession = useRef(session);
  const [watched, setWatched] = useState<Record<string, number>>({});
  const nextId = useRef(1);
  const uploading = uploads.some((upload) => upload.state === "uploading");

  useEffect(() => {
    function onSignOutStatus(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      if (event.detail === "pending") {
        currentSession.current.abort();
        setUploads([]);
      } else if (event.detail === "finished") {
        const nextSession = new AbortController();
        currentSession.current = nextSession;
        setSession(nextSession);
      }
    }
    window.addEventListener(signOutStatusEvent, onSignOutStatus);
    return () =>
      window.removeEventListener(signOutStatusEvent, onSignOutStatus);
  }, []);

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
      // A meeting creation from the previous session may resolve after sign-out.
      const { signal } = session;
      if (signal.aborted) return;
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
      uploadRecording(
        meeting.id,
        file,
        (progress) => {
          if (!signal.aborted) update(id, { progress });
        },
        signal,
      ).then(
        (data) => {
          if (signal.aborted) return;
          update(id, {
            state: "done",
            progress: 100,
            meeting: data.meeting,
          });
        },
        (error: unknown) => {
          if (signal.aborted) return;
          update(id, {
            state: "error",
            error:
              error instanceof Error
                ? error.message
                : "We couldn't upload that recording. Please try again.",
          });
        },
      );
    },
    [session, update],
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
  const hintId = `upload-guidance-${upload.id}`;
  if (upload.state === "uploading") {
    return (
      <div className="upload-toast upload-toast-uploading">
        <WorkStatus
          kind="upload"
          label="Uploading recording"
          detail={`${upload.fileName} · ${upload.meetingTitle}`}
          progress={upload.progress}
          progressLabel={`Upload progress for ${upload.fileName}`}
          progressDescribedBy={hintId}
        />
        <p id={hintId}>{recordingUploadGuidance}</p>
      </div>
    );
  }
  return (
    <div
      className={`upload-toast upload-toast-${upload.state}`}
      role={upload.state === "error" ? "alert" : "status"}
    >
      <div className="upload-toast-heading">
        <strong>
          {upload.state === "done"
            ? "Recording uploaded"
            : "Recording didn't upload"}
        </strong>
        <CloseButton label="Dismiss upload notice" onClick={onDismiss} />
      </div>
      <p>
        {upload.fileName} · {upload.meetingTitle}
      </p>
      {upload.state === "error" && (
        <p className="upload-toast-error">
          {upload.error} You can upload it again from the meeting page.
        </p>
      )}
      <Link href={href} onClick={onDismiss}>
        View meeting
      </Link>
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
 * Deliver successful uploads for this meeting, including uploads that finished
 * between the page's initial fetch and its recordings section mounting.
 */
export function useMeetingUploads(
  meetingId: string,
  onFinished: (upload: RecordingUpload) => void,
) {
  const { uploads, start, dismiss, watch } = useUploadContext();
  const handled = useRef(new Set<number>());
  const finished = useRef(onFinished);
  const mine = uploads.filter((upload) => upload.meetingId === meetingId);
  const latest = useRef(mine);
  useEffect(() => {
    finished.current = onFinished;
    latest.current = mine;
  });
  useEffect(() => {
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
      if (upload.state === "done" && !handled.current.has(upload.id)) {
        handled.current.add(upload.id);
        finished.current(upload);
      }
    }
  }, [mine]);
  return { uploads: mine, start, dismiss };
}
