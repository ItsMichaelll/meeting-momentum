"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CloseButton } from "./close-button";

export function MeetingDialog({
  title,
  pending,
  onClose,
  closeLabel = "Close meeting form",
  children,
}: {
  title: string;
  pending: boolean;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
      element.querySelector<HTMLInputElement>("#meeting-title")?.focus();
    }
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="meeting-dialog"
      aria-labelledby="meeting-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <div className="meeting-dialog-heading">
        <h2 id="meeting-dialog-title">{title}</h2>
        <CloseButton label={closeLabel} disabled={pending} onClick={onClose} />
      </div>
      {children}
    </dialog>
  );
}
