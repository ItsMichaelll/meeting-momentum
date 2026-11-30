# Meeting Momentum User Guide

Meeting Momentum is an application that helps teams prepare for meetings, hold them over video, record decisions, and track follow-up work.

## 1. Project overview

Meeting Momentum implements **Template 5: Meeting Momentum**. A team can schedule meetings, manage participants, hold video calls, save notes and decisions, assign work, and find past meetings through the calendar or search. Assignees can update their progress and receive deadline reminders by email.

Our chosen primary AI capability is **Amazon Transcribe**, which turns a meeting recording into an editable transcript. A recording can be an uploaded MP4 or a recorded video call. Our selected extension is **Amazon Bedrock**, which drafts summaries and suggests action items from an approved transcript. The meeting owner reviews the summary and confirms each suggested action item's description, assignee, and due date before adding it.

## 2. Architecture

![Meeting Momentum architecture showing the browser, CloudFront, Cognito, API Gateway, Chime SDK, Lambda and PostgreSQL in a private VPC with VPC endpoints, Secrets Manager, S3, Transcribe, Bedrock, EventBridge Scheduler, and SNS](images/system_architecture.png)

- **Amazon S3** hosts the static Next.js frontend, which **Amazon CloudFront** serves over HTTPS. HTTPS is required because browsers only allow camera and microphone access on secure pages. Separate private buckets store recordings and transcription output.
- **Amazon Cognito User Pools** handles registration and authentication. The browser sends the signed-in user's token to **Amazon API Gateway**, which rejects requests without a valid token and invokes the API **AWS Lambda** function. That function validates inputs and applies meeting permissions.
- Work that runs in the background has its own Lambda function: Bedrock summaries, finished transcription jobs, finished video call recordings, and deadline reminders. Setup also runs a one-time function that creates the database tables and loads sample data.
- **Amazon RDS for PostgreSQL** stores profiles, meetings, memberships, decisions, action items, video calls, and AI results. PostgreSQL fits the app because foreign keys and transactions keep related records consistent when a meeting, its participants, and its action items change. RDS manages the database password in **AWS Secrets Manager**, so no database credentials are stored in the repository or GitHub.
- The Lambda functions and the database run in private subnets of an **Amazon VPC** with no internet access. VPC endpoints give the functions private access to the AWS services they call.
- **Amazon Transcribe** reads a recording from private S3 storage. When a job finishes, an **Amazon EventBridge** rule triggers a Lambda that saves the transcript so the owner can review it. After the owner approves it and requests a summary, a separate Lambda sends the approved text to **Amazon Bedrock**, which returns a draft summary and action item suggestions.
- **Amazon EventBridge Scheduler** schedules deadline reminders. At the scheduled time, a reminder Lambda checks the item and the recipient's preferences, then publishes to **Amazon SNS** for delivery to the assignee's confirmed address. [Reminder implementation](../backend/README.md#deadline-reminders)

### Video meeting architecture

Meeting Momentum uses Amazon Chime SDK for browser audio and video calls. Audio and video travel directly between each browser and Chime. The backend checks meeting membership before issuing a Chime join token, and only the meeting owner can start, record, or end a call. Chime capture pipelines write recording chunks to S3, and a concatenation pipeline assembles the final MP4. When that file arrives, the recording event handler registers it with the meeting and starts Transcribe. Chime also reports ended calls and failed recordings through EventBridge. When a call ends, a **Scheduled** meeting is marked **Completed**.

![Amazon Chime SDK reference diagram showing recording, analytics, and AWS service integrations](images/Amazon_Chime_SDK.png)

*The Chime SDK reference illustrates broader AWS capabilities, including telephony and call analytics.*

## 3. Prerequisites

- Use your AWS access, team GitHub repository, and configured GitHub environment. The operator also needs permission to run GitHub Actions in that environment.
- The deployment expects `AWS_REGION` and `TF_STATE_BUCKET` as environment variables, and `TF_STATE_KEY`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` as GitHub secrets. Keep credentials in the approved configuration. [Deployment workflow](../.github/workflows/main.yml)
- Choose an AWS region that supports Amazon Chime SDK meetings and media pipelines. The deploying AWS user must be able to manage CloudFront and to create the Chime SDK media pipelines service-linked role. Setup creates that role on its first run.
- For the walkthrough, use an email inbox for account confirmation and reminders, two test accounts with different email addresses, and a short English-language MP4 with clearly spoken audio. For video calls, use two browsers or devices with a camera or microphone. A local frontend setup is optional. [Local development instructions](../frontend/README.md)

## 4. Set up the application

1. In the repository on GitHub, open **Actions → meeting momentum → Run workflow**.
2. Select the branch you intend to deploy and the configured GitHub environment. Choose `Terraform_apply` for **action**.
3. For a fresh environment, leave **Verify existing tables** unchecked so Setup creates the database schema and loads sample data. For an existing environment whose schema is current, select **Verify existing tables** to check the sample data and skip database creation.
4. Run the workflow. Confirm that **Terraform Apply**, **Initialize or verify database sample data**, and **Deploy frontend** all succeed. Open the **Website** link in the run summary. It is an `https://…cloudfront.net` address, and it changes each time the environment is rebuilt after a teardown.
5. Verify that the site loads and that you can register and sign in. A new CloudFront distribution can take a few minutes to start serving the site. Record the elapsed time from a full fresh Setup run. The course target is 30 minutes or less.

A fresh setup loads sample meetings, profiles, decisions, and action items. The sample profiles are labeled **(sample)**, for example **Gary Shadders (sample)**. They use placeholder Cognito identifiers, so no one can sign in as them. Register your own test accounts, create a meeting with those accounts for the walkthrough, and add real accounts rather than sample profiles as participants. [Sample data](../backend/db/seed.sql)

> When upgrading a database that predates video meetings, ensure it has the `video_calls` table before using **Verify existing tables**. That option checks sample-data counts.

## 5. Use the application

### Register, sign in, and sign out

1. Select **Create account** and enter your name, email address, and a password that meets the displayed rules.
2. Enter the confirmation code sent to your email address. Use **Resend code** if you need another one.
3. Select **Sign in** and use the confirmed account. Open **Profile** to check your signed-in name and email.
4. Use **Sign out** in the navigation to end the session.

### Schedule a meeting and find it again

1. On **Meetings**, select **New meeting**. Enter **Project planning**, an agenda of **Agree on the scope and next steps**, and a start time with an end time later than the start.
2. Leave the meeting **Scheduled**, add the second test account as a participant, and save. Select **View meeting** after the confirmation appears. The optional **Recording** field appears only when the status is **Completed**, for logging a meeting that has already happened.
3. Return to **Meetings**. Find the meeting in the list or calendar, or enter **Project planning** in **Search meetings**. Search also covers decision text and action items you can access.
4. As the owner, use **Edit meeting** to change details, participants, or status. Mark a finished meeting **Completed** or a called-off meeting **Cancelled**. Use **More meeting actions → Delete meeting** when you want to remove a test meeting and its saved records.

The owner and added participant should both be able to open the meeting. The owner manages its details and membership.

### Save notes, decisions, and action items

1. From the meeting details page, edit **Notes** and save a note such as **Draft scope reviewed**.
2. In **Decisions**, select **Add decision** and enter **Share the first draft before the next meeting**. Reload the meeting and check that the note and decision are still there.
3. In **Action items**, select **Add action item**. Enter **Share the first draft**, assign it to the second test account, and choose a future due date.
4. As the assignee, open **Action items**, select **Edit item**, add a progress note, and save. Select **Mark complete** when finished. The item should show its new status when reopened.

The meeting owner manages assignment and due dates. The assignee reports progress and completion.

### Run a video call

1. Open the HTTPS website and open a scheduled meeting that has the second test account as a participant.
2. As owner, select **Start video call**. As the participant, select **Join video call**. The participant's page checks for a started call every 10 seconds, so the button can take a moment to appear. Refreshing the page also works. Allow microphone and camera access when prompted.
3. Cameras start off. Each person selects **Turn camera on** to share video and can use **Mute** at any time. Each person should see a tile for everyone whose camera is on.
4. As owner, select **Start recording** and speak a few sentences. During capture, participants should see the recording notice. Select **Stop recording**, or end the call with **End for everyone**. Only the owner sees the recording and **End for everyone** controls.
5. **Leave** disconnects only you, and you can rejoin while the call is live. **End for everyone** disconnects all participants and marks a **Scheduled** meeting **Completed**.
6. After the call, the recording shows as being prepared. After a few minutes, the finished MP4 appears in **Recordings** and transcription starts automatically. If MP4 setup fails while capture is running, the owner can select **Retry recording setup** before stopping or ending the call.

### Upload an MP4 and approve its transcript

Recordings can only be uploaded to **Completed** meetings. Mark the meeting **Completed** with **Edit meeting**, or end its video call, which completes it automatically.

1. Open a **Completed** meeting you own and select **Upload recording**. Choose an MP4 file up to 2 GB. For a quick example, use a short clip with someone saying, “Please share the first draft by Friday.”
2. Keep the browser tab open until the upload completes. You can move to other pages in the app while it uploads. The file should appear under **Recordings**. Transcription starts automatically, and the interface shows its status.
3. Open the transcript and check the wording against the recording. Correct spelling or names, save the changes, then select **Approve transcript**. The owner can use **Check status** if processing appears stuck or **Retry transcription** if the job reports a failure. Transcripts from recorded video calls are reviewed the same way. [Recording and transcript details](../frontend/README.md#recordings)

### Generate and review a summary

1. With an approved transcript, select **Generate summary** in the meeting's summary section. Wait for the draft summary and suggested action items.
2. Check the draft against the transcript, fix any inaccurate details, and share the reviewed summary with participants.
3. Review a suggested action item. Confirm its description, assignee, and due date, then select **Add action item**. Dismiss suggestions that should not become tasks.
4. Open **Action items** to verify that an accepted suggestion appears as a regular item with the confirmed details. [Summary and action item behavior](../backend/README.md#api-contract)

### Enable deadline reminders

1. In **Profile**, enter a notification email, turn on reminders, and save.
2. Open the AWS Notifications email and confirm the subscription. Return to **Profile** and use **Check confirmation** if it still shows pending.
3. For a short test with the default reminder settings, assign yourself an open action item due in about 10 minutes. Because the default 24-hour reminder window has already passed, the app normally schedules a reminder about one minute after saving.
4. Check the action item's reminder status and your inbox. **Sent to the email service** means SNS accepted the message. [Reminder timing and status](../backend/README.md#deadline-reminders)

## 6. Tear down the application

1. Verify the GitHub environment and deployment branch match the environment you intend to remove. Teardown removes the deployed application and its environment data, including the database and stored recordings.
2. Open **Actions → meeting momentum → Run workflow** and choose `Terraform_destroy` for the same environment.
3. Wait for **Terraform Destroy** to succeed. RDS deletion, CloudFront distribution removal, and Lambda network-interface cleanup can take several minutes. The workflow summary includes infrastructure timing information.
4. Verify the website is gone and check the deployment region for the environment's project resources, including the RDS instance, S3 buckets, VPC endpoints, and the CloudFront distribution. To verify repeatability, run fresh Setup again and confirm that the site and seeded data return. [Deployment and teardown workflow](../.github/workflows/main.yml)

## 7. Testing and troubleshooting

| Symptom | What to check |
| --- | --- |
| Setup fails or the site fails to load | Open the failed Actions run and inspect its first failing step. Check that Terraform Apply, database initialization or verification, and frontend deployment all succeeded before using the **Website** link. A new CloudFront address can take a few minutes to start working. |
| A meeting form rejects its schedule | Set the end time after the start time. To verify validation, try an end time before the start and check for **Choose an end time after the start time.** |
| The second account cannot open a meeting | Ask the owner to check that the account is listed as a participant. Sample profiles are labeled **(sample)** and cannot sign in, so make sure the real account was added. Check which account is signed in under **Profile**. |
| **Upload recording** is missing | Uploads are available only to the owner of a **Completed** meeting. Mark the meeting **Completed** or end its video call. Cancelled meetings cannot have recordings. |
| Recording upload or transcription stalls | Check that the file is an MP4 up to 2 GB and the upload tab stayed open. Use **Check status** for a stalled transcript or **Retry transcription** after a reported failure. |
| A participant cannot join a video call | Check that the owner has started the call and is still in it. Chime ends a call after everyone leaves. Then refresh the participant's page. Check that the participant is a real account on the meeting, not a sample profile, and that both people use the HTTPS website in separate browsers or devices. |
| **Video calling is unavailable right now** | The Chime request failed. Check the API Lambda logs in CloudWatch for the error code, and confirm the deployment region supports Amazon Chime SDK. |
| A video call joins without a microphone | Verify the site uses HTTPS and allow microphone access in the browser and operating system. Leave and rejoin after updating permissions. |
| Joined a call but disconnected right away | Some campus and work networks block the media connection. Try a different network, such as a phone hotspot. |
| A call recording stays in preparation | Chime usually needs a few minutes after recording stops. If it reports a failure, the recording could not be saved. Use **Retry recording setup** during a call when it is offered. |
| Summary or action item suggestions are inaccurate | Compare them against the approved transcript. Correct the summary and confirm each action item's details before sharing or adding it. Notes and action items can also be entered manually. |
| A reminder remains unconfirmed | Open the latest AWS Notifications confirmation email. Use **Resend confirmation email** if needed, then select **Check confirmation**. |

For a release smoke test, use two accounts to confirm meeting visibility and permissions, hold a short video call with both accounts, record it, approve its transcript, share a summary, add a suggested action item, and complete it as the assignee. Also upload a short MP4 to a completed meeting. Capture screenshots of registration or sign-in, meeting creation and details, the video call, action item progress, transcript and summary review, and reminder confirmation. Use test accounts and hide private details in screenshots.

## 8. AI development tool disclosure

ChatGPT/Codex assisted with code review, debugging, and documentation. Its work included reviewing video call access, debugging Terraform issues, and drafting the outline of this guide.

Claude Code assisted with implementation, debugging, and documentation. Its work included drafting the Amazon Chime SDK video call feature, resolving merge conflicts between team branches, debugging the deployment workflow, limiting recording uploads to completed meetings, and labeling the sample data.

AI tools were used as assistants, not as a substitute for the team's own work. Team members reviewed every AI-suggested change before committing it, and checked changes with the backend and frontend test suites, Terraform formatting and validation, the GitHub Actions pipeline, and manual testing of the deployed application.
