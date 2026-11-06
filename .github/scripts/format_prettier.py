"""Use the frontend's pinned Prettier for web files, YAML and documentation."""

from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
if sys.argv[1:]:
    subprocess.run(
        [
            "pnpm",
            "--dir",
            str(root / "frontend"),
            "exec",
            "prettier",
            "--ignore-path",
            str(root / ".prettierignore"),
            "--write",
            "--",
            *[str(root / name) for name in sys.argv[1:]],
        ],
        cwd=root,
        check=True,
    )
