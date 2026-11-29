import type { Ref } from "react";
import Link from "next/link";
import { Icon } from "./icons";
import { CloseButton } from "./close-button";

export function SuccessNotice({
  title,
  description,
  action,
  actionRef,
  onDismiss,
  ref,
  className = "",
}: {
  title: string;
  description?: string;
  action?: { href: string; label: string };
  actionRef?: Ref<HTMLAnchorElement>;
  onDismiss: () => void;
  ref?: Ref<HTMLDivElement>;
  className?: string;
}) {
  return (
    <div ref={ref} className={`success-notice ${className}`}>
      <div className="success-notice-copy" role="status">
        <span className="success-notice-icon">
          <Icon name="check" size={18} />
        </span>
        <div>
          <strong>{title}</strong>
          {description && <span>{description}</span>}
        </div>
      </div>
      <div className="success-notice-actions">
        {action && (
          <Link
            ref={actionRef}
            className="button button-secondary"
            href={action.href}
          >
            {action.label}
            <Icon name="arrow" size={16} />
          </Link>
        )}
        <CloseButton label="Dismiss confirmation" onClick={onDismiss} />
      </div>
    </div>
  );
}
