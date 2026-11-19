"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getCurrentUser, signOut } from "aws-amplify/auth";
import { configureAuth } from "../lib/auth";
import { useUploadsInProgress } from "./upload-provider";

const links = [
  { href: "/", label: "Home" },
  { href: "/meetings/", label: "Meetings" },
  { href: "/action-items/", label: "Action items" },
  { href: "/profile/", label: "Profile" },
];

export function SiteNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [pending, setPending] = useState(false);
  const uploading = useUploadsInProgress();
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        await configureAuth();
        await getCurrentUser();
        if (active) setSignedIn(true);
      } catch {
        if (active) setSignedIn(false);
      }
    }
    void check();
    window.addEventListener("auth-change", check);
    return () => {
      active = false;
      window.removeEventListener("auth-change", check);
    };
  }, []);
  async function logout() {
    if (pending) return;
    // Uploads survive navigation but need the session to finish.
    if (
      uploading &&
      !window.confirm(
        "A recording is still uploading. Signing out will stop it. Sign out anyway?",
      )
    )
      return;
    setPending(true);
    try {
      await signOut();
      setSignedIn(false);
      window.dispatchEvent(new Event("auth-change"));
      router.push("/");
    } finally {
      setPending(false);
    }
  }
  return (
    <nav className="site-nav" aria-label="Main navigation">
      {links
        .filter(({ href }) => signedIn || href === "/")
        .map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={
              (href === "/" ? pathname === href : pathname.startsWith(href))
                ? "page"
                : undefined
            }
          >
            {label}
          </Link>
        ))}
      {signedIn ? (
        <button
          type="button"
          className="nav-signout"
          disabled={pending}
          onClick={() => void logout()}
        >
          {pending ? "Signing out…" : "Sign out"}
        </button>
      ) : (
        <Link
          href="/sign-in/"
          aria-current={pathname === "/sign-in/" ? "page" : undefined}
        >
          Sign in
        </Link>
      )}
    </nav>
  );
}
