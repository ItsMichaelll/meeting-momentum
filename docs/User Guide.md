# Meeting Momentum User's Guide

## Project Overview

Meeting Momentum is a web application built to help teams manage their meetings and the decisions and actions that arise from those meetings. Teams can keep track of both upcoming and completed meetings, store notes for each meeting, use AI tools to generate meeting summaries and suggested action items with assignees and due dates, and more.

The core AI functionality of Meeting Momentum is our **Upload meeting recording** -> **Amazon Transcribe** -> **Amazon Bedrock → AI-generated Summary and Suggested Action Items** workflow. This uses **Amazon Transcribe** as the primary AI capability and **Amazon Bedrock** as the extension. Teams can upload recordings of completed meetings, have Amazon Transcribe generate an editable transcript from these recordings, before finally passing the approved transcript into Amazon Bedrock. The result is an AI-generated draft of a meeting summary, with suggested action items based on what was discussed in the meeting. After human review, these summaries and suggested action items can be shared and assigned with the rest of the team.

**First time?** Start with [Create an account](#create-an-account).
**Deploying the project?** Start with [Running the GitHub Actions setup workflow](#running-the-github-actions-setup-workflow).
**Finishing up?** Follow [Remove the environment](#remove-the-environment).

## Running the GitHub Actions setup workflow

### Deploying

To deploy, you need permission to run GitHub Actions in the team repository and access to an AWS account and remote Terraform state. In **Settings → Environments**, check the GitHub environment you intend to select:

| GitHub environment setting                              | Where the value comes from                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Variable `AWS_REGION`                                   | The dedicated deployment region. We use `us-east-1`.                                                                             |
| Variable `TF_STATE_BUCKET`                              | The name of the existing S3 bucket provided for Terraform state.                                                                 |
| Secret `TF_STATE_KEY`                                   | The full state-object key assigned to this deployment, including its prefix. Setup, updates, and Teardown must use the same key. |
| Secrets `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` | The approved AWS credentials for this environment.                                                                               |

The GitHub runner installs Terraform, Node, pnpm, and Python. You can complete the walkthrough in a browser without installing them locally. AWS must permit the workflow to provision the project services and use Transcribe and the configured Bedrock model. Video calls also need a region that supports Amazon Chime SDK meetings and media pipelines, and an AWS user that can manage CloudFront and create the Chime SDK media pipelines service-linked role. Setup creates that role on its first run. [Workflow configuration](../.github/workflows/main.yml)

### Run Setup and open the site

1. In GitHub, open **Actions → meeting momentum → Run workflow**. Select **main**, choose **Terraform_apply**, and select your GitHub environment.
2. For the first deployment or the first run after a successful Teardown, leave **Verify existing tables instead of creating schema and sample data** **unchecked**. This creates the tables and loads the seed data. Check this box only when updating an existing deployment whose tables and sample data are already in place. This verifies row counts and does not run a schema migration.
3. Start the workflow. Allow about **10–15 minutes** for a fresh setup. AWS provisioning times vary.
4. Open the completed run. Check for a green result and successful **Terraform Apply** step. Note that the **Verified database sample data** summary reports counts read back from PostgreSQL. A fresh seed creates **5 profiles, 3 meetings, 15 participant rows, 3 decisions, and 5 action items**.
5. Open **Website** in the run summary. It is an `https://…cloudfront.net` address. A new address can take a few minutes to start working, and it changes each time the environment is rebuilt after Teardown.

Note: The seed data's sample profiles use fictional sign-in identifiers, and exist only to demonstrate database relationships with no usable Cognito passwords. They are labeled **(sample)**, for example **Gary Shadders (sample)**. When adding participants, choose the real registered account, not the sample profile with the same name. A newly registered account starts with its own empty meeting list. Create a meeting and invite another real registered user to see the same data from both sides.

## Create an account

1. Open **Sign in → Create an account**. Enter a name, an email address you can verify, and a password of at least six characters with an uppercase letter, lowercase letter, number, and symbol. Select **Create account**.
2. In your email client, find the **Confirmation code** sent to you and enter it on the website, selecting **Confirm email**. Use **Resend code** if needed. Then, select **Continue to sign in**, and sign in with your email and password.
3. Open **Profile** to verify your name and email.
4. Use **Sign out** in the navigation when finished. Wait for any recording upload to finish before signing out or closing the tab.

Under **Profile → Appearance**, choose **System**, **Light**, or **Dark**. The choice applies to the current browser.

![Sign-in screen with email and password fields and the link to create an account.](images/user-guide/sign-in.png)

## Schedule a meeting

Open **Meetings → New meeting**. Enter a **Meeting title** and a start date and time under **Starts**. Optionally, you can also set an end date and time under **Ends**, add a **Description**, and/or outline the planned meeting topics under **Agenda**.

Under **Participants → Find a person**, search by name and select the people who should have access. You are already included as the owner. Choose **Create meeting** to save. The meeting will appear in **Your meetings** for you and the people you selected.

![Blank New meeting form showing the title, status, start and end times, agenda, and participant search.](images/user-guide/create-meeting.png)

### Find or change a meeting

- **Find by date.** Open **Meetings** and choose **List**, **Week**, or **Month**. In the calendar, select an event and choose **Open meeting**.
- **Find by keyword.** In **Search meetings**, enter part of a meeting title, decision, or action item and press Enter. Results link to meetings you have access to.
- **Edit a meeting you own.** Open **Edit meeting** to change the title or status. Use the pencil button beside **Meeting details** to change the schedule.
- **Delete a meeting you own.** Open the three-dot **More meeting actions** menu beside **Edit meeting** and choose **Delete meeting**. **Delete permanently** removes the meeting and its notes, decisions, action items, and recordings. Note that this action cannot be undone.

![Calendar toolbar with List, Week, and Month views, previous and next arrows, the displayed week, and Today.](images/user-guide/meetings-calendar.png)

## Keep meeting notes and decisions

Open the meeting from **Meetings**. The meeting owner can update these sections and the meeting participants can read what the owner saves.

- **Notes** are for discussion points and other context the team may need later. Choose **Edit notes**, enter your changes, and select **Save notes**.
- **Decisions** are for outcomes the team agreed on. Choose **Add decision**, enter the outcome in **Decision**, then select **Add decision** to save it. To modify an existing entry, choose **Edit decision → Save decision**. Each decision is searchable from **Meetings**.

## Assign and track action items

**To assign work as the meeting owner**, open the meeting’s **Action items** section and choose **Add action item**. Fill in three fields:

| Field                      | What to enter                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **What needs to be done?** | Describe the deliverable. For example, “Send [document] to [recipient].”                                     |
| **Assigned to**            | Select the person responsible from the meeting’s members. Assignees must be added to **Participants** first. |
| **Due**                    | Choose the date and time the work is due.                                                                    |

Select **Add action item**. The item appears in the meeting and under **Action items → Assigned to me** for its assignee.

**To update your own work**, open **Action items → Assigned to me**. Choose **Edit item** to change your action item's **Status**, or add **Progress notes** and select **Save changes** to share and keep track of your progress on a given action item. Use **Mark complete** when the work is finished or **Reopen** if it resumes. **Due soon** highlights upcoming deadlines. **Created by me** shows the work you have assigned.

The meeting owner can also use **Edit item** to change the assignment or deadline, **Cancel item** when work is no longer needed, or **Restore** a cancelled item.

![Action item fields and controls.](images/user-guide/action-item.png)

## Start or join a video call

Open the meeting and find **Video call**. The meeting owner selects **Start video call**. Once the call is live, invited participants can open the same meeting and select **Join video call**. The page checks for a started call every 10 seconds, so the button can take a moment to appear. Refreshing the page also works. Use the HTTPS website and allow camera and microphone access when the browser asks.

Cameras start off. Select **Turn camera on** to share video, and **Mute** to silence your microphone. **Leave** disconnects only you, and you can rejoin while the call is live. Only the owner sees the recording controls and **End for everyone**.

To record the call, the owner selects **Start recording**. Select **Stop recording** to stop the recording while continuing the call, or **End for everyone** to end the call and stop any active recording. Ending the call marks a scheduled meeting as **Completed**.

Processing usually takes a few minutes after recording stops. Once it finishes, the recording appears under **Recordings** and transcription starts automatically. If preparing the MP4 fails while the call is still recording, the owner can select **Retry recording setup** before stopping or ending the call.

## Upload an existing recording

If you already have a recording, you can upload it to a meeting you own. The meeting must be marked **Completed** before **Upload recording** appears.

1. Open the meeting. If it is still **Scheduled**, select **Edit meeting**, change **Status** to **Completed**, and select **Save changes**.
2. Under **Recordings**, select **Upload recording** and choose an MP4 file up to 2 GB. The upload starts as soon as you select the file. You can browse other pages in the app, but keep the tab open and avoid refreshing until the upload finishes.

You can also attach an MP4 while creating a meeting that has already happened. In **New meeting**, set **Status** to **Completed** to show the recording field. The upload starts after you select **Create meeting**.

## Review and approve a transcript

Transcription starts automatically for both uploaded files and recorded calls. When the transcript is ready, it appears beneath the filename with the status **Needs review**.

As the meeting owner, compare the transcript with the recording, paying particular attention to names, decisions, and deadlines. Select **Approve transcript** if the text is accurate. To correct it first, choose **Edit transcript**, make your changes, and select **Save and approve**. Use **Save changes** if you want to finish reviewing later.

Participants can read the transcript. Once approved, it can be used to generate a meeting summary.

![Transcript review status and the controls to edit or approve the text.](images/user-guide/review-transcript.png)

## Share a meeting summary

1. As the meeting owner, open **Meeting summary**. If the meeting has multiple recordings, use **Source recording** to select the one with the approved transcript you want to summarize.
2. Choose **Generate summary**. The resulting summary starts as a **Private draft**. You must first check the draft against the transcript. If corrections are needed, select **Edit summary**, make your changes, and choose **Save changes**.
3. Choose **Share with participants** when you have checked the draft and verified that the summary is ready. Meeting participants can now read it. If you later edit the shared summary, saving your changes updates what they see.

![Private draft status, Edit summary, and Share with participants controls.](images/user-guide/review-summary.png)

### Turn a suggestion into an assigned action item

Sharing a summary and assigning work are two separate actions. Under **Suggested action items**, the owner can use **Edit action item** to refine a pending suggestion. After sharing the summary, choose **Add action item**, confirm the description, select a meeting member, and set a due date and time. Once added, the item appears in the meeting and on the assignee’s **Assigned to me** list.

Choose **Dismiss** for a suggestion you do not want to assign. **Restore** returns it to the list for consideration. If there are no suitable suggestions, you can [add an action item yourself](#assign-and-track-action-items).

## Receive deadline reminders

1. Open **Profile → Notification preferences**. Enter the address where you want reminders in **Notification email**, select **Receive deadline reminders**, and choose **Save preferences**.
2. Open the subscription email from AWS Notifications and follow **Confirm subscription**. On the AWS confirmation page, choose **Confirm Subscription**. Return to **Profile** and select **Check confirmation**. Once the address shows **Confirmed**, it can receive reminders. This step is separate from verifying your sign-in email.
3. To check a reminder for work assigned to you, open the item and look under **Email reminder**. **Sent to the email service** means the message was accepted for delivery. The due time in the email is in UTC. The app shows the same deadline in your local time.

![Notification preferences and the controls for deadline reminder emails.](images/user-guide/reminder-preferences.png)

By default, reminders are scheduled 24 hours before an open or in-progress item is due. If the item is saved inside that window with more than a minute left, the reminder is scheduled for about a minute after saving. Completing or cancelling the item cancels a pending reminder. To stop your reminders, clear **Receive deadline reminders** and save your preferences.

## Architecture Diagram

![Meeting Momentum architecture showing the browser, CloudFront, Cognito, API Gateway, Chime SDK, Lambda and PostgreSQL in a private VPC with VPC endpoints, Secrets Manager, S3, Transcribe, Bedrock, EventBridge Scheduler, and SNS](images/system_architecture.png)

## How the deployment works

| Feature                   | How it works                                                                                                                                                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Website and sign-in       | Amazon CloudFront serves the website over HTTPS using files stored in Amazon S3. Amazon Cognito handles registration and sign-in. The browser sends the user’s token to Amazon API Gateway when it requests meeting data.                                                                                          |
| Meetings and action items | API Gateway checks the token. An AWS Lambda function checks meeting membership and permissions, retrieves database credentials from AWS Secrets Manager, and reads or writes records in Amazon RDS for PostgreSQL in private VPC subnets.                                                                          |
| Video calls               | When the owner starts a call, the API Lambda creates a meeting through the Amazon Chime SDK. After the API checks membership, it gives each attendee the credentials their browser needs to join the call with audio and video.                                                                                    |
| Recordings                | When the owner records a call, Chime SDK media pipelines capture it and assemble the MP4 in a private S3 bucket. S3 then triggers a Lambda function that links the file to the meeting and starts transcription. For an existing MP4, the API authorizes the upload and the browser sends the file directly to S3. |
| Transcripts               | Amazon Transcribe processes the audio from either type of recording and writes the transcript to S3. Amazon EventBridge notifies a Lambda function when the job finishes so it can save the transcript in PostgreSQL for the owner to review.                                                                      |
| Summaries                 | A worker Lambda sends the approved transcript to the Amazon Nova Micro model through Amazon Bedrock and saves the draft summary and suggestions in PostgreSQL.                                                                                                                                                     |
| Reminders                 | Amazon EventBridge Scheduler invokes a Lambda function before the deadline. It checks the assignment and reminder preferences, then publishes to Amazon SNS for email delivery. Operators can investigate Lambda errors in Amazon CloudWatch Logs.                                                                 |

**Why PostgreSQL?** A meeting links a single owner to many participants, decisions, and tasks. Foreign keys keep those links valid. Transactions let the application save related changes together, such as adding an accepted suggestion to the meeting and assigning it to a member.

## Testing and troubleshooting

To check the recording workflow, open a **Completed** meeting you own and upload a short MP4 with a clear spoken decision. Under **Recordings**, the transcript should appear with the status **Needs review**. Correct any errors, approve the transcript, and select **Generate summary**. The private draft should reflect the decision and the day, even if it uses different wording.

| What you see                                                      | What to do                                                                                                                                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Upload recording** is missing                                   | Check that you own the meeting and its status is **Completed**.                                                                                                                                          |
| The transcript has not appeared                                   | If transcription is still running, select **Check status**. If it failed, select **Retry transcription**.                                                                                                |
| The summary will not generate                                     | Check that the selected recording has an approved transcript. If generation failed, select **Retry summary**.                                                                                            |
| A shared summary mentions a task, but the assignee cannot find it | Under **Suggested action items**, the owner must select **Add action item**, confirm the assignee and due date, and save. The task then appears under **Action items → Assigned to me** for that person. |
| A participant cannot join a video call | Check that the owner started the call and is still in it, because Chime ends a call after everyone leaves. Refresh the participant's page. Check that the real account, not a **(sample)** profile, is a participant, and that each person uses a separate browser or device. |
| **Video calling is unavailable right now** | The Chime request failed. Check the API Lambda logs in CloudWatch for the error code, and confirm the deployment region supports Amazon Chime SDK. |
| A video call joins without a microphone | Use the HTTPS website and allow microphone access in the browser and operating system, then leave and rejoin. |
| A call disconnects right after joining | Some campus and work networks block the media connection. Try another network, such as a phone hotspot. |
| A call recording stays in preparation | Chime usually needs a few minutes after recording stops. If the meeting reports a failure, the recording could not be saved. |

## Remove the environment

**Teardown permanently deletes the deployment’s user accounts, database, recordings, and transcripts.** The database is deleted without a final snapshot. Confirm the AWS account, GitHub environment, and Terraform state key before starting.

1. In GitHub, open **Actions → meeting momentum → Run workflow**. Choose the same branch and environment used to deploy, then select **Terraform_destroy**. Note that the database verification checkbox applies only to Setup.
2. Wait for **Terraform Destroy** to finish. Terraform empties the application buckets during deletion. RDS and network cleanup can take several minutes. Times vary.
3. Check for a green workflow result and **Destroy complete!** in the log. In the same AWS account and region, verify that the project’s RDS instance (`app-db`), application buckets, VPC endpoints, API, Lambda functions, scheduler group, and SNS topic have been removed.

To deploy again, follow [Run Setup and open the site](#run-setup-and-open-the-site) with the database verification checkbox **unchecked**. Use the **Website** link from the new run. Users must register again in the new environment.

## AI usage disclosure

Codex was primarily used for enforcing UI/UX consistency based upon a UI design that we personally made ourselves. Alongside this, it was also used for review, debugging, and documentation assistance. ChatGPT/Codex also assisted with reviewing video call access, debugging Terraform issues, and drafting the outline of an earlier version of this guide.

Claude Code assisted with implementation, debugging, and documentation. Its work included drafting the Amazon Chime SDK video call feature, resolving merge conflicts between team branches, debugging the deployment workflow, limiting recording uploads to completed meetings, and labeling the sample data.

Everything generated via AI tools was carefully read and approved during quality passes and PR reviews, and changes were checked with the automated tests, Terraform validation, and the GitHub Actions pipeline.
