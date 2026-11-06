# Database schema

PostgreSQL 14+. `schema.sql` creates the nine application tables, their constraints
and indexes, the `updated_at` triggers, and the `overdue_action_items` view.
Cognito manages credentials; `users.cognito_sub` links the application profile.
Recordings and documents use `uploaded_files`; transcripts and summaries use
`ai_results`. AI suggestions remain in `action_item_drafts` until reviewed.

## Initialize an empty database

From the repository root, with `DATABASE_URL` set privately:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/schema.sql
```

Run this initial schema once through a migration runner. It intentionally fails
if tables already exist. To upgrade an existing database, write an explicit
migration; do not drop tables or rely on `IF NOT EXISTS` to update definitions.
The Setup workflow now invokes `momentum_initialize_schema` to apply this schema
to a fresh `appdb`. It deliberately fails if tables already exist. Sample data
is not loaded yet.

## Validate locally

Use an isolated test database. After loading `schema.sql`, run:

```sh
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/schema.test.sql
```

The test inserts synthetic fixtures, checks constraints, and rolls back its data.

Pull requests to `main` run the schema checks against disposable PostgreSQL 16
and 18 services in `.github/workflows/pr-checks.yml`. These checks need no AWS
secrets and do not deploy or initialize the application database.

## Backend integration

- Derive the current user from verified Cognito claims and upsert by subject.
- Check meeting ownership/membership on every request; FKs are not authorization.
- Create a meeting and its participant rows, including its owner, in one transaction.
- Summaries must use approved transcript text or saved notes; snapshot the input.
- Accept AI drafts in one transaction: validate source/caller/assignee/deadline,
  mark the draft accepted, and insert the reviewed action item. The database
  prevents duplicate draft conversion but does not enforce source approval.
- Reconcile reminders when an item is reassigned, rescheduled, completed or cancelled.
- Map SQL names to the frontend contract, including `starts_at` to `startsAt`.
  Action completion status is `completed`; set/clear `completed_at` with that state.
