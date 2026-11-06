"""Initialize a fresh database, or verify an existing database without modifying it."""

from pathlib import Path

from Handler import _get_conn
from VerifySeed import read_counts


def lambda_handler(event, context):
    verify_only = event.get("verify_only", False)
    if type(verify_only) is not bool:
        raise ValueError("verify_only must be a boolean")

    connection = _get_conn()
    try:
        # Schema and seed each contain their own transaction. Verification reads
        # committed rows; it never treats the SQL script's presence as evidence.
        connection.autocommit = True
        with connection.cursor() as cursor:
            if not verify_only:
                cursor.execute(Path(__file__).with_name("schema.sql").read_text())
                cursor.execute(Path(__file__).with_name("seed.sql").read_text())
            counts = read_counts(cursor)
    finally:
        connection.close()

    return {
        "success": True,
        "message": (
            "Existing database verified; no schema or seed changes made."
            if verify_only
            else "Database schema initialized and sample data verified."
        ),
        "counts": counts,
    }
