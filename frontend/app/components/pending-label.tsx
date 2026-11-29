export function PendingLabel({
  pending,
  label,
  pendingLabel = "Saving…",
}: {
  pending: boolean;
  label: string;
  pendingLabel?: string;
}) {
  return (
    <span className="pending-label">
      <span aria-hidden={pending || undefined}>{label}</span>
      <span aria-hidden={!pending || undefined}>{pendingLabel}</span>
    </span>
  );
}
