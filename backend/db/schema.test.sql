-- Run ONLY in an isolated test database after schema.sql.
-- Fixtures are synthetic and all changes are rolled back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.expect_failure (command text, expected_state text)
    RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
    actual_state text;
BEGIN
    BEGIN
        EXECUTE command;
    EXCEPTION
        WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE;
            IF actual_state = ANY (string_to_array(expected_state, ',')) THEN
                RAISE NOTICE 'PASS: rejected (%)', expected_state;
                RETURN;
                END IF;
                RAISE EXCEPTION 'Wrong error: expected %, got %: %', expected_state, actual_state, SQLERRM;
    END;
    RAISE EXCEPTION 'Expected rejection %, but succeeded: %', expected_state, command;
END;
$$;
INSERT INTO users (id, cognito_sub, display_name, email)
VALUES
    ('00000000-0000-0000-0000-000000000001', 'test-only-owner', 'Owner', 'owner@example.invalid'),
    ('00000000-0000-0000-0000-000000000002', 'test-only-member', 'Member', 'member@example.invalid');
INSERT INTO meetings (id, owner_id, title, starts_at)
VALUES
    ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'Planning', now()),
    ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000001', 'Review', now());
INSERT INTO meeting_participants (meeting_id, user_id)
VALUES
    ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001'),
    ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000002');
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO users (cognito_sub, display_name, email)
            VALUES ('test-only-owner', 'Duplicate', 'other@example.invalid') $q$, '23505');
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO meeting_participants
            VALUES ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000002', now()) $q$, '23505');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            meetings
        SET
            ends_at = starts_at - interval '1 hour'
            WHERE
                id = '00000000-0000-0000-0000-000000000101' $q$, '23514');
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO decisions (meeting_id, author_id, description)
            VALUES ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000999', 'Missing author') $q$, '23503');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            users
        SET
            notifications_enabled = TRUE
            WHERE
                cognito_sub = 'test-only-owner' $q$, '23514');
INSERT INTO uploaded_files (id, meeting_id, uploaded_by, kind, original_name, content_type, s3_bucket, s3_key, upload_status)
    VALUES ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'recording', 'sample.mp4', 'video/mp4', 'test-only', 'recordings/sample.mp4', 'uploaded');
INSERT INTO ai_results (id, meeting_id, requested_by, kind, service, input_file_id, processing_status, result_text)
    VALUES ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'transcript', 'transcribe', '00000000-0000-0000-0000-000000000201', 'succeeded', 'Original transcript');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            ai_results
        SET
            review_status = 'approved'
            WHERE
                id = '00000000-0000-0000-0000-000000000301' $q$, '23514');
UPDATE
    ai_results
SET
    review_status = 'approved',
    reviewed_text = 'Corrected transcript',
    reviewed_by = '00000000-0000-0000-0000-000000000001',
    reviewed_at = now()
WHERE
    id = '00000000-0000-0000-0000-000000000301';
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO ai_results (meeting_id, requested_by, kind, service, input_file_id)
            VALUES ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000001', 'transcript', 'transcribe', '00000000-0000-0000-0000-000000000201') $q$, '23503');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            ai_results
        SET
            service = 'bedrock'
            WHERE
                id = '00000000-0000-0000-0000-000000000301' $q$, '23514');
INSERT INTO ai_results (id, meeting_id, requested_by, kind, service, input_result_id, input_text, processing_status, result_text)
    VALUES ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'summary', 'bedrock', '00000000-0000-0000-0000-000000000301', 'Corrected transcript', 'succeeded', 'Summary');
INSERT INTO action_item_drafts (id, meeting_id, source_result_id, original_description, description)
    VALUES ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000302', 'Prepare notes', 'Prepare reviewed notes');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            action_item_drafts
        SET
            review_status = 'accepted', reviewed_by = '00000000-0000-0000-0000-000000000001', reviewed_at = now()
        WHERE
            id = '00000000-0000-0000-0000-000000000401' $q$, '23514');
UPDATE
    action_item_drafts
SET
    review_status = 'accepted',
    reviewed_by = '00000000-0000-0000-0000-000000000001',
    reviewed_at = now(),
    assignee_id = '00000000-0000-0000-0000-000000000002',
    due_at = now() - interval '1 hour'
WHERE
    id = '00000000-0000-0000-0000-000000000401';
INSERT INTO action_items (id, meeting_id, created_by, assignee_id, description, due_at, source_draft_id)
SELECT
    '00000000-0000-0000-0000-000000000501',
    meeting_id,
    reviewed_by,
    assignee_id,
    description,
    due_at,
    id
FROM
    action_item_drafts
WHERE
    id = '00000000-0000-0000-0000-000000000401';
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO action_items (meeting_id, created_by, assignee_id, description, due_at, source_draft_id)
        SELECT
            meeting_id, created_by, assignee_id, description, due_at, source_draft_id FROM action_items
            WHERE
                id = '00000000-0000-0000-0000-000000000501' $q$, '23505');
SELECT
    pg_temp.expect_failure ($q$ UPDATE
            action_items
        SET
            status = 'completed'
            WHERE
                id = '00000000-0000-0000-0000-000000000501' $q$, '23514');
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT
        FROM
            overdue_action_items
        WHERE
            id = '00000000-0000-0000-0000-000000000501') THEN
    RAISE EXCEPTION 'Overdue view omitted an overdue open item';
END IF;
    RAISE NOTICE 'PASS: overdue open item is visible';
END
$$;
UPDATE
    action_items
SET
    status = 'completed',
    completed_at = now()
WHERE
    id = '00000000-0000-0000-0000-000000000501';
DO $$
BEGIN
    IF EXISTS (
        SELECT
        FROM
            overdue_action_items
        WHERE
            id = '00000000-0000-0000-0000-000000000501') THEN
    RAISE EXCEPTION 'Overdue view included a completed item';
END IF;
    RAISE NOTICE 'PASS: completed item leaves overdue view';
END
$$;
UPDATE
    meetings
SET
    updated_at = '2000-01-01'
WHERE
    id = '00000000-0000-0000-0000-000000000101';
DO $$
BEGIN
    IF EXISTS (
        SELECT
        FROM
            meetings
        WHERE
            updated_at < '2020-01-01') THEN
    RAISE EXCEPTION 'updated_at trigger did not run';
END IF;
    RAISE NOTICE 'PASS: updated_at is maintained by the database';
END
$$;
SELECT
    pg_temp.expect_failure ($q$ INSERT INTO reminders (action_item_id, recipient_id, scheduled_for, status)
            VALUES ('00000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-000000000002', now(), 'scheduled') $q$, '23514');
SELECT
    pg_temp.expect_failure ($q$ DELETE FROM meetings
        WHERE id = '00000000-0000-0000-0000-000000000101'
            -- PostgreSQL 18 reports restrict_violation; earlier versions use foreign_key_violation.
            $q$, '23503,23001');
ROLLBACK;
\echo 'PASS: schema validation completed; all fixtures rolled back.'
