-- Meeting Momentum relational schema (PostgreSQL 13+ for built-in gen_random_uuid()).
-- Idempotent: safe to run on every Setup.

BEGIN;

CREATE TABLE IF NOT EXISTS users (
    id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    cognito_sub varchar(64)  NOT NULL UNIQUE,
    email       varchar(320) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS meetings (
    id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    host_id         uuid         NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    title           varchar(200) NOT NULL,
    status          varchar(20)  NOT NULL DEFAULT 'scheduled'
                    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    description     text,        -- meeting agenda
    notes           text,        -- editable meeting notes
    scheduled_start timestamptz  NOT NULL,
    scheduled_end   timestamptz,
    actual_start    timestamptz,
    actual_end      timestamptz,
    zoom_session_id varchar(100),
    CHECK (scheduled_end IS NULL OR scheduled_end >= scheduled_start),
    CHECK (actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start)
);

CREATE TABLE IF NOT EXISTS meeting_participants (
    meeting_id uuid        NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       varchar(20) NOT NULL DEFAULT 'member'
               CHECK (role IN ('owner', 'member')),
    joined_at  timestamptz,
    left_at    timestamptz,
    PRIMARY KEY (meeting_id, user_id),
    CHECK (left_at IS NULL OR joined_at IS NULL OR left_at >= joined_at)
);

CREATE TABLE IF NOT EXISTS decisions (
    id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id   uuid         NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    title        varchar(200) NOT NULL,
    description  text,
    date_created timestamptz  NOT NULL DEFAULT now()
);

-- "Overdue" is computed, not stored: status <> 'done' AND due_date < now().
CREATE TABLE IF NOT EXISTS action_items (
    id              uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id      uuid         NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    assignee_id     uuid         REFERENCES users (id) ON DELETE SET NULL,
    title           varchar(200) NOT NULL,
    description     text,
    status          varchar(20)  NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'in_progress', 'done')),
    date_created    timestamptz  NOT NULL DEFAULT now(),
    due_date        timestamptz,
    completion_date timestamptz,
    CHECK ((status = 'done') = (completion_date IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS recordings (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id       uuid        NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    s3_key           text        NOT NULL UNIQUE,
    status           varchar(20) NOT NULL DEFAULT 'uploaded'
                     CHECK (status IN ('uploaded', 'transcribing', 'transcribed', 'failed')),
    duration_seconds integer     CHECK (duration_seconds IS NULL OR duration_seconds >= 0)
);

CREATE TABLE IF NOT EXISTS transcripts (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    recording_id uuid        NOT NULL REFERENCES recordings (id) ON DELETE CASCADE,
    content      text,
    status       varchar(20) NOT NULL DEFAULT 'pending_review'
                 CHECK (status IN ('pending_review', 'approved', 'failed'))
);

-- One summary per transcript.
CREATE TABLE IF NOT EXISTS summaries (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transcript_id uuid NOT NULL UNIQUE REFERENCES transcripts (id) ON DELETE CASCADE,
    summary_text  text NOT NULL
);

-- Foreign-key lookups (Postgres does not index FK columns automatically).
CREATE INDEX IF NOT EXISTS idx_meetings_host_id             ON meetings (host_id);
CREATE INDEX IF NOT EXISTS idx_meetings_scheduled_start     ON meetings (scheduled_start);
CREATE INDEX IF NOT EXISTS idx_meeting_participants_user_id ON meeting_participants (user_id);
CREATE INDEX IF NOT EXISTS idx_decisions_meeting_id         ON decisions (meeting_id);
CREATE INDEX IF NOT EXISTS idx_action_items_meeting_id      ON action_items (meeting_id);
CREATE INDEX IF NOT EXISTS idx_action_items_assignee_status ON action_items (assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_recordings_meeting_id        ON recordings (meeting_id);
CREATE INDEX IF NOT EXISTS idx_transcripts_recording_id     ON transcripts (recording_id);

COMMIT;
