"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "aws-amplify/auth";
import { configureAuth, endSession } from "../lib/auth";
import { ApiError, fetchProfile } from "../lib/api";
import Link from "next/link";
import { PageLoading } from "./page-loading";
import { errorMessage } from "../lib/errors";
import { Icon } from "./icons";
import { PendingLabel } from "./pending-label";
import { useUploadsInProgress } from "./upload-provider";

type Status = "checking" | "allowed" | "redirecting" | "error" | "expired";

export function AuthGate({
  children,
  guestOnly = false,
  prepare,
  errorLink,
  allowRetry = true,
}: {
  children: ReactNode;
  guestOnly?: boolean;
  prepare?: (signal: AbortSignal) => Promise<void>;
  errorLink?: { href: string; label: string };
  allowRetry?: boolean;
}) {
  const router = useRouter();
  const uploading = useUploadsInProgress();
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<Status>("checking");
  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    async function check(event?: Event) {
      controller?.abort();
      if (event instanceof CustomEvent && event.detail === "sign-out") {
        // The control that ended the session owns the destination.
        setStatus("redirecting");
        return;
      }
      setStatus("checking");
      controller = new AbortController();
      const { signal } = controller;
      let signedIn = false;
      try {
        await configureAuth();
        await getCurrentUser();
        signedIn = true;
      } catch (err) {
        if (!active || signal.aborted) return;
        if (!(
          err instanceof Error && err.name === "UserUnAuthenticatedException"
        )) {
          setError(errorMessage(err, "Please try again in a moment."));
          setStatus("error");
          return;
        }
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
              setError(errorMessage(err, "Please try again in a moment."));
              setStatus(
                err instanceof ApiError && err.status === 401
                  ? "expired"
                  : "error",
              );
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
  async function signInAgain() {
    setEnding(true);
    try {
      if (await endSession(uploading)) router.replace("/sign-in/");
    } catch {
      setError("Couldn't sign out of your previous session. Please try again.");
    } finally {
      setEnding(false);
    }
  }
  if (status === "error" || status === "expired")
    return (
      <main id="main-content" className="page-width page-error">
        <section className="page-error-card" aria-labelledby="page-error-title">
          <div className="page-error-icon">
            <Icon name="refresh" size={24} />
          </div>
          <h1 id="page-error-title">
            {status === "expired"
              ? "Session expired"
              : "Couldn’t load this page"}
          </h1>
          <p role="alert">{error}</p>
          <div className="page-error-actions">
            {status === "expired" ? (
              <button
                type="button"
                className="button button-primary"
                disabled={ending}
                onClick={() => void signInAgain()}
              >
                <PendingLabel
                  pending={ending}
                  label="Sign in again"
                  pendingLabel="Signing out…"
                />
              </button>
            ) : (
              allowRetry && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    setStatus("checking");
                    setRetry((value) => value + 1);
                  }}
                >
                  <Icon name="refresh" size={17} /> Try again
                </button>
              )
            )}
            {status !== "expired" && errorLink && (
              <Link
                className={
                  allowRetry ? "button button-quiet" : "button button-primary"
                }
                href={errorLink.href}
              >
                {errorLink.label}
              </Link>
            )}
          </div>
        </section>
      </main>
    );
  if (status !== "allowed") return <PageLoading />;
  return children;
}
