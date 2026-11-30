# Meeting Momentum backend

The Python API serves meeting records from PostgreSQL. Separate Lambda handlers
initialize the database, process recordings, generate summaries, and send deadline
reminders. For deployment and a walkthrough of these features, see the
[User Guide](../docs/User%20Guide.md).

## Build the Lambda package

From the repository root, build the dependencies before running Terraform:

```sh
python3 backend/build_lambda.py
```

Terraform zips `backend/.lambda-package` with the Python modules, schema and seed
SQL at the ZIP root. The build installs the PostgreSQL driver for Python 3.12 on
Linux x86_64, including when run on a Mac. Lambda supplies `boto3`. The Setup
workflow builds this package and checks the driver import on its Linux runner.
Rebuild after changing the handler code, packaged SQL, or dependencies.

| Lambda                          | Entry point                       | Responsibility                                                                        |
| ------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- |
| `momentum_lambda_function`      | `Handler.lambda_handler`          | Handles authenticated API requests and dispatches background work.                    |
| `momentum_initialize_schema`    | `InitSchema.lambda_handler`       | Initializes a fresh database or verifies existing sample counts with `VerifySeed.py`. |
| `momentum_video_events`         | `VideoEvents.lambda_handler`      | Processes Chime state changes and finished MP4 notifications from S3.                 |
| `momentum_transcription_events` | `TranscribeEvents.lambda_handler` | Processes Transcribe completion and failure events.                                   |
| `momentum_bedrock_summaries`    | `BedrockJobs.lambda_handler`      | Generates summary and action-item drafts from approved text.                          |
| `momentum_reminders`            | `Reminders.lambda_handler`        | Checks scheduled reminders and publishes eligible messages to SNS.                    |

## Initialize appdb

The Terraform database module owns `app-db`, its private subnet group, and its
security group. The Lambda handlers receive connection settings from that
module and retrieve the RDS-managed password from Secrets Manager.

`infra/moved.tf` preserves the database previously owned by the Lambda module.
The old duplicate `meeting-momentum-dev-db` is no longer configured; review the
Terraform plan before applying, because it will be deleted if present in state.

Setup invokes `momentum_initialize_schema` after apply. Fresh Setup executes the
packaged schema and seed, queries the resulting database counts, and fails if
required sample-data minimums are missing. The workflow log and job summary show
those counts.

For an existing database with the release schema, select **Verify existing
tables**. This sends `{"verify_only": true}` and reads sample counts. A database
created before video calls needs the `video_calls` table, indexes and update
trigger from the release schema. The count check does not install or validate
these objects. Apply the schema changes for that release before using verification
mode. The full initialization scripts expect an empty database. [Schema](db/schema.sql)

`backend/VerifySeed.py` contains the shared SQL and minimum-count checks used by
Lambda and database CI. Run the credential-free Setup/reporting unit tests with:

```sh
python3 -m unittest discover -s backend/tests -v
```

The database-backed API cases run when `MM_RUN_DATABASE_TESTS=true`.

## Profiles and access rules

Every protected request creates or reuses the profile matching the **verified
Cognito `sub`** forwarded by API Gateway. Name and sign-in email come from that
identity. No manual profile insert or admin account is needed.

New profiles start as `team_member`. Any signed-in user may create a meeting;
creation makes them its owner and updates their profile label to `meeting_owner`.
That label never authorizes access to other meetings. Ownership comes from the
specific meeting's `owner_id`, and the owner remains a participant.

- Owners and participants can read a meeting's details, notes, decisions and items.
- Members may join an active call and read transcripts and shared summaries.
  Only the owner starts or ends a call for everyone, controls recordings,
  approves transcripts, shares summaries, and reviews suggested action items.
- Only that meeting's owner can edit its fields or add/remove participants.
- Only an item's assignee can update its progress or complete/reopen it. The
  meeting owner can read these updates but cannot submit them for the assignee.
- Meeting lists include only owned/joined meetings. The action-item API includes
  items assigned to or created by the caller, plus items in meetings they own.
- Unknown and inaccessible records both return `404`. A participant attempting an
  owner-only operation receives `403`. Invalid input returns `400`.

The frontend's `/profile/` page displays identity and user type, saves
notification preferences, and shows whether the notification email still needs
to be confirmed (see [Deadline reminders](#deadline-reminders)).

## API contract

Paths below are relative to the API Gateway stage (`/prod` by default). All
application methods require the Cognito ID token in `X-Auth-Token`. CORS `OPTIONS`
is public. The frontend derives sibling routes from `api_invoke_url`, which ends
in `/meetings`. [Gateway routes](../infra/modules/api-gateway/main.tf)

### Profiles, directory and search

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
  `503` when the SNS subscription change fails.
- `GET /users` → `{ users: [{ id, displayName }], currentUserId }` for participant selection.
  It does not expose other users' emails, preferences or Cognito subjects.
- `GET /search?q=<term>` performs a literal, case-insensitive substring search
  over accessible meeting titles, decision descriptions and action-item
  descriptions. The trimmed term must be 1–100 characters. The response is
  `{ results, truncated }` with up to 50 matches, newest meeting first. Each
  result has `meetingId`, `title`, `startsAt`, `matchType` (`meeting`, `decision`
  or `action_item`), `text` (up to 300 characters) and `itemId` (null for a title
  match). Search excludes meetings being deleted.

### Meetings, participants and decisions

- `GET /meetings` → `{ meetings: [{ id, title, startsAt, endsAt, ownerId,
status, deleting, canManage }] }`.
- `POST /meetings` accepts `title`, `startsAt`, optional `endsAt`, `description`,
  `agenda`, `status`, and `participantIds`. The owner always comes from the verified
  identity, is included automatically, and cannot be removed. Returns full
  `{ meeting }` details with `201`. Defaults preserve the original minimal request.
- `GET /meetings/{meetingId}` returns `{ meeting }`, including `ownerName`,
  `participants`, `decisions`, `actionItems`, `recordings`, `summaries`, `videoCall`
  and `canManage`. Action items include `assigneeName`.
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
  Removing a member individually or through a participant-list replacement also
  revokes that person's attendees in an active Chime call.
- `POST /meetings/{meetingId}/decisions` and
  `PATCH /meetings/{meetingId}/decisions/{decisionId}` accept `{ description }`
  from the owner, up to 2,000 characters. The API supplies author and timestamps.
  Edits preserve the author and original creation time. Both return `{ meeting }`,
  with `201` for creation.
- `DELETE /meetings/{meetingId}` is owner-only. The API checks active
  transcription attempts and returns `409` while one is running. It then marks
  the meeting as deleting and blocks edits, removes outstanding reminder
  schedules, ends active calls, deletes stored recording and transcript objects,
  and finally removes the meeting's database records. A cleanup failure returns
  `503` and leaves the deletion resumable. Retry the same request. Success
  returns `200 { "message": "Meeting deleted." }`.

### Video calls and call recordings

Use the HTTPS CloudFront site for browser microphone and camera access. Each
application meeting can have one active Chime call at a time. Meeting details
expose a `videoCall` object with `id`, `active`, `recordingStatus` and
`recordingSetupPending` when a call exists. Chime attendee join tokens are returned only by the join
operation.

| Request                                             | Behavior                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /meetings/{meetingId}/video-call`             | The owner starts a call or rejoins it. An invited participant can join an active call. Starting a new call on a cancelled meeting or joining before the owner starts returns `409`. Returns `200 { callId, recordingStatus, session: { meeting, attendee } }`. The session objects wrap the Chime `Meeting` and `Attendee` payloads. |
| `DELETE /meetings/{meetingId}/video-call`           | The owner ends the call for everyone. Ending an active call completes a scheduled meeting. Returns `{ meeting }`.                                                                                                                                                                                                                    |
| `POST /meetings/{meetingId}/video-call/recording`   | The owner starts capture and sets up MP4 assembly for an active call. If capture started but setup timed out, repeat this request while capture is active. It reuses the capture and call request token. Returns `{ meeting }` on success.                                                                                           |
| `DELETE /meetings/{meetingId}/video-call/recording` | The owner stops capture and leaves the call active. Returns `{ meeting }`. Stopping without an active recording returns `409`. Each call supports one recording.                                                                                                                                                                     |

Chime writes capture chunks to `video-capture/` in the private media bucket.
Its concatenation pipeline writes the finished MP4 under
`video-recordings/{meetingId}/{callId}/`. S3 object-created notifications for
that prefix and the `.mp4` suffix invoke `momentum_video_events`. The handler
registers the finished recording and starts transcription once for the call.
Duplicate notifications leave the stored result in place. A late file for a deleted or
deleting meeting is removed. Raw capture chunks expire after two days.

EventBridge also invokes the handler on Chime meeting-end and permanent
pipeline-failure events. Recording states are `none`, `recording`, `processing`,
`ready` and `failed`. If processing has had no update for two hours, meeting
details report `failed`. A finished MP4 that arrives later can still mark the
recording ready. If assembly setup is pending, the owner can use **Retry
recording setup** before stopping the recording or ending the call.

### Uploaded recordings and transcripts

- `POST /meetings/{meetingId}/recordings` (owner only) accepts `{ fileName,
contentType: "video/mp4", sizeBytes }` for a nonempty MP4 up to 2 GB. Only
  completed meetings accept manual uploads. Other statuses return `409`.
  A successful request returns `201 { recordingId, upload: { url, fields } }`. The browser posts the file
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

### Summaries and action-item suggestions

- `POST /meetings/{meetingId}/summaries` accepts `{ transcriptId }` from the
  owner for an approved transcript of up to 60,000 characters. A new job returns
  `202 { meeting }`. Repeats can return the current meeting with an existing job
  or result. The worker sends the approved text snapshot to Bedrock, validates
  the response and saves the summary and suggested actions as drafts. Read
  meeting details to follow generation and retry a failed job.
- `PATCH /meetings/{meetingId}/summaries/{summaryId}` accepts `{ text, approved }`
  from the owner for a completed draft. The optional `originalText` is the
  last-seen saved text. A stale value returns `409`. The original AI output and
  owner's revision are stored separately. Sharing exposes the reviewed summary
  to participants. Later edits to a shared summary require `approved: true`.
- `PATCH /meetings/{meetingId}/action-item-drafts/{draftId}` lets the owner
  edit a pending suggestion with `{ reviewStatus: "pending", description }`
  and optional `assigneeId` and `dueAt`. Use `rejected` to dismiss a draft
  and `pending` to restore a dismissed one. After sharing the summary, send
  `{ reviewStatus: "accepted", description, assigneeId, dueAt }` to create an
  action item with a confirmed meeting member and due date. Retries preserve a
  single action item.

### Action items

- `POST /meetings/{meetingId}/action-items` (owner only) accepts
  `{ description, assigneeId, dueAt }` and returns `201` with full `{ meeting }`
  details. The assignee must be the owner or a participant of that meeting.
- `GET /action-items` returns `{ actionItems }` for items assigned to or created
  by the caller, plus items in meetings they own, ordered by due date. Each item
  includes `meetingTitle`, `meetingStartsAt`, `assigneeName`, `createdByName`, `createdAt`, `updatedAt`,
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

`REMINDER_LEAD_MINUTES` defaults to 1,440 minutes (24 hours), supplied by the
Terraform variable `reminder_lead_minutes`. The API schedules a reminder for an
open or in-progress item with reminders enabled. If the lead time has already
passed and the deadline is more than one minute away, it schedules delivery
about one minute after saving. An overdue item or an item due within the next
minute gets no new reminder.

**Timezone.** Due times are stored as absolute instants. Schedules are created
with `ScheduleExpressionTimezone = "UTC"`, and the email states the due time in
UTC (for example `Due: Wed, Jan 09, 2030 at 20:30 UTC`), so it is the same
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
   `{ "reminderId": "<uuid>" }`. It re-checks the row, the item and the recipient's
   preferences, and does nothing if the reminder was already handled.
3. It publishes to the `meeting-momentum-<env>-reminders` SNS topic with a
   `recipientId` message attribute. Every email subscription has the filter
   policy `{"recipientId": ["<that user's id>"]}`, so SNS delivers the message
   to the assignee's address only. Other users' subscriptions don't match.

**Recorded status** (`reminders.status`, `error_message`, `sent_at`):

| Status      | Meaning                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `scheduled` | The schedule exists; `scheduler_name` names it.                                                                                       |
| `sent`      | SNS accepted the message for delivery at `sent_at`. SNS does not report whether the email arrived or was read, so neither is claimed. |
| `failed`    | Scheduling or publishing failed, or the email wasn't confirmed or subscribed. `error_message` says which.                             |
| `cancelled` | No longer needed; `error_message` says why.                                                                                           |

**Confirmation.** SNS only delivers to confirmed email subscriptions. The
profile page shows _Confirmation needed_ until the user clicks the link in the
"AWS Notification - Subscription Confirmation" email, and offers to resend it.
A reminder for an unconfirmed address is recorded as `failed`, not `sent`. SNS
allows one subscription per address on the topic, so two accounts can't share
a notification email.

**Near-term demo**

1. On **Profile**, enter your email, turn on reminders, save, and click
   _Confirm subscription_ in the email from AWS Notifications.
2. Create a meeting, add an action item assigned to **yourself**, due in about
   10 minutes.
3. Look for **Scheduled for** on the item. Once SNS accepts the message, it
   shows **Sent to the email service**. Check the confirmed inbox.

To demo the 24-hour path instead, deploy with a short lead time, for example
`TF_VAR_reminder_lead_minutes=5`, and create an item due in 10 minutes.

## Test the backend locally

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

The API tests create and drop a separate fixture schema. They check real SQL
behavior for profile reuse, search, membership, assignee updates, and
unauthorized requests. On the video-call release they also cover Chime attendee
revocation, capture recovery, recording events, transcription, Bedrock draft
review and reminders. AWS calls are mocked. Run the suite from the same revision
you intend to deploy. PR checks run it on PostgreSQL 16 and 18 and separately
verify API Gateway route authorization with Terraform. [PR checks](../.github/workflows/pr-checks.yml)

### Live verification after deployment

Open the HTTPS **Website** link from the Setup workflow for the release under test.

1. Sign in with a newly registered account. Open **Profile**, save notification
   preferences, and refresh to confirm persistence.
2. As A, create a scheduled meeting with an agenda and dates. Verify it is
   absent from B’s meeting list. Add B in **Participants** and check that B
   can now open it. Refresh to verify the saved membership and meeting fields.
3. As B, read that meeting and try an owner-only edit: reading succeeds and editing
   returns `403`. An unrelated account C must receive `404` for its detail URL and
   have no entry for it in the meeting list.
4. As A, remove B and confirm B can no longer read the meeting. Owning a separate
   meeting must not allow B to edit A's meeting.
5. Missing/invalid tokens must be rejected by API Gateway. The local tests exercise
   Lambda's missing-authorizer boundary. Live token verification happens in AWS.
6. Reinvite B, start a video call as A and join as B. Record a short
   exchange and end the call. Verify that the meeting completes, the MP4
   appears in **Recordings**, and transcription starts. Approve the
   transcript, generate and share a summary, then accept a suggested item
   assigned to B. As B, open **Action items** and update its progress.
   [User Guide](../docs/User%20Guide.md)
