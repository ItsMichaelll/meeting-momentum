"""Create application tables and sample records once in a fresh database."""

from pathlib import Path

from Handler import _get_conn


def lambda_handler(event, context):
    schema = Path(__file__).with_name("schema.sql").read_text()
    seed = Path(__file__).with_name("seed.sql").read_text()
    connection = _get_conn()
    try:
        # Both SQL files contain their own BEGIN and COMMIT.
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute(schema)
            cursor.execute(seed)
    finally:
        # Closing also rolls back an unfinished transaction if SQL failed.
        connection.close()

    return {"success": True, "message": "Database schema initialized and sample data loaded."}
