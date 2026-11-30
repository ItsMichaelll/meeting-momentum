# Checks and deployment

Start with the [project README](../README.md) for a project overview or the [user guide](../docs/User%20Guide.md) for the meeting workflows. Contributors use **PR checks** to validate changes and **meeting momentum** to deploy or remove the AWS application.

## Local formatting and hooks

Use Python 3.10+, uv, Perl, Terraform, and the [frontend's Node.js and pnpm versions](../frontend/README.md#prerequisites). From the repository root, install the frontend dependencies and enable the hooks for this clone.

```sh
pnpm --dir frontend install --frozen-lockfile
uv tool install pre-commit==4.7.0
python3 .github/scripts/install_hooks.py
```

The installer enables `.githooks` for this clone only. It refuses to overwrite
existing hooks or an existing custom hooks path. If you previously ran
`pre-commit install`, uninstall those generated hooks first with
`pre-commit uninstall --hook-type pre-commit --hook-type pre-push`.

The wrappers invoke the stages defined in `.pre-commit-config.yaml`:

- Before commit: `terraform fmt` formats Terraform, Ruff formats Python,
  Prettier formats web code, JSON, YAML and Markdown, and pgFormatter formats
  PostgreSQL SQL (including our psql test scripts). If files change,
  review and stage the formatting, then commit again. Unstaged edits are protected
  by the pre-commit framework; hooks never make commits or pushes for you.
- Before push: frontend lint and typecheck must pass. A failure blocks the push
  without deleting your local commits.

Output uses PASS, FIXED, SKIP and ERROR statuses with elapsed times. FIXED means
formatting changed files successfully; the commit still pauses for review and
re-staging. Actual formatter failures remain ERROR, even if some files changed.
If unstaged edits conflict with automatic fixes, REVIEW explains that the fixes
were rolled back. Framework exit codes and protection for unstaged changes remain
intact; the wrapper never stages files or rewrites commits.

Terminals show a live progress indicator and color; redirected output is plain
text. Set NO_COLOR to disable colors, or FORCE_COLOR=1 to force them in captured
output. No global Git settings are changed.

Ruff and pgFormatter are version-pinned and downloaded into isolated environments
by pre-commit on first use; they do not need separate global installations. First
use requires internet access. Generated output and the pnpm lockfile are excluded
from Prettier. SQL formatting preserves redundant parentheses and ignores personal
pgFormatter settings for consistent results.

Each teammate enables hooks once per clone. GitHub PR checks remain the shared
safeguard if hooks are not installed or are bypassed. Optional editor settings
and EditorConfig support formatting while editing; neither is needed for hooks.

Manual commands:

```sh
terraform -chdir=infra fmt -recursive
pnpm --dir frontend format
pnpm --dir frontend lint
pnpm --dir frontend typecheck
pre-commit run --all-files --hook-stage pre-commit
```

## PR checks

The [PR checks workflow](workflows/pr-checks.yml) runs on pull requests targeting `main` and supports manual runs. A newer run on the same ref can cancel one already in progress.

Database jobs test PostgreSQL 16 and 18 independently. Each job creates the schema, checks constraints, loads seed data, runs the backend test suite, and queries the sample-data minimums. The tests exercise profile identity, meeting permissions, assignee updates, Chime call access and recording events, and the database initializer. They use a disposable database and mock AWS calls.

After a successful frontend install, lint, typecheck, and static build report independently. Lint and type errors can produce source annotations. The job summary includes failing output and reproduction commands. The reporting step fails the job if a check failed. The `frontend-diagnostics` artifact retains the available logs and ESLint JSON for seven days.

Terraform CI checks formatting, initializes with the remote backend disabled, validates the configuration, and runs a mocked provider test for required API routes, Cognito authorization, and CORS preflight. Formatting errors print the diff and fix command and fail the job after the other checks.

## Deploy or remove an AWS environment

### Configure the GitHub environment

The [deployment workflow](workflows/main.yml) requires permission to run Actions, AWS access for the intended deployment, and an existing S3 Terraform state location. Set these values under **Settings → Environments** for the GitHub environment you will select.

- **Variables** — `AWS_REGION` and `TF_STATE_BUCKET`.
- **Secrets** — `TF_STATE_KEY` (the full state-object key), `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`.

Use the same AWS account, region, state bucket, and key for the lifetime of a deployment. The GitHub environment selects credentials and controls concurrency. Several AWS resources have fixed names, including the `app-db` RDS instance. A second environment pointing at the same account and region can therefore collide with the first. The deployment identity needs access to the state object and its S3 lock file, permission to provision the stack, and permission to look up or create the Chime SDK media pipelines service-linked role.

### Run Setup

1. Open **Actions → meeting momentum → Run workflow**. Select the release branch (normally `main`), choose **Terraform_apply** for **Terraform action**, and choose **Environment to use**.
2. For a fresh database, leave **Verify existing tables instead of creating schema and sample data** unchecked. Setup runs [schema.sql](../backend/db/schema.sql) and [seed.sql](../backend/db/seed.sql). For an existing database already on this release’s schema, check the box. Verification reads sample-data counts. A database that predates video calling needs a separate schema migration, including the `video_calls` table, before this release can use it. The count check can succeed on the older schema.
3. Wait for **Terraform Apply**, **Initialize or verify database sample data**, and **Deploy frontend** to succeed. The job summary shows **Verified database sample data** and the HTTPS CloudFront link under **Website**. The frontend deployment writes `auth-config.json` with the Cognito and API outputs and syncs the static site to S3. Open **Website** to use the deployed application.

### Run Teardown

Select the same branch and GitHub environment and choose **Terraform_destroy**. Verify the account and state key before starting. Destroy automatically approves removal of the stack, including the CloudFront distribution, Cognito pool and accounts, database, and application buckets and their contents. RDS skips the final snapshot. The schema checkbox applies only to Setup.

Wait for **Terraform Destroy** to succeed and check its resource count in the log. The existing Terraform state bucket and the account-wide Chime recording service-linked role remain available for future deployments. To create a fresh stack again, run Setup with the schema checkbox unchecked.

### Job timing and caches

The deployment job has a 45-minute limit. Deployments targeting the same GitHub environment run one at a time, and a new run lets the active run finish. Terraform waits up to five minutes to acquire the state lock. Apply uses its saved plan. Both actions cache Terraform providers, pip downloads, and the Linux Lambda package. Apply also caches the pnpm store and the Next.js build cache. The plan stays on the runner and Terraform state stays in the configured backend.

The **Infrastructure timing** summary points to the apply or destroy logs for per-resource waits. RDS provisioning and cleanup of Lambda-managed network interfaces can take several minutes. Leave the Lambda execution role available while networking cleanup finishes and allow the active run to complete.
