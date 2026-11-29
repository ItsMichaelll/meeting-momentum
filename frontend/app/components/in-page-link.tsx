"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  targetId: string;
  children: ReactNode;
  context?: string;
  showTarget?: () => void;
  restoreContext?: (context: string) => void;
};

export function InPageLink({
  targetId,
  children,
  context,
  showTarget,
  restoreContext,
}: Props) {
  const sourceId = useId();
  const link = useRef<HTMLAnchorElement>(null);
  const href = "#" + encodeURIComponent(targetId);

  useEffect(() => {
    let pendingFrame = 0;
    function focusAfterTraversal(element: HTMLElement | null) {
      if (!element) return;
      element.focus({ preventScroll: true });
      // History restores its scroll position after popstate. Keep that position
      // unless it would leave the newly focused control outside the viewport.
      pendingFrame = requestAnimationFrame(() => {
        if (document.activeElement !== element) return;
        const bounds = element.getBoundingClientRect();
        if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) {
          element.scrollIntoView({ block: "nearest", behavior: "instant" });
        }
      });
    }
    function restore(event: PopStateEvent) {
      cancelAnimationFrame(pendingFrame);
      const origin = event.state?.meetingMomentumFragment;
      if (origin?.url === location.href) {
        if (origin.id === sourceId) {
          restoreContext?.(origin.context);
          focusAfterTraversal(link.current);
        }
      } else if (location.hash === href) {
        showTarget?.();
        focusAfterTraversal(document.getElementById(targetId));
      }
    }
    window.addEventListener("popstate", restore);
    return () => {
      cancelAnimationFrame(pendingFrame);
      window.removeEventListener("popstate", restore);
    };
  }, [href, restoreContext, showTarget, sourceId, targetId]);

  return (
    <a
      ref={link}
      href={href}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        if (location.hash !== href) {
          history.replaceState(
            {
              ...history.state,
              meetingMomentumFragment: {
                id: sourceId,
                url: location.href,
                context,
              },
            },
            "",
          );
        }
        showTarget?.();
      }}
    >
      {children}
    </a>
  );
}
