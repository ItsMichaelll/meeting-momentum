# Meeting Momentum

Meeting Momentum is the **SWEN-514 Template 5 — Team Meeting and Action Hub** application. A meeting owner can invite participants, hold and record a video call, save decisions, and assign follow-up work. Participants see their meetings and assigned items, update their progress, and opt in to email reminders.

Owners can upload an MP4 from a completed meeting or record a call with the Amazon Chime SDK. Amazon Transcribe produces a transcript for the owner to review. Amazon Bedrock uses the approved transcript to draft a summary and suggest action items. The owner chooses what to share and which tasks to assign.

## Use or deploy the application

- **Use an existing deployment.** Open the **Website** link from the successful deployment run. The [user guide](docs/User%20Guide.md) covers registration, meetings, summaries, assignments, and reminders.
- **Deploy your own environment.** In GitHub, open **Actions → meeting momentum → Run workflow**, select `main`, choose **Terraform_apply**, and select your GitHub environment. For a fresh database, leave the verification checkbox unchecked so Setup creates the schema and loads sample data. The [workflow README](.github/README.md) documents environment settings, updates to an existing deployment, and Teardown.

The sample database profiles have no Cognito passwords. Register and sign in to create your own profile, then create a meeting or have its owner add you.

## Run the frontend locally

Use pnpm 12.9.1 and a supported Node.js version (20.19 or later in the 20.x line matches CI). To sign in and access meeting data, first configure `frontend/.env.local` with the Cognito and API Gateway outputs from the same deployment. See the [frontend README](frontend/README.md) for the exact values and variable names.

From the repository root:

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). Recording uploads require that exact local origin. The dev server serves the UI and uses the configured AWS backend for signed-in requests. Stop the server with `Ctrl+C`.

## Repository guide

| Location                                                         | What you'll find                                                                                                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Frontend](frontend/README.md)                                   | Next.js static frontend, local configuration, and frontend checks.                                                                                              |
| [Backend](backend/README.md)                                     | Python Lambda handlers, API contracts, permissions, and local backend tests.                                                                                    |
| [Database](backend/db/README.md)                                 | PostgreSQL schema, sample data, and verification against a disposable database.                                                                                 |
| [Infrastructure](infra/)                                         | Terraform for CloudFront and S3 hosting, Cognito, API Gateway, the private PostgreSQL database, and the services that process calls, recordings, and reminders. |
| [GitHub workflows and hooks](.github/README.md)                  | Pull request checks, local Git hooks, and the deployment workflow.                                                                                              |
| [Contribution workflow](docs/GitHub%20Development%20Workflow.md) | The team's conventions for branches, commits, and pull requests.                                                                                                |
