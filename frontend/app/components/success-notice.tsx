import Link from "next/link";
import { Icon } from "./icons";
import { CloseButton } from "./close-button";

export function SuccessNotice({
  title,
  description,
  action,
  onDismiss,
  className = "",
}: {
  title: string;
  description?: string;
  action?: { href: string; label: string };
  onDismiss: () => void;
  className?: string;
}) {
  return (
    <div className={`success-notice ${className}`}>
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
          <Link className="button button-secondary" href={action.href}>
            {action.label}
            <Icon name="arrow" size={16} />
          </Link>
        )}
        <CloseButton label="Dismiss confirmation" onClick={onDismiss} />
      </div>
    </div>
  );
}
