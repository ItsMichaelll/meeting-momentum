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
  prepare,
}: {
  children: ReactNode;
  guestOnly?: boolean;
  prepare?: (signal: AbortSignal) => Promise<void>;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<Status>("checking");
  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    async function check() {
      controller?.abort();
      setStatus("checking");
      controller = new AbortController();
      const { signal } = controller;
      let signedIn = false;
      try {
        await configureAuth();
        await getCurrentUser();
        signedIn = true;
      } catch {
        /* No active session. */
      }
      if (!active || signal.aborted) return;
      if (signedIn === guestOnly) {
        setStatus("redirecting");
        router.replace(guestOnly ? "/meetings/" : "/sign-in/");
      } else {
        if (!guestOnly) {
          try {
            if (prepare) await prepare(signal);
            else await fetchProfile(signal);
          } catch (err) {
            if (active && !signal.aborted) {
              setError(
                err instanceof Error
                  ? err.message
                  : "We couldn't load this page.",
              );
              setStatus("error");
            }
            return;
          }
        }
        if (active && !signal.aborted) setStatus("allowed");
      }
    }
    void check();
    window.addEventListener("auth-change", check);
    return () => {
      active = false;
      controller?.abort();
      window.removeEventListener("auth-change", check);
    };
  }, [guestOnly, router, retry, prepare]);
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
        className="page-width session-loading"
        aria-busy="true"
      >
        <div role="status">
          <span className="session-spinner" aria-hidden="true" />
          <span className="visually-hidden">
            {status === "checking"
              ? "Checking your session…"
              : "Taking you to the right page…"}
          </span>
        </div>
      </main>
    );
  return children;
}
