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

The handler provides authenticated profile, meeting, participant and action-item
operations. Setup uses a separate initializer to create the schema and load sample
records.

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

## Profiles and access rules

Every protected request creates or reuses the profile matching the **verified
Cognito `sub`** forwarded by API Gateway. Name and sign-in email come from that
identity. No manual profile insert or admin account is needed.

New profiles start as `team_member`. Any signed-in user may create a meeting;
creation makes them its owner and updates their profile label to `meeting_owner`.
That label never authorizes access to other meetings. Ownership comes from the
specific meeting's `owner_id`, and the owner remains a participant.

- Owners and participants can read a meeting's details, notes, decisions and items.
- Only that meeting's owner can edit its fields or add/remove participants.
- Only an item's assignee can update its progress or complete/reopen it. The
  meeting owner can read these updates but cannot submit them for the assignee.
- Meeting lists include only owned/joined meetings. The action-item API includes
  only assigned items and items belonging to the caller's own meetings.
- Unknown and inaccessible records both return `404`. A participant attempting an
  owner-only operation receives `403`. Invalid input returns `400`.

The frontend's `/profile/` page displays identity and user type, saves
notification preferences, and shows whether the notification email still needs
to be confirmed (see [Deadline reminders](#deadline-reminders)).

### API contract

Paths below are relative to the API Gateway stage (`/prod` by default). All
application methods require an ID token in `X-Auth-Token`; CORS `OPTIONS` is public.
The existing `api_invoke_url` still ends with `/meetings`, and the frontend derives
sibling routes from it. No new environment values are required.

- `GET /profile` → `{ profile: { id, displayName, email, userType,
notificationEmail, notificationsEnabled, notificationStatus,
reminderLeadMinutes } }`. `notificationStatus` is `off`, `pending` (the
  confirmation email hasn't been confirmed), `confirmed`, `unsubscribed`, or
  `unknown` (SNS couldn't be asked).
- `PATCH /profile` accepts only `notificationEmail` (string or `null`) and
  `notificationsEnabled` (boolean). There is no caller-selected profile ID.
  Turning reminders on, or changing the address, subscribes it to SNS (AWS
  emails a confirmation link); saving again while unconfirmed resends it.
  Turning reminders off unsubscribes and cancels scheduled reminders. Returns
  `503` if SNS can't be reached, and nothing is saved.
- `GET /users` → `{ users: [{ id, displayName }], currentUserId }` for participant selection.
  It does not expose other users' emails, preferences or Cognito subjects.
- `GET /meetings` → `{ meetings: [{ id, title, startsAt, endsAt, ownerId,
canManage }] }`.
- `POST /meetings` accepts `title`, `startsAt`, optional `endsAt`, `description`,
  `agenda`, `status`, and `participantIds`. The owner always comes from the verified
  identity, is included automatically, and cannot be removed. Returns full
  `{ meeting }` details with `201`. Defaults preserve the original minimal request.
- `GET /meetings/{meetingId}` → `{ meeting }`, including information,
  `ownerName`, `participants`, `decisions`, `actionItems`, and `canManage`.
  Action items include `assigneeName`.
- `DELETE /meetings/{meetingId}` permanently deletes the meeting and its linked
  database records, and removes its recordings and transcript files from S3.
  Deletion is resumable: the meeting is first marked as deleting (`deleting:
true`; edits, participant changes, uploads, transcript actions and action-item
  updates then return `409`), and each stored file is removed from S3 together
  with its row. If storage fails partway, the call returns `503` and calling
  `DELETE` again resumes. Only its owner can delete it; user profiles and other
  meetings are retained. It returns `409` while a transcription is still running
  (the API asks Transcribe for the job's status first, so a missed completion
  event never blocks deletion). Scheduled reminders are cancelled and their
  schedules deleted first; if one can't be removed, the call returns `503`
  and can be retried.
- `POST /meetings/{meetingId}/recordings` (owner only) accepts `{ fileName,
contentType: "video/mp4", sizeBytes }` for an `.mp4` up to 2 GB and returns
  `201 { recordingId, upload: { url, fields } }`. The browser posts the file
  directly to the private media bucket with those form fields within 15 minutes;
  S3 rejects any other content type or size.
- `PATCH /meetings/{meetingId}/recordings/{recordingId}` (owner only) confirms the
  object exists in S3, marks it uploaded and returns full `{ meeting }` details.
  Returns `409` if the file has not arrived yet. Meeting details include
  `recordings: [{ id, fileName, sizeBytes, uploadedByName, uploadedAt, transcript }]`,
  listing confirmed uploads only.
- The first confirmation also starts an Amazon Transcribe job (en-US, speaker
  labels, the project's custom vocabulary). Output JSON goes to the transcribe
  bucket. EventBridge sends the job's completion or failure to the
  `momentum_transcription_events` Lambda (`TranscribeEvents.py`), which saves
  readable text such as `[00:01:05] Speaker 2: …`. Repeated events are ignored.
  Each attempt's job name and output location are saved before the job starts,
  so a lost start response is checked by name later instead of starting a
  second, paid job.
  `transcript` is the newest attempt: `{ id, status, errorMessage, text, edited,
reviewStatus, reviewedByName, reviewedAt }`, or `null` before one starts.
- `POST /meetings/{meetingId}/recordings/{recordingId}/transcripts` (owner only)
  starts a job when none exists or the last one failed. If the newest attempt is
  still queued or processing, the API asks Transcribe for its status first: a
  finished job's result is saved without starting another, a job AWS never
  received is marked failed and a new one starts, and a running job returns
  `409`. A finished transcript also returns `409`.
- `PATCH /meetings/{meetingId}/transcripts/{transcriptId}` (owner only) accepts
  `{ text, approved }` for a finished transcript. The original Transcribe text
  is kept in `result_text`; edits go to `reviewed_text`. `approved: true` records
  the reviewer and time; saving with `approved: false` clears any earlier
  approval, so only reviewed text is ever marked approved.
- `POST /meetings/{meetingId}/summaries` (owner only) accepts `{ transcriptId }`
  for an approved transcript from the same meeting. It queues a Bedrock job
  using the approved text. The meeting details response includes the job status,
  summary, and proposed action items as they become available.
- `PATCH /meetings/{meetingId}/summaries/{summaryId}` (owner only) accepts
  `{ text, approved }`. The original summary and the owner's revision are stored
  separately. Participants see the approved summary.
- `PATCH /meetings/{meetingId}/action-item-drafts/{draftId}` (owner only) accepts
  `{ reviewStatus: "rejected" }` or `{ reviewStatus: "accepted", description,
assigneeId, dueAt }`. After summary approval, accepting a draft adds one
  normal action item with the confirmed details. Retrying cannot add a duplicate.
- `PATCH /meetings/{meetingId}` accepts `title`, `description`, `agenda`, `notes`,
  `startsAt`, `endsAt`, `participantIds`, and `status` (`scheduled`, `completed`,
  `cancelled`). A supplied participant list replaces membership atomically with
  the field edits, deduplicates IDs, and retains the owner. Omitting the list
  preserves membership. Notes-only updates preserve other fields. Returns full
  `{ meeting }` details.
- `POST /meetings/{meetingId}/participants` accepts `{ userId }`. Adding an
  existing participant succeeds without creating a duplicate.
- `DELETE /meetings/{meetingId}/participants/{userId}` removes membership.
  The owner cannot be removed. Removing membership does not remove independently
  assigned action items or the assignee's right to update those items.
- `POST /meetings/{meetingId}/action-items` (owner only) accepts
  `{ description, assigneeId, dueAt }` and returns `201` with full `{ meeting }`
  details. The assignee must be the owner or a participant of that meeting.
- `GET /action-items` → `{ actionItems }`: items assigned to you plus every item
  in meetings you own, ordered by due date. Each item includes `meetingTitle`,
  `meetingStartsAt`, `assigneeName`, `createdByName`, `createdAt`, `updatedAt`,
  `completedAt`, and the flags `assignedToMe`, `createdByMe`,
  `canUpdateProgress` and `canManage`. Meeting details return the same shape.
- `PATCH /action-items/{itemId}` returns `{ actionItem }`. The assignee may send
  `progressNotes` and `status` (`open`, `in_progress`, `completed`). The meeting
  owner may send `description`, `assigneeId` (another participant) and `dueAt`,
  cancel with `status: "cancelled"`, and restore a cancelled item with
  `status: "open"`. Only the assignee reports progress, and a cancelled item is
  read-only for them. Completion time is maintained by the API.
- Action items also include the newest reminder for the signed-in assignee only:
  `reminderStatus`, `reminderScheduledFor`, `reminderSentAt`, `reminderError`
  (all `null` for anyone else).

Timestamps must include a timezone, for example `2026-12-01T10:00:00Z`.
Client-supplied identity, ownership, role and completion-time fields are rejected.

The current seed uses **placeholder** Cognito subjects, not sign-in accounts. Real
accounts will not automatically inherit those sample records. If a seed provides
real subjects, matching profiles retain their seeded IDs, memberships and type.
Email matching is deliberately not used to claim another profile.

## Deadline reminders

Assignees who turn on reminders in their profile get one email per open action
item before it is due.

**When.** `REMINDER_LEAD_MINUTES` before the due time: 24 hours by default,
set with the Terraform variable `reminder_lead_minutes`. If that moment has
already passed but the item isn't due yet, for example an item created due in
3 hours, the reminder goes out about one minute after the item is saved. Items
already past due get no reminder.

**Timezone.** Due times are stored as absolute instants. Schedules are created
with `ScheduleExpressionTimezone = "UTC"`, and the email states the due time in
UTC (for example `Due: Fri, Jan 09, 2030 at 20:30 UTC`), so it is the same
wherever the recipient is. The web app shows times in the browser's timezone.

**How it works.**

1. Creating an item, or changing its due date, assignee or status, calls
   `_sync_reminder`. It makes one `reminders` row and one one-time EventBridge
   Scheduler schedule (`at(...)`, group `meeting-momentum-<env>-reminders`,
   deleted after it runs) for the current assignee. A reminder for the wrong
   person or time is cancelled and its schedule deleted. Completing or
   cancelling an item, turning reminders off, or deleting the meeting cancels
   it. Description and progress-note edits leave it alone.
2. The schedule invokes the `momentum_reminders` Lambda (`Reminders.py`) with
   `{ "reminderId" }`. It re-checks the row, the item and the recipient's
   preferences, and does nothing if the reminder was already handled.
3. It publishes to the `meeting-momentum-<env>-reminders` SNS topic with a
   `recipientId` message attribute. Every email subscription has the filter
   policy `{"recipientId": ["<that user's id>"]}`, so SNS delivers the message
   to the assignee's address only. Other users' subscriptions don't match.

**Recorded status** (`reminders.status`, `error_message`, `sent_at`):

| Status | Meaning |
| --- | --- |
| `scheduled` | The schedule exists; `scheduler_name` names it. |
| `sent` | SNS accepted the message for delivery at `sent_at`. SNS does not report whether the email arrived or was read, so neither is claimed. |
| `failed` | Scheduling or publishing failed, or the email wasn't confirmed or subscribed. `error_message` says which. |
| `cancelled` | No longer needed; `error_message` says why. |

**Confirmation.** SNS only delivers to confirmed email subscriptions. The
profile page shows *Confirmation needed* until the user clicks the link in the
"AWS Notification - Subscription Confirmation" email, and offers to resend it.
A reminder for an unconfirmed address is recorded as `failed`, not `sent`. SNS
allows one subscription per address on the topic, so two accounts can't share
a notification email.

**Near-term demo** (no waiting for a real deadline):

1. On **Profile**, enter your email, turn on reminders, save, and click
   *Confirm subscription* in the email from AWS Notifications.
2. Create a meeting, add an action item assigned to **yourself**, due in about
   10 minutes.
3. The item shows *Email reminder: Scheduled for* about one minute from now.
   The email arrives shortly after, and the item then shows *Sent to the email
   service*.

To demo the 24-hour path instead, deploy with a short lead time, for example
`TF_VAR_reminder_lead_minutes=5`, and create an item due in 10 minutes.

## Test profile and permission behavior locally

Start Docker Desktop. From the repository root, create a disposable local database
and Python environment (Python 3.12 recommended):

```sh
python3 -m venv /tmp/mm-api-tests
/tmp/mm-api-tests/bin/python -m pip install -r backend/requirements.txt boto3

docker run -d --rm --name mm-api-tests \
  -e POSTGRES_PASSWORD=local-test -e POSTGRES_DB=mm_api_tests \
  -p 127.0.0.1:55434:5432 postgres:18
```

Once `docker exec mm-api-tests pg_isready -U postgres` reports ready, run:

```sh
MM_RUN_DATABASE_TESTS=true \
PGHOST=127.0.0.1 PGPORT=55434 PGUSER=postgres \
PGPASSWORD=local-test PGDATABASE=mm_api_tests \
/tmp/mm-api-tests/bin/python -m unittest discover -s backend/tests -v

docker stop mm-api-tests
```

The API tests create and drop a separate fixture schema. They verify real SQL
behavior for profile reuse, seed matching, scoped reads, ownership, participant
management, assignee updates and unauthorized/invalid requests. They do not
contact AWS. PR checks run them on PostgreSQL 16 and 18 automatically.

### Live verification after deployment

Run Setup from this branch in your own GitHub environment. For an already
initialized database, select **Verify existing tables**; no schema migration is
needed for these changes. Do not run schema initialization again on existing tables.

1. Sign in with a newly registered account. Open **Profile**, save notification
   preferences, and refresh to confirm persistence.
2. Create a meeting as account A with participants, agenda, dates and status.
   Account B must not see it until A adds B in **Edit meeting**. Verify that the
   saved participant list and other fields survive a refresh.
3. As B, read that meeting and try an owner-only edit: reading succeeds and editing
   returns `403`. An unrelated account C must receive `404` for its detail URL and
   have no entry for it in the meeting list.
4. As A, remove B and confirm B can no longer read the meeting. Owning a separate
   meeting must not allow B to edit A's meeting.
5. Missing/invalid tokens must be rejected by API Gateway. The local tests exercise
   Lambda's missing-authorizer boundary; live token verification happens in AWS.

Meeting cards open `/meetings/details/?id=<uuid>`. This is a statically exported
page, so refresh and direct links work on S3 without a Next.js server. Owners can
edit the meeting and save or clear notes; participants see a read-only view. The
page also displays existing decisions and action items. Creation/editing of
those records and the dedicated Action Items screen remain separate tickets.

For live verification, also open a detail link in a new tab, refresh after saving
notes, and confirm inaccessible/invalid IDs show a recoverable error with a link
back to Meetings. No database migration or new environment values are required.
