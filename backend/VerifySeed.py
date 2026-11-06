"""Database-derived checkpoint evidence shared by Lambda and local/CI checks."""

SEED_COUNTS_SQL = """
SELECT
    (SELECT count(*) FROM users) AS users,
    (SELECT count(*) FROM users WHERE user_type = 'meeting_owner') AS owners,
    (SELECT count(*) FROM users WHERE user_type = 'team_member') AS members,
    (SELECT count(*) FROM meetings) AS meetings,
    (SELECT count(*) FROM meeting_participants) AS participants,
    (SELECT count(*) FROM decisions) AS decisions,
    (SELECT count(*) FROM action_items) AS action_items,
    (SELECT count(*) FROM action_items
        WHERE status IN ('open', 'in_progress') AND due_at >= now()) AS upcoming_items,
    (SELECT count(*) FROM action_items
        WHERE status IN ('open', 'in_progress') AND due_at < now()) AS overdue_items,
    (SELECT count(*) FROM action_items WHERE status = 'completed') AS completed_items
"""

MINIMUM_COUNTS = {
    "users": 4,
    "owners": 1,
    "members": 3,
    "meetings": 3,
    "decisions": 3,
    "action_items": 5,
}


def validate_counts(counts):
    """Fail Setup when the actual database does not meet sample-data minimums."""
    problems = []
    for name, minimum in MINIMUM_COUNTS.items():
        actual = counts.get(name)
        if type(actual) is not int or actual < minimum:
            problems.append(f"{name}: expected at least {minimum}, got {actual}")
    if counts.get("upcoming_items", 0) + counts.get("overdue_items", 0) < 1:
        problems.append("expected at least one upcoming or overdue open action item")
    if problems:
        raise ValueError("Sample-data verification failed: " + "; ".join(problems))


def read_counts(cursor):
    cursor.execute(SEED_COUNTS_SQL)
    counts = dict(zip((column[0] for column in cursor.description), cursor.fetchone()))
    validate_counts(counts)
    return counts
