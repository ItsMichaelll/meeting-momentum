import json, os, boto3, psycopg2   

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



def lambda_handler(event, context):
    if event["httpMethod"] == "POST":
        return create_meeting(event)

    if event.get("httpMethod") == "GET":
        return get_meetings(event)

    return response(405, {"message": "Method not allowed"})
