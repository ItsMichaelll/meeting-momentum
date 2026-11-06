# Lambda package

From the repository root, build the dependencies before running Terraform:

```sh
python3 backend/build_lambda.py
```

This creates `backend/.lambda-package` with `Handler.py` and the PostgreSQL
driver. Terraform zips that directory with the handler at the ZIP root. The
package targets Python 3.12 on Linux x86_64, including when built on a Mac.
`boto3` is supplied by the Lambda Python runtime.

The Setup workflow builds the package automatically before Terraform runs and
checks that the driver imports on its Linux runner. Generated files are ignored
by Git. Rebuild whenever the handler or requirements change.

The handler currently tests connectivity using `SELECT now()`; packaging it
does not initialize tables or implement the meeting API.

## Initialize appdb

Setup invokes the separate `momentum_initialize_schema` Lambda after Terraform
apply. It uses the same database connection settings and private network as the
meeting Lambda, and executes the packaged `db/schema.sql` against `appdb`.
Setup checks the invocation result and stops if initialization fails.

This is intentionally a one-time initializer for an empty database. Running
Setup again against initialized tables fails; no migration tracking or table
existence checks are implemented yet. It creates tables, constraints, indexes,
triggers, and the overdue view, but does not insert sample records.
