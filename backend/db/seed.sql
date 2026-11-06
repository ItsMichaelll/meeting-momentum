-- Sample records for a fresh database. These subjects are not Cognito accounts.
-- Signed-in users only see meetings linked to their actual Cognito subject.
BEGIN;

INSERT INTO users (id, cognito_sub, display_name, email, user_type) VALUES
    ('11111111-1111-4111-8111-111111111111', 'sample-owner', 'Sample Owner', 'owner@example.com', 'meeting_owner'),
    ('22222222-2222-4222-8222-222222222222', 'sample-participant', 'Sample Participant', 'participant@example.com', 'team_member');

INSERT INTO meetings (id, owner_id, title, agenda, starts_at, ends_at, status) VALUES
    (
        '33333333-3333-4333-8333-333333333333',
        '11111111-1111-4111-8111-111111111111',
        'Sample: Sprint planning',
        'Review the backlog and assign work for the next sprint.',
        now() + interval '1 day',
        now() + interval '1 day 1 hour',
        'scheduled'
    ),
    (
        '44444444-4444-4444-8444-444444444444',
        '11111111-1111-4111-8111-111111111111',
        'Sample: Yaaaaaaaay meeting',
        'celebrate!!!111!1111',
        now() - interval '1 day',
        now() - interval '1 day' + interval '30 minutes',
        'completed'
    );

INSERT INTO meeting_participants (meeting_id, user_id) VALUES
    ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111'),
    ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222'),
    ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111'),
    ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222');

COMMIT;
