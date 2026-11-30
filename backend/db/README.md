# Application database

Meeting Momentum uses Amazon RDS for PostgreSQL. The schema targets PostgreSQL 14 or newer. Terraform defaults to PostgreSQL 16, and CI exercises the schema on PostgreSQL 16 and 18.

## What the schema stores

| Tables                                                   | Purpose                                                                                                                                                                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`, `meetings`, `meeting_participants`, `decisions` | Application profiles, meeting ownership and membership, schedules, notes, and decisions. Cognito manages credentials. `users.cognito_sub` ties a profile to the verified sign-in identity.                                 |
| `video_calls`, `uploaded_files`                          | On `main`, `video_calls` tracks Chime calls, capture jobs, and the finished recording. Each meeting can have one active call at a time. `uploaded_files` holds file metadata and S3 references for recordings and uploads. |
| `ai_results`, `action_item_drafts`                       | Transcript and summary results, review status, and suggested action items. The summary worker uses the approved transcript.                                                                                                |
| `action_items`, `reminders`                              | Assigned work, deadlines, progress, and reminder delivery status. The `overdue_action_items` view selects open or in-progress items whose deadline has passed.                                                             |

Ownership and membership checks run in the API. The database enforces foreign keys and uniqueness, including the link from an accepted draft to its assigned item. Accepting a suggestion happens in a transaction so a retry cannot create a second assignment for the same draft. See the [backend README](../README.md) for the access rules.

## Initialize or verify a deployment

The GitHub Actions **Terraform_apply** workflow invokes the schema initializer in the deployment's VPC. The checkbox **Verify existing tables instead of creating schema and sample data** selects one of two operations:

- **Fresh database (unchecked).** The initializer runs [schema.sql](schema.sql), then [seed.sql](seed.sql), then reads back the counts. Each SQL file has its own transaction. A fresh seed creates **5 profiles, 3 meetings, 15 participant rows, 3 decisions, and 5 action items**. The dates in the seed are relative to initialization. The profiles use placeholder Cognito subjects and cannot be used to sign in.
- **Existing, initialized database (checked).** The initializer checks [sample-data minimums](../VerifySeed.py) against the current rows. It does not change the schema or reload the seed. For example, a database created before video calling can pass the count check while missing `video_calls`. To keep that database, migrate its schema separately before enabling calls.

A second initialization of the same schema fails on existing tables. If a fresh run stops after the schema succeeds, inspect the error and the committed database state before retrying. The [workflow README](../../.github/README.md) covers selecting the correct environment and state.

## Verify the schema and sample data locally

Use an empty disposable database. With a local PostgreSQL server running, Python 3, and `createdb` and `psql` on your path, run the following from the repository root. Set `PGHOST`, `PGPORT`, and `PGUSER` first if your local server uses nondefault connection settings.

```sh
export PGDATABASE=meeting_momentum_test
createdb "$PGDATABASE" &&
  psql -X -v ON_ERROR_STOP=1 \
    -f backend/db/schema.sql \
    -f backend/db/schema.test.sql \
    -f backend/db/seed.sql &&
  python3 .github/scripts/check_seed.py
```

The schema test inserts temporary fixtures, checks constraints and the overdue view, and rolls back its rows. The seed is then committed. The final command prints counts from that same database and reports whether the seed meets the deployment checks. For the Lambda permission tests, see the [backend README](../README.md). The [PR workflow](../../.github/workflows/pr-checks.yml) runs both sets of checks against disposable databases.
