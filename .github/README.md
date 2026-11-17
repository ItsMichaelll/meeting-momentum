# Checks and deployment

## Local formatting and hooks

Install Python 3.10+, Perl, Terraform, pnpm, and the frontend dependencies first. The shared hooks
work independently of your editor:

```sh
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

Database jobs create an isolated PostgreSQL 16/18 database, run constraints, load
seed data, and query the required sample-data minimums. API tests use a separate
fixture schema to verify profile identity, meeting permissions and assignee updates.
Setup behavior is also unit-tested without AWS credentials.

Frontend install, lint, typecheck, and build have separate results. Lint/type
errors are annotated on source files; a failed check does not prevent the other
checks from running. The job summary includes failing output and reproduction
commands. Full logs and ESLint JSON are in the `frontend-diagnostics` artifact.
A final reporting step fails the job if any check failed.

Terraform remains check-only: CI prints the formatting diff and fix command,
continues to validation, and then fails if formatting needs correction. A mocked
provider test also checks that every application route requires Cognito and has
CORS preflight configured; it does not call AWS.

## Setup / teardown

Runs targeting the same GitHub environment are serialized and never automatically
cancelled. Provider, dependency, and build caches avoid repeated downloads/work;
apply uses the saved plan rather than planning twice. Saved plans and Terraform
state are never uploaded as diagnostic artifacts.

Fresh Setup initializes tables and seed data, then queries and verifies counts.
For an existing database, choose the verification-only checkbox. This reads counts
without replaying CREATE/INSERT scripts, and fails if required tables/data are
missing. Counts are printed in the initialization log and job summary.

These changes reduce workflow overhead. They do not remove AWS's asynchronous
RDS provisioning or Lambda VPC interface cleanup. The execution role must remain
available until network cleanup finishes; do not remove that dependency, force
network-interface deletion, or start overlapping apply/destroy runs.
