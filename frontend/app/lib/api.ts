"use client";

import { fetchAuthSession } from "aws-amplify/auth";
import { configureAuth } from "./auth";
import { errorMessage } from "./errors";

export type Profile = {
  id: string;
  displayName: string;
  email: string;
  userType: "meeting_owner" | "team_member";
  notificationEmail: string | null;
  notificationsEnabled: boolean;
  // Whether SNS will deliver to the notification email. "pending" until the
  // user confirms the subscription email AWS sends them. Absent when the
  // deployed API predates reminders.
  notificationStatus?: NotificationStatus;
  // How long before an item is due its reminder is sent.
  reminderLeadMinutes?: number;
};
export type NotificationStatus =
  "off" | "pending" | "confirmed" | "unsubscribed" | "unknown";

async function fetchService(url: string | URL, options: RequestInit) {
  try {
    return await fetch(url, options);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(errorMessage(error, "Please try again in a moment."));
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request(path: string, options: RequestInit = {}) {
  await configureAuth();
  const session = await fetchAuthSession();
  options.signal?.throwIfAborted();
  const token = session.tokens?.idToken?.toString();
  if (!token)
    throw new ApiError(401, "Your session has expired. Please sign in again.");

  let apiUrl = process.env.NEXT_PUBLIC_MEETINGS_API_URL;
  if (!apiUrl) {
    const response = await fetchService("/auth-config.json", {
      cache: "no-store",
      signal: options.signal,
    });
    if (!response.ok)
      throw new Error("The application service is not configured yet.");
    const config = await response.json();
    apiUrl = config.apiUrl;
  }
  if (!apiUrl)
    throw new Error("The application service is not configured yet.");
  // apiUrl is the existing Terraform /meetings output. Sibling routes share
  // its API Gateway stage, so existing environments need no new frontend value.
  const url = new URL(apiUrl);
  const [pathname, query] = path.split("?");
  url.pathname = url.pathname.replace(/\/meetings\/?$/, "") + pathname;
  url.search = query ? `?${query}` : "";
  const response = await fetchService(url, {
    ...options,
    cache: "no-store",
    headers: {
      "X-Auth-Token": token,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (response.status === 401)
    throw new ApiError(401, "Your session has expired. Please sign in again.");
  if (!response.ok) {
    const fallback =
      response.status === 403
        ? "You don't have permission to make that change."
        : "We couldn't complete that request. Please try again.";
    const data = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      typeof data?.message === "string" ? data.message : fallback,
    );
  }
  return response.json();
}

export async function fetchProfile(signal?: AbortSignal): Promise<Profile> {
  const data = await request("/profile", { signal });
  return data.profile;
}

export async function updateProfile(
  preferences: Pick<Profile, "notificationEmail" | "notificationsEnabled">,
): Promise<Profile> {
  const data = await request("/profile", {
    method: "PATCH",
    body: JSON.stringify(preferences),
  });
  return data.profile;
}

export function fetchMeetings(
  signal?: AbortSignal,
): Promise<{ meetings: MeetingSummary[] }> {
  return request("/meetings", { signal });
}

export function createMeeting(
  meeting: MeetingInput,
): Promise<{ meeting: MeetingDetails }> {
  return request("/meetings", {
    method: "POST",
    body: JSON.stringify(meeting),
  });
}

export type User = { id: string; displayName: string };
export type MeetingStatus = "scheduled" | "completed" | "cancelled";
export type MeetingSummary = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  ownerId: string;
  canManage: boolean;
  status: MeetingStatus;
  // True while a deletion is unfinished; the meeting is then read-only.
  // Absent when the deployed API predates resumable deletion.
  deleting?: boolean;
};
export type MeetingDetails = MeetingSummary & {
  description: string;
  agenda: string;
  notes: string;
  ownerName: string;
  participants: (User & { isOwner: boolean })[];
  decisions: {
    id: string;
    description: string;
    authorName: string;
    createdAt: string;
  }[];
  actionItems: ActionItem[];
  // The newest video call. Absent when the deployed API predates video calls.
  videoCall?: VideoCall | null;
  // Absent when the deployed API predates recording uploads.
  recordings?: Recording[];
  summaries?: MeetingSummaryDraft[];
};
export type VideoRecordingStatus =
  "none" | "recording" | "processing" | "ready" | "failed";
export type VideoCall = {
  id: string;
  active: boolean;
  recordingStatus: VideoRecordingStatus;
  recordingSetupPending?: boolean;
};
export type VideoCallSession = {
  callId: string;
  recordingStatus: VideoRecordingStatus;
  // Chime's own meeting and attendee objects, passed to its browser SDK.
  session: { meeting: unknown; attendee: unknown };
};
export type Recording = {
  id: string;
  fileName: string;
  sizeBytes: number;
  uploadedByName: string;
  uploadedAt: string;
  // Newest transcription attempt; null before one starts. Absent when the
  // deployed API predates transcription.
  transcript?: Transcript | null;
};
export type Transcript = {
  id: string;
  status: "queued" | "processing" | "succeeded" | "failed";
  errorMessage: string | null;
  // The reviewed text when edited, otherwise the original Transcribe output.
  text: string | null;
  edited: boolean;
  reviewStatus: "pending" | "approved" | "rejected";
  reviewedByName: string | null;
  reviewedAt: string | null;
};
export type ActionItemStatus =
  "open" | "in_progress" | "completed" | "cancelled";
export type ActionItem = {
  id: string;
  meetingId: string;
  meetingTitle: string;
  meetingStartsAt: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  createdById: string;
  createdByName: string;
  dueAt: string;
  status: ActionItemStatus;
  progressNotes: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByMe: boolean;
  assignedToMe: boolean;
  // Only the assignee reports progress; only the meeting owner edits,
  // reassigns or cancels.
  canUpdateProgress: boolean;
  canManage: boolean;
  // The newest reminder, shown to the assignee only (null for others).
  // "sent" means the email service accepted it, not that it was read.
  reminderStatus?: ReminderStatus | null;
  reminderScheduledFor?: string | null;
  reminderSentAt?: string | null;
  reminderError?: string | null;
};
export type ReminderStatus =
  "pending" | "scheduled" | "sent" | "failed" | "cancelled";
export type ActionItemInput = {
  description: string;
  assigneeId: string;
  dueAt: string;
};
export type ActionItemChanges = Partial<ActionItemInput> & {
  status?: ActionItemStatus;
  progressNotes?: string;
};
export type MeetingInput = {
  title: string;
  description: string;
  agenda: string;
  startsAt: string;
  endsAt: string | null;
  status: MeetingStatus;
  participantIds: string[];
};

export function fetchUsers(
  signal?: AbortSignal,
): Promise<{ users: User[]; currentUserId: string }> {
  return request("/users", { signal });
}

export function fetchMeeting(
  id: string,
  signal?: AbortSignal,
): Promise<{ meeting: MeetingDetails }> {
  return request(`/meetings/${encodeURIComponent(id)}`, { signal });
}

export function updateMeeting(
  id: string,
  meeting: Partial<MeetingInput> & { notes?: string },
): Promise<{ meeting: MeetingDetails }> {
  return request(`/meetings/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(meeting),
  });
}

const videoCallPath = (meetingId: string) =>
  `/meetings/${encodeURIComponent(meetingId)}/video-call`;

// The owner's first join starts the call; participants join a live call.
export function joinVideoCall(meetingId: string): Promise<VideoCallSession> {
  return request(videoCallPath(meetingId), { method: "POST" });
}

export function endVideoCall(
  meetingId: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(videoCallPath(meetingId), { method: "DELETE" });
}

export function startVideoRecording(
  meetingId: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(`${videoCallPath(meetingId)}/recording`, { method: "POST" });
}

export function stopVideoRecording(
  meetingId: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(`${videoCallPath(meetingId)}/recording`, { method: "DELETE" });
}

export const MAX_DECISION_LENGTH = 2000;

export function createDecision(
  meetingId: string,
  description: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(`/meetings/${encodeURIComponent(meetingId)}/decisions`, {
    method: "POST",
    body: JSON.stringify({ description }),
  });
}

export function updateDecision(
  meetingId: string,
  decisionId: string,
  description: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(
    `/meetings/${encodeURIComponent(meetingId)}/decisions/${encodeURIComponent(decisionId)}`,
    { method: "PATCH", body: JSON.stringify({ description }) },
  );
}

export function deleteMeeting(id: string): Promise<{ message: string }> {
  return request(`/meetings/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// Matches the API limit, which follows Amazon Transcribe's 2 GB maximum.
export const MAX_RECORDING_BYTES = 2 * 1024 ** 3;

export function recordingProblem(file: File): string | null {
  if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== "video/mp4"))
    return "Choose an MP4 video file.";
  if (file.size === 0)
    return "This file is empty. Choose another MP4 recording.";
  if (file.size > MAX_RECORDING_BYTES)
    return "Choose an MP4 recording up to 2 GB.";
  return null;
}

type UploadForm = { url: string; fields: Record<string, string> };

// The video goes straight to S3 because the API cannot accept large bodies.
// XMLHttpRequest is used because fetch cannot report upload progress.
function sendToStorage(
  upload: UploadForm,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const form = new FormData();
  for (const [name, value] of Object.entries(upload.fields))
    form.append(name, value);
  form.append("file", file); // S3 requires the file to be the last field.
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", upload.url);
    const abort = () => xhr.abort();
    function finish(error?: unknown) {
      signal?.removeEventListener("abort", abort);
      xhr.upload.onprogress = null;
      xhr.onload = null;
      xhr.onerror = null;
      xhr.onabort = null;
      if (error === undefined) resolve();
      else reject(error);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? finish()
        : finish(new Error("The recording upload failed. Please try again."));
    xhr.onerror = () =>
      finish(
        new Error(
          "The recording upload was interrupted. Check your connection and try again.",
        ),
      );
    xhr.onabort = () =>
      finish(
        signal?.reason ?? new DOMException("Upload aborted", "AbortError"),
      );
    signal?.addEventListener("abort", abort, { once: true });
    try {
      xhr.send(form);
    } catch (error) {
      finish(error);
    }
  });
}

export async function uploadRecording(
  meetingId: string,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<{ meeting: MeetingDetails }> {
  signal?.throwIfAborted();
  const problem = recordingProblem(file);
  if (problem) throw new Error(problem);
  const path = `/meetings/${encodeURIComponent(meetingId)}/recordings`;
  const started: { recordingId: string; upload: UploadForm } = await request(
    path,
    {
      method: "POST",
      signal,
      body: JSON.stringify({
        fileName: file.name,
        contentType: "video/mp4",
        sizeBytes: file.size,
      }),
    },
  );
  await sendToStorage(started.upload, file, onProgress, signal);
  signal?.throwIfAborted();
  return request(`${path}/${encodeURIComponent(started.recordingId)}`, {
    method: "PATCH",
    signal,
  });
}

// Starts a transcription when none exists or the last attempt failed.
export function retryTranscription(
  meetingId: string,
  recordingId: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(
    `/meetings/${encodeURIComponent(meetingId)}/recordings/${encodeURIComponent(recordingId)}/transcripts`,
    { method: "POST" },
  );
}

// Saving without approval clears any earlier approval.
export function saveTranscript(
  meetingId: string,
  transcriptId: string,
  text: string,
  approved: boolean,
): Promise<{ meeting: MeetingDetails }> {
  return request(
    `/meetings/${encodeURIComponent(meetingId)}/transcripts/${encodeURIComponent(transcriptId)}`,
    { method: "PATCH", body: JSON.stringify({ text, approved }) },
  );
}

export function fetchActionItems(
  signal?: AbortSignal,
): Promise<{ actionItems: ActionItem[] }> {
  return request("/action-items", { signal });
}

export function createActionItem(
  meetingId: string,
  item: ActionItemInput,
): Promise<{ meeting: MeetingDetails }> {
  return request(`/meetings/${encodeURIComponent(meetingId)}/action-items`, {
    method: "POST",
    body: JSON.stringify(item),
  });
}

export function updateActionItem(
  id: string,
  changes: ActionItemChanges,
): Promise<{ actionItem: ActionItem }> {
  return request(`/action-items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}
export type SearchResult = {
  meetingId: string;
  title: string;
  startsAt: string;
  matchType: "meeting" | "decision" | "action_item";
  text: string;
  itemId: string | null;
};

export function searchMeetings(
  query: string,
  signal?: AbortSignal,
): Promise<{ results: SearchResult[]; truncated: boolean }> {
  return request(`/search?q=${encodeURIComponent(query)}`, { signal });
}

export type MeetingSummaryDraft = {
  id: string;
  status: Transcript["status"];
  text: string | null;
  originalText?: string | null;
  errorMessage: string | null;
  reviewStatus: Transcript["reviewStatus"];
  reviewedByName: string | null;
  reviewedAt: string | null;
  sourceTranscriptId: string;
  createdAt: string;
  drafts: ActionItemDraft[];
};

export type ActionItemDraft = {
  actionItemId?: string | null;
  assigneeId?: string | null;
  dueAt?: string | null;
  id: string;
  description: string;
  suggestedOwner: string | null;
  suggestedDue: string | null;
  reviewStatus: "pending" | "accepted" | "rejected";
};

export function generateMeetingSummary(
  meetingId: string,
  transcriptId: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(`/meetings/${encodeURIComponent(meetingId)}/summaries`, {
    method: "POST",
    body: JSON.stringify({ transcriptId }),
  });
}

export function saveMeetingSummary(
  meetingId: string,
  summaryId: string,
  text: string,
  approved: boolean,
  originalText: string,
): Promise<{ meeting: MeetingDetails }> {
  return request(
    `/meetings/${encodeURIComponent(meetingId)}/summaries/${encodeURIComponent(summaryId)}`,
    { method: "PATCH", body: JSON.stringify({ text, approved, originalText }) },
  );
}

export function reviewActionItemDraft(
  meetingId: string,
  draftId: string,
  review:
    | ({ reviewStatus: "accepted" } & ActionItemInput)
    | { reviewStatus: "rejected" }
    | ({ reviewStatus: "pending" } & Partial<ActionItemInput>),
): Promise<{ meeting: MeetingDetails }> {
  return request(
    `/meetings/${encodeURIComponent(meetingId)}/action-item-drafts/${encodeURIComponent(draftId)}`,
    { method: "PATCH", body: JSON.stringify(review) },
  );
}
