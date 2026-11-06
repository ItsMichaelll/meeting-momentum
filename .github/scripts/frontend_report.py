"""Summarize independent frontend checks without hiding their exit statuses."""

import json
import os
from pathlib import Path
import re

logs = Path(os.environ["CI_LOG_DIR"])
checks = {
    "Dependencies": (
        "INSTALL_OUTCOME",
        "pnpm install --frozen-lockfile",
        "install.log",
    ),
    "ESLint": ("LINT_OUTCOME", "pnpm lint", "lint.log"),
    "TypeScript": ("TYPECHECK_OUTCOME", "pnpm typecheck", "typecheck.log"),
    "Static build": ("BUILD_OUTCOME", "pnpm build", "build.log"),
}


def escape(value):
    return str(value).replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def annotation(message, file=None, line=None, column=None):
    props = "title=Frontend check"
    if file:
        props += ",file=" + escape(file).replace(",", "%2C").replace(":", "%3A")
    if line:
        props += f",line={line}"
    if column:
        props += f",col={column}"
    print(f"::error {props}::{escape(message)}")


lines = [
    "## Frontend checks",
    "",
    "Run these commands from `frontend/` to reproduce.",
    "",
]
failed = False
for name, (env, command, filename) in checks.items():
    outcome = os.environ.get(env, "skipped")
    lines.append(f"- **{name}:** {outcome} — `{command}`")
    if outcome == "failure":
        failed = True
        annotation(
            f"{name} failed. Reproduce with: cd frontend && {command}. See the job summary and frontend-diagnostics artifact."
        )
        path = logs / filename
        if path.exists():
            text = "\n".join(path.read_text(errors="replace").splitlines()[-100:])
            lines.extend(
                [
                    "",
                    f"### {name} output",
                    "",
                    "```text",
                    text.replace("```", "'''"),
                    "```",
                ]
            )

eslint = logs / "eslint.json"
if eslint.exists():
    reports = json.loads(eslint.read_text())
    errors = sum(file["errorCount"] for file in reports)
    warnings = sum(file["warningCount"] for file in reports)
    lines.extend(["", f"ESLint: **{errors} errors, {warnings} warnings**."])
    for file in reports:
        relative = "frontend/" + str(
            Path(file["filePath"]).resolve().relative_to(Path.cwd().resolve())
        )
        for message in file["messages"][:20]:
            location = f"{relative}:{message.get('line', 1)}:{message.get('column', 1)}"
            detail = f"{location}: {message['message']} ({message.get('ruleId') or 'parser'})"
            print(detail)
            lines.append(f"- `{location}`: {message['message']}")
            if message["severity"] == 2:
                annotation(
                    message["message"],
                    relative,
                    message.get("line"),
                    message.get("column"),
                )

typescript = logs / "typecheck.log"
if typescript.exists():
    for match in re.finditer(
        r"^(.+?)\((\d+),(\d+)\): error (.+)$",
        typescript.read_text(errors="replace"),
        re.M,
    ):
        annotation(match[4], "frontend/" + match[1], match[2], match[3])

with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
    summary.write("\n".join(lines) + "\n")
if failed:
    raise SystemExit(1)
