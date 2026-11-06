"use client";

import { fetchAuthSession } from "aws-amplify/auth";
import { configureAuth } from "./auth";

async function getMeetingsApiConfig(signal?: AbortSignal) {
  await configureAuth();
  const session = await fetchAuthSession();

  // If request was canceled while fetching auth session, stop
  signal?.throwIfAborted();

  const token = session.tokens?.idToken?.toString();
  if (!token)
    throw new Error("Your session has expired. Please sign in again.");

  // Get api address
  let apiUrl = process.env.NEXT_PUBLIC_MEETINGS_API_URL;

  // If apiUrl not found, look in /auth-config.json
  if (!apiUrl) {
    const response = await fetch("/auth-config.json", {
      cache: "no-store",
      signal,
    });
    if (!response.ok)
      throw new Error("The meetings service is not configured yet.");
    const config = await response.json();
    apiUrl = config.apiUrl;
  }
  if (!apiUrl) throw new Error("The meetings service is not configured yet.");
  return { apiUrl, token };
}

export async function fetchMeetings(signal?: AbortSignal) {
  const { apiUrl, token } = await getMeetingsApiConfig(signal);
  const response = await fetch(apiUrl, {
    headers: { "X-Auth-Token": token },
    signal,
  });
  if (response.status === 401 || response.status === 403)
    throw new Error(
      "Your session could not be verified. Please sign in again.",
    );
  if (!response.ok)
    throw new Error("We couldn't load meetings. Please try again.");
  
  // return parsed meeting data
  return response.json();
}

// function to createMeetings by sending to API Gateway
export async function createMeeting({ title, startsAt, endsAt }: {
  title: string;
  startsAt: string;
  endsAt: string | null;
}) 
{
  const { apiUrl, token } = await getMeetingsApiConfig();
  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Auth-Token": token,
    },
    body: JSON.stringify({
      title,
      startsAt,
      endsAt,
    }),
  });

  if (!response.ok) {
    throw new Error("Could not create meeting.");
  }

  return response.json();
}
