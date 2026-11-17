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
};

async function fetchService(url: string | URL, options: RequestInit) {
  try {
    return await fetch(url, options);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(errorMessage(error, "Please try again in a moment."));
  }
}

async function request(path: string, options: RequestInit = {}) {
  await configureAuth();
  const session = await fetchAuthSession();
  options.signal?.throwIfAborted();
  const token = session.tokens?.idToken?.toString();
  if (!token)
    throw new Error("Your session has expired. Please sign in again.");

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
  url.pathname = url.pathname.replace(/\/meetings\/?$/, "") + path;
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
    throw new Error("Your session has expired. Please sign in again.");
  if (!response.ok) {
    const fallback =
      response.status === 403
        ? "You don't have permission to make that change."
        : "We couldn't complete that request. Please try again.";
    const data = await response.json().catch(() => null);
    throw new Error(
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
  actionItems: {
    id: string;
    description: string;
    assigneeName: string;
    dueAt: string;
    status: string;
    progressNotes: string;
    completedAt: string | null;
  }[];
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

export function deleteMeeting(id: string): Promise<{ message: string }> {
  return request(`/meetings/${encodeURIComponent(id)}`, { method: "DELETE" });
}
