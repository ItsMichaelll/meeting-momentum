"""Enable the shared presentation wrappers for this clone, preserving other setups."""

from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parents[2]
if not shutil.which("pre-commit"):
    raise SystemExit("Install the runner first: uv tool install pre-commit==4.7.0")
existing = subprocess.run(
    ["git", "config", "--get", "core.hooksPath"],
    cwd=root,
    capture_output=True,
    text=True,
)
if existing.returncode not in (0, 1):
    raise SystemExit("Could not inspect core.hooksPath; no settings changed.")
if existing.stdout.strip() not in ("", ".githooks"):
    raise SystemExit(
        "An existing core.hooksPath is configured. No settings changed; reconcile that hook setup first."
    )
if not existing.stdout.strip():
    for name in ("pre-commit", "pre-push"):
        raw = subprocess.check_output(
            ["git", "rev-parse", "--git-path", "hooks/" + name], cwd=root, text=True
        ).strip()
        path = Path(raw)
        if not path.is_absolute():
            path = root / path
        if path.exists():
            raise SystemExit(
                f"Existing {name} hook found. No settings changed. If installed with pre-commit, uninstall its old hook before switching wrappers."
            )
for name in ("pre-commit", "pre-push"):
    path = root / ".githooks" / name
    path.chmod(path.stat().st_mode | 0o111)
subprocess.run(
    ["git", "config", "--local", "core.hooksPath", ".githooks"], cwd=root, check=True
)
print("Shared pre-commit and pre-push hooks enabled for this clone.")
