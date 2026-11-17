"use client";

import { fetchAuthSession } from "aws-amplify/auth";
import { configureAuth } from "./auth";

export type Profile = {
  id: string;
  displayName: string;
  email: string;
  userType: "meeting_owner" | "team_member";
  notificationEmail: string | null;
  notificationsEnabled: boolean;
};

async function request(path: string, options: RequestInit = {}) {
  await configureAuth();
  const session = await fetchAuthSession();
  options.signal?.throwIfAborted();
  const token = session.tokens?.idToken?.toString();
  if (!token)
    throw new Error("Your session has expired. Please sign in again.");

  let apiUrl = process.env.NEXT_PUBLIC_MEETINGS_API_URL;
  if (!apiUrl) {
    const response = await fetch("/auth-config.json", {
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
  const response = await fetch(url, {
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

export function fetchMeetings(signal?: AbortSignal) {
  return request("/meetings", { signal });
}

export function createMeeting(meeting: {
  title: string;
  startsAt: string;
  endsAt: string | null;
}) {
  return request("/meetings", {
    method: "POST",
    body: JSON.stringify(meeting),
  });
}
