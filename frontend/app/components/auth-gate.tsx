"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "aws-amplify/auth";
import { configureAuth } from "../lib/auth";
import { fetchProfile } from "../lib/api";
import Link from "next/link";
import { PageLoading } from "./page-loading";
import { errorMessage } from "../lib/errors";
import { Icon } from "./icons";

type Status = "checking" | "allowed" | "redirecting" | "error";

export function AuthGate({
  children,
  guestOnly = false,
  prepare,
  errorLink,
}: {
  children: ReactNode;
  guestOnly?: boolean;
  prepare?: (signal: AbortSignal) => Promise<void>;
  errorLink?: { href: string; label: string };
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
              setError(errorMessage(err, "Please try again in a moment."));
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
      <main id="main-content" className="page-width page-error">
        <section className="page-error-card" aria-labelledby="page-error-title">
          <div className="page-error-icon">
            <Icon name="refresh" size={24} />
          </div>
          <h1 id="page-error-title">Couldn’t load this page</h1>
          <p role="alert">{error}</p>
          <div className="page-error-actions">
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
            {errorLink && (
              <Link className="button button-quiet" href={errorLink.href}>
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
