"""Verify seed counts against the local/CI database selected by PG* variables."""

import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from VerifySeed import SEED_COUNTS_SQL, validate_counts

result = subprocess.run(
    [
        "psql",
        "-X",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        f"SELECT row_to_json(counts) FROM ({SEED_COUNTS_SQL}) AS counts",
    ],
    check=True,
    capture_output=True,
    text=True,
)
counts = json.loads(result.stdout)
validate_counts(counts)
print(json.dumps(counts, indent=2))
print("PASS: database sample-data minimums verified.")
