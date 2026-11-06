import json, os, boto3, psycopg2   
from datetime import datetime

_conn = None

def _get_conn():
    global _conn
    if _conn is None or _conn.closed:
        secret = json.loads(
            boto3.client("secretsmanager")
            .get_secret_value(SecretId=os.environ["DB_SECRET_ARN"])["SecretString"]
        )
        _conn = psycopg2.connect(
            host=os.environ["DB_HOST"],
            port=os.environ["DB_PORT"],
            dbname=os.environ["DB_NAME"],
            user=secret["username"],
            password=secret["password"],
            connect_timeout=5,
        )
    return _conn

def response(status_code, data):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
        },
        "body": json.dumps(data),
    }

def get_meetings(event):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("claims", {})

    # Cognito user subject
    user_subject = claims.get("sub")

    if not user_subject:
        return response(401, {"message": "Sign in required."})

    with _get_conn() as connection:
        with connection.cursor() as cur:
            cur.execute("""
                SELECT m.id, m.title, m.starts_at, m.ends_at
                FROM meetings m
                JOIN users u ON u.cognito_sub = %s
                WHERE m.owner_id = u.id
                   OR EXISTS (
                       SELECT 1
                       FROM meeting_participants p
                       WHERE p.meeting_id = m.id
                         AND p.user_id = u.id
                   )
                ORDER BY m.starts_at DESC
            """, (user_subject,))

            meetings = [
                {
                    "id": str(row[0]),
                    "title": row[1],
                    "startsAt": row[2].isoformat(),
                    "endsAt": row[3].isoformat() if row[3] else None,
                }
                for row in cur.fetchall()
            ]

    return response(200, {"meetings": meetings})

def create_meeting(event):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("claims", {})
    user_subject = claims.get("sub")
    email = claims.get("email")

    if not user_subject or not email:
        return response(401, {"message": "Sign in required."})

    display_name = claims.get("name") or email
    data = json.loads(event["body"])

    with _get_conn() as connection:
        with connection.cursor() as cur:
            # Create the profile on first use; keep its ID on later requests, thankfully database already had place for this
            cur.execute("""
                INSERT INTO users (cognito_sub, display_name, email)
                VALUES (%s, %s, %s)
                ON CONFLICT (cognito_sub)
                DO UPDATE SET
                    display_name = EXCLUDED.display_name,
                    email = EXCLUDED.email
                RETURNING id
            """, (user_subject, display_name, email))
            owner_id = cur.fetchone()[0]

            cur.execute("""
                INSERT INTO meetings (owner_id, title, starts_at, ends_at)
                VALUES (%s, %s, %s, %s)
                RETURNING id, title, starts_at, ends_at
            """, (
                owner_id,
                data["title"],
                data["startsAt"],
                data.get("endsAt"),
            ))
            meeting = cur.fetchone()

            cur.execute("""
                INSERT INTO meeting_participants (meeting_id, user_id)
                VALUES (%s, %s)
            """, (meeting[0], owner_id))

    return response(201, {
        "meeting": {
            "id": str(meeting[0]),
            "title": meeting[1],
            "startsAt": meeting[2].isoformat(),
            "endsAt": meeting[3].isoformat() if meeting[3] else None,
        }
    })



def lambda_handler(event, context):
    if event["httpMethod"] == "POST":
        return create_meeting(event)

    if event.get("httpMethod") == "GET":
        return get_meetings(event)

    return response(405, {"message": "Method not allowed"})
