"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getCurrentUser } from "aws-amplify/auth";
import { configureAuth } from "../lib/auth";

type Status = "checking" | "allowed" | "redirecting";

export function AuthGate({
  children,
  guestOnly = false,
}: {
  children: ReactNode;
  guestOnly?: boolean;
}) {
  const router = useRouter();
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
      } else setStatus("allowed");
    }
    void check();
    window.addEventListener("auth-change", check);
    return () => {
      active = false;
      window.removeEventListener("auth-change", check);
    };
  }, [guestOnly, router]);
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
