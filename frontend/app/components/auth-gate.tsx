"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "aws-amplify/auth";
import { configureAuth } from "../lib/auth";
import { fetchProfile } from "../lib/api";

type Status = "checking" | "allowed" | "redirecting" | "error";

export function AuthGate({
  children,
  guestOnly = false,
}: {
  children: ReactNode;
  guestOnly?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<Status>("checking");
  useEffect(() => {
    let active = true;
    async function check() {
      let signedIn = false;
      try {
        await configureAuth();
        await getCurrentUser();
        signedIn = true;
      } catch {
        /* No active session. */
      }
      if (!active) return;
      if (signedIn === guestOnly) {
        setStatus("redirecting");
        router.replace(guestOnly ? "/meetings/" : "/sign-in/");
      } else {
        if (!guestOnly) {
          try {
            await fetchProfile();
          } catch (err) {
            if (active) {
              setError(
                err instanceof Error
                  ? err.message
                  : "We couldn't load your profile.",
              );
              setStatus("error");
            }
            return;
          }
        }
        if (active) setStatus("allowed");
      }
    }
    void check();
    window.addEventListener("auth-change", check);
    return () => {
      active = false;
      window.removeEventListener("auth-change", check);
    };
  }, [guestOnly, router, retry]);
  if (status === "error")
    return (
      <main id="main-content" className="page-width empty-page">
        <p className="auth-alert" role="alert">
          {error}
        </p>
        <button
          className="button button-quiet"
          onClick={() => {
            setStatus("checking");
            setRetry((value) => value + 1);
          }}
        >
          Try again
        </button>
      </main>
    );
  if (status !== "allowed")
    return (
      <main
        id="main-content"
        className="page-width empty-page"
        aria-live="polite"
      >
        {status === "checking"
          ? "Checking your session…"
          : "Taking you to the right page…"}
      </main>
    );
  return children;
}
