# Sprint 0 Ticket Drafts

Sprint goal: establish local development, deploy the static frontend, define the database schema, run the AI pipeline, and add automated checks and reproducible hosting.

These six cards use the team's ticket template. Point values are provisional estimates. Reference IDs below the titles are used for dependencies in this document.

## [Setup] Set up repository and local development (3)

Reference: S0-01

### Description

Create a shared starting point for the Next.js frontend, Python backend, and Terraform configuration.

### Acceptance Criteria

- Every team member can access the repository and open a pull request.
- The repository has clearly identified frontend, backend, and infrastructure directories.
- A minimal frontend runs locally and a sample Python handler can be invoked locally.
- The README lists runtime versions, installation commands, run commands, and required environment variables; example values contain no credentials.
- Another team member follows the README from a fresh checkout successfully.

### Prerequisites

- A team repository and someone with permission to configure access.

## [Frontend] Create and deploy the Next.js static site on S3 (3)

Reference: S0-02

### Description

Configure the Next.js frontend for static export, create its S3 hosting setup, and deploy the initial application shell.

### Acceptance Criteria

- The frontend builds as a static export without requiring a Next.js server at runtime.
- The exported files are deployed to S3 and the application loads from a documented website URL.
- The initial shell includes a home view and a sample meeting view; navigation, refresh, and direct links work, including a meeting ID supplied at runtime.
- Assets load correctly, and rebuilding and uploading a changed page updates the deployed site.
- The README includes the build/upload commands and hosting settings needed by the Terraform ticket.

### Prerequisites

- S0-01: frontend scaffold and local setup.
- AWS credentials with permission to create and configure the hosting resources.

## [Backend] Create the relational data model (3)

Reference: S0-03

### Description

Create the database schema for the required meeting, decision, action-item, and AI data using the team's selected RDS engine.

### Acceptance Criteria

- A checked-in schema diagram identifies tables, primary keys, foreign keys, and relationships.
- The model covers users, meetings and participants, notes, decisions, action items, AI results, and uploaded-file references, including the fields required by the writeup.
- The schema defines the Cognito user-ID mapping, action-item ownership/status/due dates, and AI processing/review states. AI drafts remain distinguishable from approved action items.
- A SQL schema script or initial migration creates the tables successfully in a development database using the selected engine.
- Sample inserts and a query demonstrate the relationships between a user, meeting, decision, and assigned action item.

### Prerequisites

- Project writeup and architecture v3.
- S0-01: repository structure.
- An agreed RDS engine and a development database using that engine.

## [AI] Test the MP4-to-transcript-to-Bedrock pipeline (5)

Reference: S0-04

### Description

Create a repeatable Python test script that uploads an MP4 to S3, retrieves its Amazon Transcribe transcript, and sends reviewed text to Amazon Bedrock for a summary and action-item drafts.

### Acceptance Criteria

- A permitted sample MP4 uploads to S3 and a Transcribe batch job reads it successfully.
- The script checks job status and retrieves the completed transcript, preserving available timestamps.
- A separate step lets the tester inspect/correct the transcript before explicitly sending approved text to Bedrock.
- Bedrock returns a summary and proposed action items; the input, prompt, model identifier, and output are saved for review.
- The team compares the output with the recording and records missing or invented details, including unknown owners or dates. Generated action items remain drafts.
- Failed jobs or service requests produce a readable error instead of continuing with missing results.
- The README documents credentials/configuration, commands, sample input, and expected output so another team member can repeat the pipeline.

### Prerequisites

- S0-01: Python development setup.
- A permitted sample recording and AWS credentials for S3, Transcribe, and an accessible Bedrock model.

## [CI/CD] Configure GitHub Actions checks (3)

Reference: S0-05

### Description

Create a GitHub Actions workflow that checks the frontend and Python code and builds the static frontend on pull requests.

### Acceptance Criteria

- Pull requests trigger a workflow that installs the project's frontend and Python dependencies.
- Frontend lint/type checks, Python lint checks, and the static-export build run successfully; existing automated tests run if present.
- A failing check causes the workflow to fail, and a successful run is linked from the ticket.
- The checks run without live AWS calls or cloud credentials.
- The README lists the equivalent local commands.

### Prerequisites

- S0-01: repository and runnable scaffold.
- S0-02: working static-export build configuration.
- Permission to run GitHub Actions in the repository.

## [Infrastructure] Configure S3 frontend hosting with Terraform (3)

Reference: S0-06

### Description

Put the S3 frontend hosting resources from S0-02 under Terraform management so the team can reproduce the environment.

### Acceptance Criteria

- Checked-in Terraform defines the frontend S3 bucket, website settings, and required access configuration from S0-02.
- The existing hosting resources are imported into Terraform state, or an agreed replacement is created without unexpectedly deleting the deployed site.
- Terraform validates and applies successfully; a subsequent plan shows no unintended changes.
- After uploading the frontend build, the deployed site and its routes still work, and Terraform outputs the website URL.
- The README documents environment inputs, state storage, provisioning, frontend upload, and teardown. Credentials and state files are excluded from Git.

### Prerequisites

- S0-01: repository infrastructure directory.
- S0-02: working S3-hosted frontend.
- Terraform installed and AWS credentials for the hosting resources.

## Suggested sequencing

- Complete S0-01 first; data-model planning can begin alongside it.
- Work on S0-02, S0-03, and S0-04 in parallel once the scaffold is available.
- Build S0-05 and S0-06 on the static export and hosting configuration from S0-02.
