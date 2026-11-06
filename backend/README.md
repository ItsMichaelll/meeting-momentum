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

The handler provides authenticated meeting GET/POST operations. Setup uses a
separate initializer to create the schema and load sample records.

## Initialize appdb

The Terraform database module owns `app-db`, its private subnet group, and its
security group. Both Lambdas receive connection settings from that module.
RDS manages the password in Secrets Manager, so Setup no longer needs the
`TF_VAR_DB_USERNAME` and `TF_VAR_DB_PASSWORD` GitHub secrets.

`infra/moved.tf` preserves the database previously owned by the Lambda module.
The old duplicate `meeting-momentum-dev-db` is no longer configured; review the
Terraform plan before applying, because it will be deleted if present in state.

Setup invokes `momentum_initialize_schema` after apply. Fresh Setup executes the
packaged schema and seed, queries the resulting database counts, and fails if
required sample-data minimums are missing. The workflow log and job summary show
those counts, not hardcoded expected totals.

For an existing database, select the verification-only checkbox. This invokes
with `{"verify_only": true}` and reads counts without replaying table creation or
seed inserts. It does not migrate an old schema or add missing sample records.

`backend/VerifySeed.py` contains the shared SQL and minimum-count checks used by
Lambda and database CI. Run the credential-free Setup/reporting unit tests with:

```sh
python3 -m unittest discover -s backend/tests -v
```
