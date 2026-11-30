"""Prepare Python 3.12 / Linux x86_64 files for Terraform to zip."""

from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def main():
    backend = Path(__file__).resolve().parent
    package = backend / ".lambda-package"

    # Build from scratch so old dependencies cannot remain in the ZIP.
    with tempfile.TemporaryDirectory() as staging:
        subprocess.run(
            [
                sys.executable,
                "-m",
                "pip",
                "install",
                "--platform",
                "manylinux2014_x86_64",
                "--implementation",
                "cp",
                "--python-version",
                "3.12",
                "--abi",
                "cp312",
                "--only-binary=:all:",
                "--no-compile",
                "--target",
                staging,
                "--requirement",
                str(backend / "requirements.txt"),
            ],
            check=True,
        )
        shutil.copy2(backend / "Handler.py", Path(staging) / "Handler.py")
        shutil.copy2(backend / "BedrockJobs.py", Path(staging) / "BedrockJobs.py")
        shutil.copy2(backend / "InitSchema.py", Path(staging) / "InitSchema.py")
        shutil.copy2(backend / "VerifySeed.py", Path(staging) / "VerifySeed.py")
        shutil.copy2(
            backend / "TranscribeEvents.py", Path(staging) / "TranscribeEvents.py"
        )
        shutil.copy2(backend / "Reminders.py", Path(staging) / "Reminders.py")
        shutil.copy2(backend / "VideoEvents.py", Path(staging) / "VideoEvents.py")
        shutil.copy2(backend / "db" / "schema.sql", Path(staging) / "schema.sql")
        shutil.copy2(backend / "db" / "seed.sql", Path(staging) / "seed.sql")

        # Only this generated directory is replaced; source files are untouched.
        if package.exists():
            shutil.rmtree(package)
        shutil.copytree(staging, package)

    print(f"Lambda package ready: {package}")


if __name__ == "__main__":
    main()
