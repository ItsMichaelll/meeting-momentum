import { Icon } from "./icons";

export function CloseButton({
  label,
  onClick,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon-close"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="close" size={18} />
    </button>
  );
}
