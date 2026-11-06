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

def lambda_handler(event, context):
    with _get_conn().cursor() as cur:
        cur.execute("SELECT now()")
        return {"time": str(cur.fetchone()[0])}