"use client";

import { Amplify } from "aws-amplify";
import { signOut } from "aws-amplify/auth";

let configured: Promise<void> | undefined;

export function configureAuth() {
  if (!configured) {
    configured = (async () => {
      let userPoolId = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID;
      let userPoolClientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
      if (!userPoolId || !userPoolClientId) {
        const response = await fetch("/auth-config.json", {
          cache: "no-store",
        });
        if (!response.ok)
          throw new Error(
            "Sign-in is not configured for this environment yet.",
          );
        const config = await response.json();
        userPoolId = config.userPoolId;
        userPoolClientId = config.userPoolClientId;
      }
      if (!userPoolId || !userPoolClientId)
        throw new Error("Sign-in is not configured for this environment yet.");
      Amplify.configure({
        Auth: { Cognito: { userPoolId, userPoolClientId } },
      });
    })().catch((error) => {
      configured = undefined;
      throw error;
    });
  }
  return configured;
}

let signingOut = false;
export const signOutStatusEvent = "sign-out-status";

export async function endSession(uploading: boolean) {
  if (signingOut) return false;
  if (
    uploading &&
    !window.confirm(
      "Signing out stops any upload still in progress. Recordings already saved stay in the meeting. Sign out?",
    )
  )
    return false;
  signingOut = true;
  try {
    window.dispatchEvent(
      new CustomEvent(signOutStatusEvent, { detail: "pending" }),
    );
    await signOut();
    window.dispatchEvent(
      new CustomEvent("auth-change", { detail: "sign-out" }),
    );
    return true;
  } finally {
    signingOut = false;
    window.dispatchEvent(
      new CustomEvent(signOutStatusEvent, { detail: "finished" }),
    );
  }
}
