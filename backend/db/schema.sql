-- Meeting Momentum: initial PostgreSQL application schema.
-- Run once against an EMPTY application database using a migration role.
-- Execute once through a migration runner; existing databases need ALTER migrations.
-- PostgreSQL 14+; no extensions or conferencing-provider dependencies.
BEGIN;
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    cognito_sub text NOT NULL UNIQUE CHECK (btrim(cognito_sub) <> ''),
    display_name text NOT NULL CHECK (btrim(display_name) <> ''),
    email text NOT NULL CHECK (btrim(email) <> ''),
    user_type text NOT NULL DEFAULT 'team_member' CHECK (user_type IN ('meeting_owner', 'team_member')),
    notification_email text,
    notifications_enabled boolean NOT NULL DEFAULT FALSE,
    -- This user's SNS email subscription. Its filter policy matches only
    -- messages addressed to this user's id.
    sns_subscription_arn text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (notification_email IS NULL OR btrim(notification_email) <> ''),
    CHECK (NOT notifications_enabled OR notification_email IS NOT NULL)
);
CREATE TABLE meetings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    owner_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    title text NOT NULL CHECK (btrim(title) <> ''),
    description text NOT NULL DEFAULT '',
    agenda text NOT NULL DEFAULT '',
    notes text NOT NULL DEFAULT '',
    starts_at timestamptz NOT NULL,
    ends_at timestamptz,
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    archived_at timestamptz,
    -- Set once deletion begins; the meeting is read-only until cleanup finishes.
    deletion_started_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at IS NULL OR ends_at > starts_at)
);
-- Membership, not attendance intervals. Rejoining does not create another row.
-- Include the owner as a participant when creating the meeting, in one transaction.
CREATE TABLE meeting_participants (
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (meeting_id, user_id)
);
CREATE TABLE decisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    author_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    description text NOT NULL CHECK (btrim(description) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- S3 stores bytes; PostgreSQL stores references and upload metadata.
CREATE TABLE uploaded_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    uploaded_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('recording', 'document')),
    original_name text NOT NULL CHECK (btrim(original_name) <> ''),
    content_type text NOT NULL CHECK (btrim(content_type) <> ''),
    size_bytes bigint CHECK (size_bytes >= 0),
    duration_seconds numeric(12, 3) CHECK (duration_seconds >= 0),
    s3_bucket text NOT NULL CHECK (btrim(s3_bucket) <> ''),
    s3_key text NOT NULL CHECK (btrim(s3_key) <> ''),
    upload_status text NOT NULL DEFAULT 'pending' CHECK (upload_status IN ('pending', 'uploaded', 'failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (s3_bucket, s3_key),
    UNIQUE (id, meeting_id)
);
-- One row per AI attempt. Keep original and human-reviewed text separately.
-- Transcript timing/speaker JSON can live in a private S3 object referenced below.
CREATE TABLE ai_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    requested_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('transcript', 'summary')),
    service text NOT NULL,
    model_id text,
    input_file_id uuid,
    input_result_id uuid,
    input_text text,
    external_job_id text,
    processing_status text NOT NULL DEFAULT 'queued' CHECK (processing_status IN ('queued', 'processing', 'succeeded', 'failed')),
    result_text text,
    result_s3_bucket text,
    result_s3_key text,
    error_message text,
    review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewed_text text,
    reviewed_by uuid REFERENCES users (id) ON DELETE RESTRICT,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, meeting_id),
    FOREIGN KEY (input_file_id, meeting_id) REFERENCES uploaded_files (id, meeting_id) ON DELETE RESTRICT,
    FOREIGN KEY (input_result_id, meeting_id) REFERENCES ai_results (id, meeting_id) ON DELETE RESTRICT,
    CHECK (input_result_id IS NULL OR input_result_id <> id),
    CHECK ((kind = 'transcript' AND service = 'transcribe' AND input_file_id IS NOT NULL) OR (kind = 'summary' AND service = 'bedrock' AND input_text IS NOT NULL AND btrim(input_text) <> '')),
    CHECK (processing_status <> 'succeeded' OR (result_text IS NOT NULL AND btrim(result_text) <> '')),
    CHECK (processing_status <> 'failed' OR (error_message IS NOT NULL AND btrim(error_message) <> '')),
    CHECK ((result_s3_bucket IS NULL AND result_s3_key IS NULL) OR (result_s3_bucket IS NOT NULL AND btrim(result_s3_bucket) <> '' AND result_s3_key IS NOT NULL AND btrim(result_s3_key) <> '')),
    CHECK ((review_status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (review_status IN ('approved', 'rejected') AND processing_status = 'succeeded' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
    CHECK (review_status <> 'approved' OR (reviewed_text IS NOT NULL AND btrim(reviewed_text) <> ''))
);
-- Suggestions are not assignments. NULL owner/date means unresolved, not invented.
CREATE TABLE action_item_drafts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    source_result_id uuid NOT NULL,
    original_description text NOT NULL CHECK (btrim(original_description) <> ''),
    suggested_owner_text text,
    suggested_due_text text,
    description text NOT NULL CHECK (btrim(description) <> ''),
    assignee_id uuid REFERENCES users (id) ON DELETE RESTRICT,
    due_at timestamptz,
    review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'accepted', 'rejected')),
    reviewed_by uuid REFERENCES users (id) ON DELETE RESTRICT,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, meeting_id),
    FOREIGN KEY (source_result_id, meeting_id) REFERENCES ai_results (id, meeting_id) ON DELETE RESTRICT,
    CHECK ((review_status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (review_status IN ('accepted', 'rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
    CHECK (review_status <> 'accepted' OR (assignee_id IS NOT NULL AND due_at IS NOT NULL))
);
CREATE TABLE action_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    created_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    assignee_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    description text NOT NULL CHECK (btrim(description) <> ''),
    due_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
    progress_notes text NOT NULL DEFAULT '',
    completed_at timestamptz,
    source_draft_id uuid UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (source_draft_id, meeting_id) REFERENCES action_item_drafts (id, meeting_id) ON DELETE RESTRICT,
    CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR (status <> 'completed' AND completed_at IS NULL)),
    CHECK (completed_at IS NULL OR completed_at >= created_at)
);
-- Tracks intended delivery and its AWS schedule; it does not send notifications.
-- 'sent' means SNS accepted the message for delivery, never that it was read.
CREATE TABLE reminders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    action_item_id uuid NOT NULL REFERENCES action_items (id) ON DELETE RESTRICT,
    recipient_id uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    scheduled_for timestamptz NOT NULL,
    scheduler_name text UNIQUE,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scheduled', 'sent', 'failed', 'cancelled')),
    sent_at timestamptz,
    error_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (action_item_id, recipient_id, scheduled_for),
    CHECK ((status = 'sent' AND sent_at IS NOT NULL) OR (status <> 'sent' AND sent_at IS NULL)),
    CHECK (status <> 'scheduled' OR (scheduler_name IS NOT NULL AND btrim(scheduler_name) <> '')),
    CHECK (status <> 'failed' OR (error_message IS NOT NULL AND btrim(error_message) <> ''))
);
-- One Chime SDK call per row. At most one call per meeting is live at a time.
CREATE TABLE video_calls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
    meeting_id uuid NOT NULL REFERENCES meetings (id) ON DELETE RESTRICT,
    started_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    chime_meeting_id text NOT NULL UNIQUE CHECK (btrim(chime_meeting_id) <> ''),
    chime_meeting_arn text NOT NULL CHECK (btrim(chime_meeting_arn) <> ''),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
    recording_status text NOT NULL DEFAULT 'none' CHECK (recording_status IN ('none', 'recording', 'processing', 'ready', 'failed')),
    capture_pipeline_id text,
    capture_pipeline_arn text,
    concatenation_pipeline_id text,
    recording_file_id uuid,
    ended_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (recording_file_id, meeting_id) REFERENCES uploaded_files (id, meeting_id) ON DELETE RESTRICT,
    CHECK ((status = 'ended') = (ended_at IS NOT NULL)),
    CHECK (recording_status <> 'ready' OR recording_file_id IS NOT NULL),
    CHECK (recording_status = 'none' OR capture_pipeline_id IS NOT NULL)
);
CREATE UNIQUE INDEX video_calls_one_active_idx ON video_calls (meeting_id) WHERE status = 'active';
CREATE INDEX video_calls_meeting_idx ON video_calls (meeting_id, created_at DESC);
CREATE INDEX video_calls_capture_idx ON video_calls (capture_pipeline_id);
CREATE INDEX video_calls_concatenation_idx ON video_calls (concatenation_pipeline_id);
CREATE INDEX meetings_owner_start_idx ON meetings (owner_id, starts_at DESC);
CREATE INDEX meetings_start_idx ON meetings (starts_at DESC);
CREATE INDEX participants_user_idx ON meeting_participants (user_id, meeting_id);
CREATE INDEX decisions_meeting_idx ON decisions (meeting_id, created_at);
CREATE INDEX files_meeting_idx ON uploaded_files (meeting_id);
CREATE INDEX ai_results_meeting_idx ON ai_results (meeting_id, created_at DESC);
CREATE INDEX ai_results_input_file_idx ON ai_results (input_file_id);
CREATE INDEX ai_results_input_result_idx ON ai_results (input_result_id);
CREATE INDEX drafts_source_idx ON action_item_drafts (source_result_id);
CREATE INDEX drafts_meeting_review_idx ON action_item_drafts (meeting_id, review_status);
CREATE INDEX action_items_meeting_idx ON action_items (meeting_id);
CREATE INDEX action_items_assignee_due_idx ON action_items (assignee_id, due_at)
WHERE
    status IN ('open', 'in_progress');
CREATE INDEX reminders_action_idx ON reminders (action_item_id);
-- Let the database maintain updated_at, rather than relying on every API handler.
CREATE FUNCTION set_updated_at ()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
END;
$$;
DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['users', 'meetings', 'decisions', 'uploaded_files', 'ai_results', 'action_item_drafts', 'action_items', 'reminders', 'video_calls'] LOOP
        EXECUTE format('CREATE TRIGGER maintain_updated_at BEFORE UPDATE ON %I '
            'FOR EACH ROW EXECUTE FUNCTION set_updated_at()', table_name);
    END LOOP;
END;
$$;
-- Overdue is calculated from time, not persisted as a status that becomes stale.
CREATE VIEW overdue_action_items AS
SELECT
    *
FROM
    action_items
WHERE
    status IN ('open', 'in_progress')
    AND due_at < now();
COMMIT;
