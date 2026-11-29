# Meeting Momentum Frontend

The Next.js frontend for Meeting Momentum.

## Prerequisites

- Node.js 20.9 or newer
- pnpm 12.9.1

## Configure sign-in

1. Run the Terraform apply workflow for your GitHub environment. In the completed run, open **Terraform Apply** and find `user_pool_id`, `user_pool_client_id`, and `api_invoke_url` under **Outputs**.
2. Create a file named `.env.local` inside the `frontend` directory. Copy the output values into it:

```dotenv
NEXT_PUBLIC_COGNITO_USER_POOL_ID=<user_pool_id>
NEXT_PUBLIC_COGNITO_CLIENT_ID=<user_pool_client_id>
NEXT_PUBLIC_MEETINGS_API_URL=<api_invoke_url>
```

Restart the development server after creating or changing this file.

If Terraform is initialized locally with the same backend, you can also retrieve the IDs from the repository root:

```bash
terraform -chdir=infra output -raw user_pool_id
terraform -chdir=infra output -raw user_pool_client_id
terraform -chdir=infra output -raw api_invoke_url
```

## Run locally

From this `frontend` directory:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), or the local URL printed in the terminal if port 3000 is in use. Changes update automatically. Press `Ctrl+C` to stop the server.

## Profiles and permissions

The API must be deployed with the profile/permission routes for this branch.
The three environment values above are unchanged. On an existing database, use
the workflow's **Verify existing tables** option rather than initializing it again.

After signing in, open **Profile** to see your account details and save
notification preferences. Your database profile is created automatically. Any
signed-in user can create a meeting and manage that meeting; lists show only
meetings they own or have joined. No admin role selection is needed.

Sample profiles use placeholder Cognito subjects. A new registration will start
with an empty meeting list rather than inherit the sample users' records.

## Meetings

Select **New meeting** to enter its title, dates, description, agenda, status and
participants. The owner is included automatically. Select a meeting card to open
its details; owners can use **Edit meeting** and **Save notes**, while participants
see a read-only view. Existing decisions and action items appear on the same page.

## Decisions

Owners can record the decisions made in a meeting under **Decisions** on its details page. Enter the decision and select **Add decision**, or select **Edit** beside a decision to change its text. Each decision shows who recorded it and when, plus Edited with the time once it has been changed. A decision can be up to 2000 characters and cannot be empty. Participants see the same list read-only. Decisions are saved with the meeting, so they are still there after a refresh or signing in again, and deleting a meeting also deletes them.

Only the meeting's owner can add or edit decisions; the API enforces this and rejects empty text, so it is not just hidden in the page

### Recordings

Owners can attach an MP4 recording up to 2 GB. In **New meeting**, select
**Completed** to show the optional **Recording** field. The upload starts
after the meeting is created. Owners can also select **Upload recording** on an
existing meeting's details page. The file goes straight from the browser to
the private media bucket. A progress bar tracks the upload while you use the
app. Keep the browser tab open until it finishes. Participants
see the uploaded recordings list. If the upload fails after a meeting is
created, the meeting is kept and the recording can be uploaded again from its
details page. Deleting a meeting also deletes its recordings.

Uploads from `pnpm dev` work only on `http://localhost:3000`, the one local
origin the bucket allows.

### Transcripts

Each uploaded recording is transcribed automatically by Amazon Transcribe. The
recording shows **Transcribing…** and the page checks for the result every 15
seconds; a few minutes is typical. If it seems stuck, the owner can select
**Check status** to ask Amazon Transcribe directly; this never starts a second
job. A failed job shows its reason, and the owner can select **Retry
transcription**.

Open **Transcript** under a recording to read it. Owners can correct the text,
**Save changes**, and **Approve** it. Changing an approved transcript clears the
approval until it is approved again. Participants see the current text and
whether it has been approved.

Details use `/meetings/details/?id=<uuid>` so direct links and refresh work on the
S3 static site. Keep the `id` query parameter when sharing a link.

Deploy this branch's backend before testing the extended forms against AWS; the
previous API does not accept the new creation/participant fields. Environment
values are unchanged, and no schema migration is needed.
