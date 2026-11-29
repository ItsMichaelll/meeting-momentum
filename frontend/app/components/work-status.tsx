import { Icon } from "./icons";
import "./work-status.css";

export function WorkStatus({
  kind,
  label,
  detail,
  progress,
  progressLabel = label,
  progressDescribedBy,
}: {
  kind: "upload" | "transcript" | "summary";
  label: string;
  detail?: string;
  progress?: number;
  progressLabel?: string;
  progressDescribedBy?: string;
}) {
  const determinate = progress !== undefined;

  return (
    <div className="work-status" data-determinate={determinate || undefined}>
      <div
        className="work-status-mark"
        role={determinate ? undefined : "progressbar"}
        aria-label={determinate ? undefined : progressLabel}
        aria-hidden={determinate || undefined}
      >
        <Icon name={kind === "transcript" ? "note" : kind} size={19} />
      </div>
      <div className="work-status-content">
        <div className="work-status-heading">
          <strong role="status">{label}</strong>
          {determinate && <span aria-hidden="true">{progress}%</span>}
        </div>
        {detail && <p>{detail}</p>}
        {determinate && (
          <>
            <progress
              className="visually-hidden"
              value={progress}
              max={100}
              aria-label={progressLabel}
              aria-describedby={progressDescribedBy}
            />
            <div className="work-status-meter" aria-hidden="true">
              <span style={{ transform: `scaleX(${progress / 100})` }} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
