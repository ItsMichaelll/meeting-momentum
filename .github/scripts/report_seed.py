"""Print verified Lambda counts, and add checkpoint evidence to the job summary."""

import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from VerifySeed import validate_counts


def main():
    metadata = json.loads(Path(sys.argv[1]).read_text())
    result = json.loads(Path(sys.argv[2]).read_text())
    if metadata.get("FunctionError") or result.get("success") is not True:
        message = result.get("errorMessage", "Initializer did not return success.")
        raise SystemExit(f"Database initialization/verification failed: {message}")
    counts = result.get("counts", {})
    validate_counts(counts)
    labels = {
        "users": "Users",
        "owners": "Meeting owners",
        "members": "Team members",
        "meetings": "Meetings",
        "participants": "Participant rows",
        "decisions": "Decisions",
        "action_items": "Action items",
        "upcoming_items": "Upcoming open items",
        "overdue_items": "Overdue open items",
        "completed_items": "Completed items",
    }
    lines = [
        "## Verified database sample data",
        "",
        result["message"],
        "",
        "These totals were queried from the deployed PostgreSQL database.",
        "",
    ]
    print(result["message"])
    for key, label in labels.items():
        value = counts.get(key)
        if type(value) is not int or value < 0:
            raise SystemExit(f"Missing or invalid database count: {key}")
        print(f"{label}: {value}")
        lines.append(f"- **{label}:** {value}")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
