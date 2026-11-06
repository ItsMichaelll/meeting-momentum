"""Readable terminal output around pre-commit, preserving its exit status/safety."""

from dataclasses import dataclass
import os
import re
import shutil
import subprocess
import sys
import threading
import time

ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
HEADER = re.compile(
    r"^(?P<name>.+?)\.{3,}(?:\(no files to check\))?(?P<status>Passed|Failed|Skipped)\s*$"
)
COLORS = {"PASS": "32", "FIXED": "36", "ERROR": "31", "SKIP": "90", "REVIEW": "33"}


@dataclass
class Result:
    name: str
    status: str
    details: list
    duration: str = ""


def parse_output(output):
    """Keep framework messages and distinguish modifications from tool errors."""
    results = []
    notes = []
    current = None
    rollback = "rolling back fixes" in output.lower()
    for raw in ANSI.sub("", output).splitlines():
        match = HEADER.match(raw)
        if match:
            current = Result(match["name"].strip(), match["status"], [])
            results.append(current)
        elif current is None or raw.startswith(("[WARNING]", "[INFO]", "[ERROR]")):
            if raw.strip():
                notes.append(raw)
        else:
            current.details.append(raw)
    for result in results:
        details = "\n".join(result.details)
        duration = re.search(r"^- duration: (.+)$", details, re.M)
        result.duration = duration[1] if duration else ""
        if result.status == "Passed":
            result.status = "PASS"
        elif result.status == "Skipped":
            result.status = "SKIP"
        elif "files were modified by this hook" in details.lower() and not re.search(
            r"^- exit code: (?!0(?:\s|$))-?\d+", details, re.M
        ):
            result.status = "REVIEW" if rollback else "FIXED"
        else:
            result.status = "ERROR"
        result.details = [
            line
            for line in result.details
            if not line.startswith(
                (
                    "- hook id:",
                    "- duration:",
                    "- files were modified by this hook",
                    "- exit code:",
                )
            )
        ]
        while result.details and not result.details[0].strip():
            result.details.pop(0)
        while result.details and not result.details[-1].strip():
            result.details.pop()
    return results, notes


class Terminal:
    def __init__(self, stream=None):
        self.stream = stream or sys.stdout
        self.interactive = self.stream.isatty() and os.environ.get("TERM") != "dumb"
        self.color = "NO_COLOR" not in os.environ and (
            self.interactive or os.environ.get("FORCE_COLOR") not in (None, "", "0")
        )

    def paint(self, text, code):
        return f"\033[{code}m{text}\033[0m" if self.color else text

    def write(self, text=""):
        print(text, file=self.stream, flush=True)

    def progress(self, done, label, started):
        if not self.interactive:
            self.write(f"  RUN   {label}")
            done.wait()
            return
        frames = ("|", "/", "-", "\\")
        frame = 0
        while not done.wait(0.12):
            elapsed = time.monotonic() - started
            self.stream.write(
                f"\r\033[2K  {self.paint(frames[frame % 4], '36')}  {label}  {elapsed:.1f}s"
            )
            self.stream.flush()
            frame += 1
        self.stream.write("\r\033[2K")
        self.stream.flush()


def show_results(terminal, output, returncode, started, stage):
    results, notes = parse_output(output)
    for index, result in enumerate(results, 1):
        status = terminal.paint(f"{result.status:<6}", COLORS[result.status])
        duration = (
            terminal.paint(f"  {result.duration}", "90") if result.duration else ""
        )
        terminal.write(f"  [{index}/{len(results)}] {status} {result.name}{duration}")
        for line in result.details:
            terminal.write(f"        {line}")
    if notes:
        terminal.write()
        for note in notes:
            terminal.write(f"  {note}")
    if not results and output.strip():
        terminal.write(output.rstrip())
    terminal.write()
    elapsed = time.monotonic() - started
    if returncode == 0:
        terminal.write(
            terminal.paint(
                f"  Ready to {'commit' if stage == 'pre-commit' else 'push'}  /  {elapsed:.1f}s",
                "32",
            )
        )
    elif any(item.status == "ERROR" for item in results) or not results:
        terminal.write(
            terminal.paint(
                "  Checks need attention. Fix the errors above and retry.", "31"
            )
        )
    elif any(item.status == "REVIEW" for item in results):
        terminal.write(
            terminal.paint(
                "  Commit paused. Unstaged edits conflicted with fixes; fixes were rolled back.",
                "33",
            )
        )
        terminal.write(
            "  Review the warning above and format those files manually before retrying."
        )
    else:
        terminal.write(
            terminal.paint("  Formatting fixed. Commit paused for your review.", "36")
        )
        terminal.write("  Run git diff, stage the formatted files, then commit again.")
    terminal.write()


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("pre-commit", "pre-push"):
        raise SystemExit("Usage: hook_runner.py pre-commit|pre-push")
    stage = sys.argv[1]
    terminal = Terminal()
    terminal.write()
    terminal.write(terminal.paint(f"  MEETING MOMENTUM  /  {stage.upper()}", "1"))
    terminal.write("  " + "─" * 54)
    command = shutil.which("pre-commit")
    if not command:
        terminal.write(
            terminal.paint(
                "  ERROR  The pre-commit tool is not installed or isn't on PATH.", "31"
            )
        )
        terminal.write("  Install it: uv tool install pre-commit==4.7.0")
        return 1
    args = [command, "run", "--hook-stage", stage, "--verbose", "--color", "never"]
    if stage == "pre-push":
        args.append("--all-files")
    started = time.monotonic()
    done = threading.Event()
    progress = threading.Thread(
        target=terminal.progress,
        args=(
            done,
            "Formatting staged files"
            if stage == "pre-commit"
            else "Linting and typechecking frontend",
            started,
        ),
        daemon=True,
    )
    process = subprocess.Popen(
        args,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        text=True,
    )
    progress.start()
    try:
        output, _ = process.communicate()
    except KeyboardInterrupt:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        terminal.write("\n  Cancelled. No commit or push was completed.")
        return 130
    finally:
        done.set()
        progress.join()
    show_results(terminal, output, process.returncode, started, stage)
    # Never turn framework failure into success, including unstaged-file conflicts.
    return process.returncode


if __name__ == "__main__":
    raise SystemExit(main())
