"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getCurrentUser } from "aws-amplify/auth";
import { configureAuth, endSession } from "../lib/auth";
import { AppearanceToggle } from "./appearance-control";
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
  const navRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const routeChanged = previousPath.current !== pathname;
    previousPath.current = pathname;
    const current = nav?.querySelector<HTMLAnchorElement>(
      'a[aria-current="page"]',
    );
    if (!nav || !current) {
      nav?.removeAttribute("data-current-indicator");
      return;
    }

    const placeIndicator = (animate: boolean) => {
      const x = `${current.offsetLeft}px`;
      const y = `${current.offsetTop + current.offsetHeight - 2}px`;
      const width = `${current.offsetWidth}px`;
      const style = nav.style;
      if (
        style.getPropertyValue("--nav-current-x") === x &&
        style.getPropertyValue("--nav-current-y") === y &&
        style.getPropertyValue("--nav-current-width") === width
      )
        return;

      nav.toggleAttribute(
        "data-slide-indicator",
        animate && nav.hasAttribute("data-current-indicator"),
      );
      style.setProperty("--nav-current-x", x);
      style.setProperty("--nav-current-y", y);
      style.setProperty("--nav-current-width", width);
    };

    placeIndicator(routeChanged);
    nav.setAttribute("data-current-indicator", "");
    const observer = new ResizeObserver(() => placeIndicator(false));
    observer.observe(nav);
    for (const item of nav.children) observer.observe(item);
    return () => observer.disconnect();
  }, [pathname, signedIn, pending]);

  useEffect(() => {
    let revision = 0;
    async function check(event?: Event) {
      const current = ++revision;
      if (event instanceof CustomEvent && event.detail === "sign-out") {
        setSignedIn(false);
        return;
      }
      try {
        await configureAuth();
        await getCurrentUser();
        if (current === revision) setSignedIn(true);
      } catch {
        if (current === revision) setSignedIn(false);
      }
    }
    void check();
    window.addEventListener("auth-change", check);
    return () => {
      revision++;
      window.removeEventListener("auth-change", check);
    };
  }, []);
  async function logout() {
    if (pending) return;
    setPending(true);
    try {
      if (await endSession(uploading)) router.push("/");
    } catch {
      window.alert("Couldn't sign out. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <nav ref={navRef} className="site-nav" aria-label="Main navigation">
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
      <AppearanceToggle />
    </nav>
  );
}
