"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { CloseButton } from "./close-button";

export function MeetingDialogTrigger({
  onClick,
  ...props
}: ComponentPropsWithRef<"button">) {
  return (
    <button
      {...props}
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => {
        // WebKit may leave a pointer-activated button unfocused before showModal().
        event.currentTarget.focus({ preventScroll: true });
        onClick?.(event);
      }}
    />
  );
}

export function MeetingDialog({
  title,
  pending,
  onClose,
  closeLabel = `Close ${title.toLowerCase()}`,
  children,
  focusFirstField = false,
  initialFocus,
  compact = false,
}: {
  title: string;
  pending: boolean;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
  focusFirstField?: boolean;
  initialFocus?: string;
  compact?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    if (element && !element.open) {
      element.showModal();
      element
        .querySelector<HTMLElement>(
          initialFocus ??
            (focusFirstField
              ? "textarea, input, select"
              : ".meeting-editor :is(textarea, input, select)"),
        )
        ?.focus();
    }
    return () => {
      element?.close();
      if (
        trigger instanceof HTMLElement &&
        trigger.isConnected &&
        trigger !== document.body
      )
        trigger.focus({ preventScroll: true });
    };
  }, [focusFirstField, initialFocus]);
  return (
    <dialog
      ref={dialog}
      className={compact ? "meeting-dialog compact-editor" : "meeting-dialog"}
      aria-labelledby={headingId}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <div className="meeting-dialog-heading">
        <h2 id={headingId}>{title}</h2>
        <CloseButton label={closeLabel} disabled={pending} onClick={onClose} />
      </div>
      {children}
    </dialog>
  );
}
