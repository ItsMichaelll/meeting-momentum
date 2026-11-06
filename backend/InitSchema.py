"""Create application tables once in a fresh database."""

from pathlib import Path

from Handler import _get_conn


def lambda_handler(event, context):
    schema = Path(__file__).with_name("schema.sql").read_text()
    connection = _get_conn()
    try:
        # schema.sql contains its own BEGIN and COMMIT.
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute(schema)
    finally:
        # Closing also rolls back an unfinished transaction if SQL failed.
        connection.close()

    return {"success": True, "message": "Database schema initialized."}
