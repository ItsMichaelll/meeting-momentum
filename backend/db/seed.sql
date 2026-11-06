-- Sample application data for a fresh database.
-- These Cognito subjects are placeholders, not usable sign-in accounts.
BEGIN;

INSERT INTO users (
    id, cognito_sub, display_name, email, user_type
) VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'sample-owner', 'Prof. Zaharkin',
        'prof@example.com', 'meeting_owner'
    ),
    (
        '22222222-2222-4222-8222-222222222222',
        'sample-member-1', 'Michael Camerato',
        'michael@example.com', 'team_member'
    ),
    (
        '55555555-5555-4555-8555-555555555555',
        'sample-member-2', 'Gary Shadders',
        'gary@example.com', 'team_member'
    ),
    (
        '66666666-6666-4666-8666-666666666666',
        'sample-member-3', 'Aaron Cheng',
        'aaron@example.com', 'team_member'
    ),
    (
        '77777777-7777-4777-8777-777777777777',
        'sample-member-4', 'Dudi Kiir',
        'dudi@example.com', 'team_member'
    );

INSERT INTO meetings (
    id, owner_id, title, agenda, notes, starts_at, ends_at, status
) VALUES
    (
        '33333333-3333-4333-8333-333333333333',
        '11111111-1111-4111-8111-111111111111',
        'Meeting title #1',
        'Meeting agenda #1',
        '',
        now() + interval '1 day',
        now() + interval '1 day 1 hour',
        'scheduled'
    ),
    (
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        'Meeting title #2',
        'Meeting agenda #2',
        'Meeting notes #2',
        now() - interval '2 days',
        now() - interval '2 days' + interval '30 minutes',
        'completed'
    ),
    (
        '77777777-7777-4777-8777-777777777777',
        '11111111-1111-4111-8111-111111111111',
        'Meeting title #3',
        'Meeting agenda #3',
        '',
        now() + interval '3 days',
        now() + interval '3 days 45 minutes',
        'scheduled'
    );

-- All five sample users participate in all three meetings.
INSERT INTO meeting_participants (meeting_id, user_id)
SELECT meeting.id, member.id
FROM meetings AS meeting
CROSS JOIN users AS member
WHERE meeting.id IN (
    '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444',
    '77777777-7777-4777-8777-777777777777'
)
AND member.id IN (
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '55555555-5555-4555-8555-555555555555',
    '66666666-6666-4666-8666-666666666666',
    '77777777-7777-4777-8777-777777777777'
);

INSERT INTO decisions (
    id, meeting_id, author_id, description, created_at
) VALUES
    (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        'Decision #1',
        now() - interval '2 days' + interval '10 minutes'
    ),
    (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        '44444444-4444-4444-8444-444444444444',
        '22222222-2222-4222-8222-222222222222',
        'Decision #2',
        now() - interval '2 days' + interval '15 minutes'
    ),
    (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        '44444444-4444-4444-8444-444444444444',
        '55555555-5555-4555-8555-555555555555',
        'Decision #3',
        now() - interval '2 days' + interval '20 minutes'
    );

INSERT INTO action_items (
    id, meeting_id, created_by, assignee_id,
    description, due_at, status, completed_at, created_at
) VALUES
    (
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'Action item #1',
        now() + interval '18 hours',
        'open',
        NULL,
        now() - interval '1 day'
    ),
    (
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        '55555555-5555-4555-8555-555555555555',
        'Action item #2',
        now() - interval '4 hours',
        'open',
        NULL,
        now() - interval '1 day'
    ),
    (
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        '66666666-6666-4666-8666-666666666666',
        'Action item #3',
        now() + interval '2 days',
        'in_progress',
        NULL,
        now() - interval '1 day'
    ),
    (
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'Action item #4',
        now() - interval '1 hour',
        'completed',
        now() - interval '2 hours',
        now() - interval '1 day'
    ),
    (
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5',
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        '77777777-7777-4777-8777-777777777777',
        'Action item #5',
        now() + interval '2 days 12 hours',
        'open',
        NULL,
        now() - interval '1 day'
    );

COMMIT;