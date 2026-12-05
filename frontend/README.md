# Meeting Momentum Frontend

Meeting Momentum uses Next.js and React to build a static site. The browser signs users in with Amazon Cognito and calls the deployed API Gateway API for meeting data. For a walkthrough of the application, see the [User Guide](../docs/User%20Guide.md).

## Prerequisites

- Node.js 20.19 or later in the 20.x line, 22.13 or later in the 22.x line, or 24+. The frontend CI workflow uses Node 20.
- pnpm 12.9.1, the version pinned in `frontend/package.json`.
- A deployed Meeting Momentum environment for sign-in, meeting data, recordings, and calls.

## Configure sign-in and the API

1. To use an existing deployment, open its successful apply run in GitHub Actions. To deploy a branch, open **Actions → meeting momentum → Run workflow**, select the branch you want to preview, choose **Terraform_apply**, and select your GitHub environment. For a database that already has the current schema and sample data, check **Verify existing tables instead of creating schema and sample data**.
2. When the run completes, expand the **Terraform Apply** step and locate `user_pool_id`, `user_pool_client_id`, and `api_invoke_url` under **Outputs**.
3. Create `.env.local` inside the `frontend` directory. Copy the three output values from the same deployment. Keep the full API URL, including the stage and the trailing `/meetings` route.

```dotenv
NEXT_PUBLIC_COGNITO_USER_POOL_ID=<user_pool_id>
NEXT_PUBLIC_COGNITO_CLIENT_ID=<user_pool_client_id>
NEXT_PUBLIC_MEETINGS_API_URL=<api_invoke_url>
```

Restart the development server after creating or changing this file. The values are public browser configuration. On deployment, the workflow writes them to `/auth-config.json` so the static site can load its configuration at runtime.

If Terraform is initialized locally with the same backend, you can also retrieve the values from the repository root.

```bash
terraform -chdir=infra output -raw user_pool_id
terraform -chdir=infra output -raw user_pool_client_id
terraform -chdir=infra output -raw api_invoke_url
```

## Run locally

From the `frontend` directory, install the locked dependencies and start the development server.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). If Next.js chooses a different port, free port 3000 and restart before testing a recording upload. The media bucket allows uploads from the exact local origin `http://localhost:3000`. Changes update automatically. Press `Ctrl+C` to stop the server.

## Profiles and permissions

After signing in, open **Profile** to see your account details and save notification preferences. Confirm the notification address to receive deadline reminders. The API creates your database profile automatically. Signed-in users can create meetings and see meetings they own or participate in. Seeded sample profiles use placeholder Cognito subjects, so a new registration starts with its own meeting list.

## Meetings and action items

- **Meetings.** Choose **New meeting** to enter the title, schedule, agenda and participants. The owner is included automatically. Use search or the **List**, **Week** and **Month** views to find a meeting. Details use `/meetings/details/?id=<uuid>`. Keep the `id` query parameter when sharing a link.
- **Decisions and notes.** Owners can update the agenda and notes, add a decision, or choose **Edit decision** to revise it. Participants can read these entries. Each decision shows its author and timestamp and accepts up to 2,000 characters.
- **Action items.** Owners can assign tasks with due dates. Assignees can update their own progress notes, mark an item complete, or reopen it from **Action items**.

### Video calls and recordings

In meeting details, the owner can select **Start video call**. Participants can **Join video call** once it starts. To test microphone and camera access, use localhost for development or the deployment’s HTTPS CloudFront **Website** link, and allow the browser to use the devices. The application uses the same API configuration for Amazon Chime SDK calls. The owner can optionally record a call. Once processing finishes, the recording appears under **Recordings** and transcription starts.

Owners can also upload an existing MP4 up to 2 GB. Select **Completed** in **New meeting** to show the optional recording field, or open a completed meeting and select **Upload recording**. The file goes directly from the browser to the private media bucket. You can navigate within the app while it uploads. Keep the tab open until it finishes. If the upload fails after meeting creation, reopen the meeting and upload the file again.

### Transcripts and summaries

The meeting details page checks an active transcription every 15 seconds. Owners can **Check status**, retry a failed transcription, or choose **Edit transcript** to correct the text. **Approve transcript** makes it available for summary generation. Participants can read the transcript and its approval status.

Choose **Generate summary** to create a private draft from an approved transcript. The owner can edit the draft before choosing **Share with participants**, then turn suggested follow-ups into assigned action items. See the [User Guide](../docs/User%20Guide.md#share-a-meeting-summary) for the full review and sharing workflow.

## Frontend checks

Run these commands from `frontend`. The pull request workflow checks lint, TypeScript, and the static production build. The build writes the deployable site to `out/`.

```bash
pnpm lint
pnpm typecheck
pnpm build
```

To check formatting, run `pnpm format:check`. To run the standalone tests with Node 24+, use `node --test tests/*.test.mjs`. They exercise action-item rules, meeting edits, and recording uploads during meeting creation.
