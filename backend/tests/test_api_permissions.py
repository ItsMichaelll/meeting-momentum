"""API authorization against a disposable PostgreSQL schema, never AWS.

Run with MM_RUN_DATABASE_TESTS=true and standard PGHOST/PGPORT/PGUSER/
PGPASSWORD/PGDATABASE settings. The fixture schema is removed after the suite.
"""

import base64
from datetime import datetime
import importlib.util
import io
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, call, patch
from uuid import uuid4


BACKEND = Path(__file__).resolve().parents[1]
RUN_DATABASE = os.environ.get("MM_RUN_DATABASE_TESTS") == "true"
OWNER = "11111111-1111-4111-8111-111111111111"
MEMBER = "22222222-2222-4222-8222-222222222222"
OUTSIDER = "33333333-3333-4333-8333-333333333333"
OTHER_OWNER = "44444444-4444-4444-8444-444444444444"
MEETING = "55555555-5555-4555-8555-555555555555"
OTHER_MEETING = "66666666-6666-4666-8666-666666666666"
ITEM = "77777777-7777-4777-8777-777777777777"


def aws_error(code, operation):
    # Imported here so the module still loads, and skips, without botocore.
    from botocore.exceptions import ClientError

    return ClientError({"Error": {"Code": code}}, operation)


def event(method, path, subject="owner", body=None):
    result = {
        "httpMethod": method,
        "resource": path,
        "requestContext": {
            "authorizer": {
                "claims": {
                    "sub": subject,
                    "email": subject + "@example.com",
                    "name": subject.title(),
                }
            }
        },
    }
    if body is not None:
        result["body"] = json.dumps(body)
    return result


@unittest.skipUnless(
    RUN_DATABASE, "Set MM_RUN_DATABASE_TESTS=true for PostgreSQL API tests"
)
class ApiPermissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import psycopg2
        from psycopg2 import sql

        # Fail loudly, not skip, when CI requests database testing but setup fails.
        spec = importlib.util.spec_from_file_location(
            "permissions_handler", BACKEND / "Handler.py"
        )
        cls.handler = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.handler)
        # TranscribeEvents imports Handler by name, as it does inside Lambda.
        sys.path.insert(0, str(BACKEND))
        spec = importlib.util.spec_from_file_location(
            "transcribe_events", BACKEND / "TranscribeEvents.py"
        )
        cls.events = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.events)
        spec = importlib.util.spec_from_file_location(
            "reminder_sender", BACKEND / "Reminders.py"
        )
        cls.reminders = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.reminders)
        spec = importlib.util.spec_from_file_location(
            "video_events", BACKEND / "VideoEvents.py"
        )
        cls.video_events = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.video_events)
        cls.db = psycopg2.connect("")
        cls.schema = "api_test_" + uuid4().hex
        cls.db.autocommit = True
        with cls.db.cursor() as cur:
            cur.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(cls.schema)))
            cur.execute(
                sql.SQL("SET search_path TO {}").format(sql.Identifier(cls.schema))
            )
            cur.execute((BACKEND / "db/schema.sql").read_text())
        cls.db.autocommit = False

    @classmethod
    def tearDownClass(cls):
        from psycopg2 import sql

        cls.db.rollback()
        cls.db.autocommit = True
        with cls.db.cursor() as cur:
            cur.execute(
                sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(cls.schema))
            )
        cls.db.close()

    def setUp(self):
        with self.db, self.db.cursor() as cur:
            cur.execute("TRUNCATE users CASCADE")
            for user_id, subject, role in [
                (OWNER, "owner", "meeting_owner"),
                (MEMBER, "member", "team_member"),
                (OUTSIDER, "outsider", "team_member"),
                (OTHER_OWNER, "other-owner", "meeting_owner"),
            ]:
                cur.execute(
                    "INSERT INTO users(id, cognito_sub, display_name, email, user_type) VALUES (%s,%s,%s,%s,%s)",
                    (
                        user_id,
                        subject,
                        subject.title(),
                        subject + "@example.com",
                        role,
                    ),
                )
            for meeting_id, owner, title in [
                (MEETING, OWNER, "Our meeting"),
                (OTHER_MEETING, OTHER_OWNER, "Private meeting"),
            ]:
                cur.execute(
                    "INSERT INTO meetings(id,owner_id,title,starts_at,ends_at) VALUES(%s,%s,%s,now(),now()+interval '1 hour')",
                    (meeting_id, owner, title),
                )
            # Owner access must work even if an old record lacks owner membership.
            cur.execute(
                "INSERT INTO meeting_participants(meeting_id,user_id) VALUES(%s,%s)",
                (MEETING, MEMBER),
            )
            cur.execute(
                "INSERT INTO action_items(id,meeting_id,created_by,assignee_id,description,due_at) VALUES(%s,%s,%s,%s,'Assigned work',now()+interval '1 day')",
                (ITEM, MEETING, OWNER, MEMBER),
            )
        self.connection_patch = patch.object(
            self.handler, "_get_conn", return_value=self.db
        )
        self.connection_patch.start()
        self.addCleanup(self.connection_patch.stop)
        # Reminder calls go to these fakes; no test reaches SNS or Scheduler.
        self.sns = MagicMock()
        self.sns.subscribe.side_effect = lambda **_: {
            "SubscriptionArn": f"arn:aws:sns:us-east-1:111111111111:reminders:{uuid4()}"
        }
        self.set_confirmation("true")
        self.scheduler = MagicMock()
        for target in (self.handler, self.reminders.Handler):
            for name, client in (("_sns", self.sns), ("_scheduler", self.scheduler)):
                fake = patch.object(target, name, return_value=client)
                fake.start()
                self.addCleanup(fake.stop)
        settings = patch.dict(
            os.environ,
            {
                "REMINDER_TOPIC_ARN": "arn:aws:sns:us-east-1:111111111111:reminders",
                "REMINDER_SCHEDULE_GROUP": "reminders",
                "REMINDER_SCHEDULER_ROLE_ARN": "arn:aws:iam::111111111111:role/scheduler",
                "REMINDER_FUNCTION_ARN": "arn:aws:lambda:us-east-1:111111111111:function:reminders",
                "SITE_URL": "http://site.example",
            },
        )
        settings.start()
        self.addCleanup(settings.stop)

    def set_confirmation(self, pending):
        self.sns.get_subscription_attributes.side_effect = None
        self.sns.get_subscription_attributes.return_value = {
            "Attributes": {"PendingConfirmation": pending}
        }

    def call(self, method, path, subject="owner", body=None):
        result = self.handler.lambda_handler(event(method, path, subject, body), None)
        return result["statusCode"], json.loads(result["body"])

    def scalar(self, query, params=()):
        with self.db, self.db.cursor() as cur:
            cur.execute(query, params)
            return cur.fetchone()[0]

    def video_clients(self):
        """Fake Chime clients that still enforce the real AWS request shapes."""
        import boto3
        from botocore.validate import ParamValidator

        def checked(service, operation, result):
            model = boto3.client(
                service,
                region_name="us-east-1",
                aws_access_key_id="test",
                aws_secret_access_key="test",
            ).meta.service_model.operation_model(operation)

            def call(**params):
                report = ParamValidator().validate(params, model.input_shape)
                self.assertFalse(report.has_errors(), report.generate_report())
                return result

            return MagicMock(side_effect=call)

        arn = "arn:aws:chime:us-east-1:111111111111:meeting/chime-meeting"
        chime = MagicMock()
        chime.create_meeting = checked(
            "chime-sdk-meetings",
            "CreateMeeting",
            {"Meeting": {"MeetingId": "chime-meeting", "MeetingArn": arn}},
        )
        chime.get_meeting.return_value = {
            "Meeting": {"MeetingId": "chime-meeting", "MeetingArn": arn}
        }
        chime.create_attendee = checked(
            "chime-sdk-meetings",
            "CreateAttendee",
            {"Attendee": {"AttendeeId": "attendee", "JoinToken": "token"}},
        )
        pipelines = MagicMock()
        pipelines.create_media_capture_pipeline = checked(
            "chime-sdk-media-pipelines",
            "CreateMediaCapturePipeline",
            {
                "MediaCapturePipeline": {
                    "MediaPipelineId": "capture-id",
                    "MediaPipelineArn": "arn:aws:chime:us-east-1:111111111111:media-pipeline/capture-id",
                }
            },
        )
        pipelines.create_media_concatenation_pipeline = checked(
            "chime-sdk-media-pipelines",
            "CreateMediaConcatenationPipeline",
            {"MediaConcatenationPipeline": {"MediaPipelineId": "concat-id"}},
        )
        transcribe = MagicMock()
        s3 = MagicMock()
        fakes = [
            patch.object(self.handler, "_chime", return_value=chime),
            patch.object(self.handler, "_media_pipelines", return_value=pipelines),
            patch.object(self.handler, "_s3", return_value=s3),
            patch.object(self.video_events.Handler, "_get_conn", return_value=self.db),
            patch.object(self.video_events.Handler, "_s3", return_value=s3),
            patch.object(
                self.video_events.Handler, "_transcribe", return_value=transcribe
            ),
            patch.dict(
                os.environ,
                {
                    "AWS_REGION": "us-east-1",
                    "MEDIA_BUCKET": "media",
                    "TRANSCRIPT_BUCKET": "transcripts",
                    "TRANSCRIBE_VOCABULARY": "vocabulary",
                },
            ),
        ]
        for fake in fakes:
            fake.start()
            self.addCleanup(fake.stop)
        return chime, pipelines, transcribe, s3

    def recording_event(self, call_id, meeting_id=MEETING):
        key = f"video-recordings/{meeting_id}/{call_id}/audio/concat-id.mp4"
        return {
            "Records": [
                {
                    "s3": {
                        "bucket": {"name": "media"},
                        "object": {"key": key, "size": 1234},
                    }
                }
            ]
        }

    def test_video_call_access_follows_meeting_roles(self):
        chime, _, _, _ = self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        self.assertEqual(self.call("POST", path, "member")[0], 409)
        self.assertEqual(self.call("POST", path, "outsider")[0], 404)
        status, started = self.call("POST", path)
        self.assertEqual(status, 200)
        status, joined = self.call("POST", path, "member")
        self.assertEqual(status, 200)
        self.assertEqual(joined["callId"], started["callId"])
        chime.create_meeting.assert_called_once()
        self.assertEqual(self.call("DELETE", path, "member")[0], 403)
        self.assertEqual(self.call("POST", f"{path}/recording", "member")[0], 403)
        self.assertTrue(self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["videoCall"]["active"])
        status, ended = self.call("DELETE", path)
        self.assertEqual(status, 200)
        self.assertFalse(ended["meeting"]["videoCall"]["active"])
        chime.delete_meeting.assert_called_once_with(MeetingId="chime-meeting")

    def test_removing_participant_revokes_only_their_chime_attendee(self):
        chime, _, _, _ = self.video_clients()
        path = f"/meetings/{MEETING}"
        self.assertEqual(self.call("POST", f"{path}/video-call")[0], 200)
        self.assertEqual(self.call("POST", f"{path}/video-call", "member")[0], 200)
        chime.list_attendees.side_effect = [
            {
                "Attendees": [{"AttendeeId": "owner-attendee", "ExternalUserId": OWNER}],
                "NextToken": "next-page",
            },
            {"Attendees": [{"AttendeeId": "member-attendee", "ExternalUserId": MEMBER}]},
        ]

        self.assertEqual(self.call("DELETE", f"{path}/participants/{MEMBER}")[0], 200)
        self.assertEqual(
            chime.list_attendees.call_args_list,
            [
                call(MeetingId="chime-meeting", MaxResults=100),
                call(MeetingId="chime-meeting", MaxResults=100, NextToken="next-page"),
            ],
        )
        chime.delete_attendee.assert_called_once_with(
            MeetingId="chime-meeting", AttendeeId="member-attendee"
        )
        self.assertEqual(self.call("POST", f"{path}/video-call", "member")[0], 404)
        self.assertEqual(chime.create_attendee.call_count, 2)
        chime.delete_meeting.assert_not_called()

    def test_bulk_participant_removal_retries_failed_chime_revocation(self):
        chime, _, _, _ = self.video_clients()
        path = f"/meetings/{MEETING}"
        self.assertEqual(self.call("POST", f"{path}/video-call")[0], 200)
        chime.list_attendees.return_value = {
            "Attendees": [{"AttendeeId": "member-attendee", "ExternalUserId": MEMBER}],
        }
        chime.delete_attendee.side_effect = aws_error(
            "ServiceUnavailableException", "DeleteAttendee"
        )

        update = {"participantIds": []}
        self.assertEqual(self.call("PATCH", path, body=update)[0], 503)
        self.assertEqual(self.call("GET", path, "member")[0], 200)

        chime.delete_attendee.side_effect = aws_error(
            "NotFoundException", "DeleteAttendee"
        )
        self.assertEqual(self.call("PATCH", path, body=update)[0], 200)
        self.assertEqual(self.call("GET", path, "member")[0], 404)
        self.assertEqual(chime.delete_attendee.call_count, 2)

    def test_video_recording_becomes_a_transcribed_recording_once(self):
        _, pipelines, transcribe, _ = self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        call_id = self.call("POST", path)[1]["callId"]
        status, data = self.call("POST", f"{path}/recording")
        self.assertEqual(status, 200)
        self.assertEqual(data["meeting"]["videoCall"]["recordingStatus"], "recording")
        self.assertFalse(data["meeting"]["videoCall"]["recordingSetupPending"])
        self.assertEqual(self.call("POST", f"{path}/recording")[0], 200)
        pipelines.create_media_capture_pipeline.assert_called_once()
        pipelines.create_media_concatenation_pipeline.assert_called_once()
        status, data = self.call("DELETE", f"{path}/recording")
        self.assertEqual(status, 200)
        self.assertEqual(data["meeting"]["videoCall"]["recordingStatus"], "processing")
        pipelines.delete_media_capture_pipeline.assert_called_once_with(
            MediaPipelineId="capture-id"
        )
        event_data = self.recording_event(call_id)
        self.assertEqual(self.video_events.lambda_handler(event_data, None)["updated"], 1)
        self.assertEqual(self.video_events.lambda_handler(event_data, None)["updated"], 0)
        transcribe.start_transcription_job.assert_called_once()
        meeting = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]
        self.assertEqual(meeting["videoCall"]["recordingStatus"], "ready")
        self.assertEqual(len(meeting["recordings"]), 1)

    def test_video_recording_setup_resumes_after_timeout(self):
        from botocore.exceptions import ReadTimeoutError

        _, pipelines, transcribe, _ = self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        recording_path = f"{path}/recording"
        call_id = self.call("POST", path)[1]["callId"]
        concatenate = pipelines.create_media_concatenation_pipeline
        create_concatenation = concatenate.side_effect

        # A Lambda timeout interrupts the handler after capture was committed.
        concatenate.side_effect = SystemExit("Lambda timed out")
        with self.assertRaises(SystemExit):
            self.call("POST", recording_path)
        call = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["videoCall"]
        self.assertTrue(call["recordingSetupPending"])
        self.assertEqual(self.call("POST", f"{path}/finalize/{call_id}")[0], 409)

        # A later request can also lose its response from Chime.
        concatenate.side_effect = ReadTimeoutError(endpoint_url="https://chime.test")
        self.assertEqual(self.call("POST", recording_path)[0], 503)
        call = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["videoCall"]
        self.assertTrue(call["recordingSetupPending"])
        pipelines.delete_media_capture_pipeline.assert_not_called()

        concatenate.side_effect = create_concatenation
        status, data = self.call("POST", recording_path)
        self.assertEqual(status, 200)
        self.assertFalse(data["meeting"]["videoCall"]["recordingSetupPending"])
        pipelines.create_media_capture_pipeline.assert_called_once()
        self.assertEqual(concatenate.call_count, 3)
        self.assertEqual(concatenate.call_args.kwargs["ClientRequestToken"], call_id)
        for attempt in concatenate.call_args_list:
            self.assertEqual(attempt, concatenate.call_args)

        self.assertEqual(self.call("DELETE", recording_path)[0], 200)
        self.video_events.lambda_handler(self.recording_event(call_id), None)
        transcribe.start_transcription_job.assert_called_once()
        meeting = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]
        self.assertEqual(meeting["videoCall"]["recordingStatus"], "ready")
        self.assertEqual(len(meeting["recordings"]), 1)

    def test_recording_can_be_finalized_after_stop(self):
        _, pipelines, transcribe, _ = self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        recording_path = f"{path}/recording"
        call_id = self.call("POST", path)[1]["callId"]
        finalize_path = f"{path}/finalize/{call_id}"
        start_capture = self.handler._start_video_capture

        def capture_then_stop(*args):
            start_capture(*args)
            with self.db.cursor(cursor_factory=self.handler.RealDictCursor) as cur:
                meeting = self.handler._meeting(
                    cur, MEETING, OWNER, owner_only=True, lock=True, editing=True
                )
                stopped = self.handler._stop_video_recording(cur, meeting, OWNER)
                self.assertEqual(stopped["statusCode"], 200)
            self.db.commit()

        with patch.object(
            self.handler, "_start_video_capture", side_effect=capture_then_stop
        ):
            self.assertEqual(self.call("POST", recording_path)[0], 409)
        self.assertEqual(self.call("POST", recording_path)[0], 409)
        pipelines.create_media_concatenation_pipeline.assert_not_called()

        status, data = self.call("POST", finalize_path)
        self.assertEqual(status, 200)
        meeting = data["meeting"]
        self.assertTrue(meeting["videoCall"]["active"])
        self.assertEqual(meeting["videoCall"]["recordingStatus"], "processing")
        self.assertEqual(meeting["pendingRecordingFinalizations"], [])
        self.assertEqual(self.call("POST", finalize_path)[0], 200)
        pipelines.create_media_capture_pipeline.assert_called_once()
        pipelines.create_media_concatenation_pipeline.assert_called_once()
        pipelines.delete_media_capture_pipeline.assert_called_once()
        self.video_events.lambda_handler(self.recording_event(call_id), None)
        transcribe.start_transcription_job.assert_called_once()
        self.assertEqual(self.call("POST", finalize_path)[0], 200)
        pipelines.create_media_concatenation_pipeline.assert_called_once()

    def test_ended_call_recording_can_be_finalized_after_new_call_starts(self):
        from botocore.exceptions import ReadTimeoutError

        chime, pipelines, transcribe, _ = self.video_clients()
        meeting_path = f"/meetings/{MEETING}"
        call_path = f"{meeting_path}/video-call"
        recording_path = f"{call_path}/recording"
        call_id = self.call("POST", call_path)[1]["callId"]
        finalize_path = f"{call_path}/finalize/{call_id}"

        concatenate = pipelines.create_media_concatenation_pipeline
        create_concatenation = concatenate.side_effect
        concatenate.side_effect = ReadTimeoutError(endpoint_url="https://chime.test")
        self.assertEqual(self.call("POST", recording_path)[0], 503)
        status, ended = self.call("DELETE", call_path)
        self.assertEqual(status, 200)
        self.assertFalse(ended["meeting"]["videoCall"]["active"])
        self.assertTrue(ended["meeting"]["videoCall"]["recordingSetupPending"])

        chime.create_meeting.side_effect = None
        chime.create_meeting.return_value = {
            "Meeting": {
                "MeetingId": "next-chime-meeting",
                "MeetingArn": "arn:aws:chime:us-east-1:111111111111:meeting/next",
            }
        }
        next_call_id = self.call("POST", call_path)[1]["callId"]
        meeting = self.call("GET", meeting_path)[1]["meeting"]
        self.assertEqual(meeting["videoCall"]["id"], next_call_id)
        self.assertEqual(
            [entry["id"] for entry in meeting["pendingRecordingFinalizations"]],
            [call_id],
        )

        self.assertEqual(self.call("POST", finalize_path, "member")[0], 403)
        other_finalize = f"/meetings/{OTHER_MEETING}/video-call/finalize/{call_id}"
        self.assertEqual(self.call("POST", other_finalize, "other-owner")[0], 404)
        concatenate.side_effect = create_concatenation
        status, data = self.call("POST", finalize_path)
        self.assertEqual(status, 200)
        meeting = data["meeting"]
        self.assertEqual(meeting["videoCall"]["id"], next_call_id)
        self.assertEqual(meeting["videoCall"]["recordingStatus"], "none")
        self.assertEqual(meeting["pendingRecordingFinalizations"], [])
        self.assertEqual(concatenate.call_args_list[0], concatenate.call_args_list[1])
        self.assertEqual(concatenate.call_args.kwargs["ClientRequestToken"], call_id)
        pipelines.create_media_capture_pipeline.assert_called_once()
        pipelines.delete_media_capture_pipeline.assert_not_called()
        self.video_events.lambda_handler(self.recording_event(call_id), None)
        transcribe.start_transcription_job.assert_called_once()

    def test_chime_events_settle_calls_and_failed_recordings(self):
        self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        self.call("POST", path)
        self.call("POST", f"{path}/recording")
        self.video_events.lambda_handler(
            {
                "source": "aws.chime",
                "detail": {
                    "eventType": "chime:MeetingEnded",
                    "meetingId": "chime-meeting",
                },
            },
            None,
        )
        call = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["videoCall"]
        self.assertFalse(call["active"])
        self.assertEqual(call["recordingStatus"], "processing")
        self.video_events.lambda_handler(
            {
                "source": "aws.chime",
                "detail": {
                    "eventType": "chime:MediaPipelinePermanentFailure",
                    "mediaPipelineId": "concat-id",
                },
            },
            None,
        )
        call = self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["videoCall"]
        self.assertEqual(call["recordingStatus"], "failed")

    def test_recordings_upload_only_to_completed_meetings(self):
        storage = MagicMock()
        body = {
            "fileName": "Weekly sync.mp4",
            "contentType": "video/mp4",
            "sizeBytes": 1234,
        }
        path = f"/meetings/{MEETING}/recordings"
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            self.assertEqual(self.call("POST", path, body=body)[0], 409)
            self.call("PATCH", f"/meetings/{MEETING}", body={"status": "cancelled"})
            self.assertEqual(self.call("POST", path, body=body)[0], 409)
        storage.generate_presigned_post.assert_not_called()
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)

    def test_ended_video_call_allows_upload_and_transcription(self):
        _, _, _, s3 = self.video_clients()
        s3.generate_presigned_post.return_value = {
            "url": "https://media.example/",
            "fields": {"key": "k"},
        }
        s3.head_object.return_value = {"ContentLength": 1234}
        transcriber = MagicMock()
        path = f"/meetings/{MEETING}"
        body = {
            "fileName": "Call.mp4",
            "contentType": "video/mp4",
            "sizeBytes": 1234,
        }
        self.call("POST", f"{path}/video-call")
        self.assertEqual(self.call("POST", f"{path}/recordings", body=body)[0], 409)
        status, ended = self.call("DELETE", f"{path}/video-call")
        self.assertEqual(status, 200)
        self.assertEqual(ended["meeting"]["status"], "completed")
        with patch.object(self.handler, "_transcribe", return_value=transcriber):
            status, started = self.call("POST", f"{path}/recordings", body=body)
            self.assertEqual(status, 201)
            finish = f"{path}/recordings/{started['recordingId']}"
            self.assertEqual(self.call("PATCH", finish)[0], 200)
        transcriber.start_transcription_job.assert_called_once()

    def test_chime_end_event_completes_only_scheduled_meetings(self):
        self.video_clients()
        path = f"/meetings/{MEETING}"
        end_event = {
            "source": "aws.chime",
            "detail": {"eventType": "chime:MeetingEnded", "meetingId": "chime-meeting"},
        }
        self.call("POST", f"{path}/video-call")
        self.video_events.lambda_handler(end_event, None)
        self.assertEqual(self.call("GET", path)[1]["meeting"]["status"], "completed")
        self.call("PATCH", path, body={"status": "cancelled"})
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE video_calls SET status = 'active', ended_at = NULL WHERE meeting_id = %s",
                (MEETING,),
            )
        self.video_events.lambda_handler(end_event, None)
        self.assertEqual(self.call("GET", path)[1]["meeting"]["status"], "cancelled")

    def test_deleting_meeting_ends_call_and_discards_late_recording(self):
        chime, _, transcribe, s3 = self.video_clients()
        path = f"/meetings/{MEETING}/video-call"
        call_id = self.call("POST", path)[1]["callId"]
        self.call("POST", f"{path}/recording")
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        chime.delete_meeting.assert_called_once_with(MeetingId="chime-meeting")
        self.assertEqual(self.scalar("SELECT count(*) FROM video_calls"), 0)
        event_data = self.recording_event(call_id)
        self.assertEqual(self.video_events.lambda_handler(event_data, None)["updated"], 0)
        key = event_data["Records"][0]["s3"]["object"]["key"]
        s3.delete_object.assert_called_with(Bucket="media", Key=key)
        transcribe.start_transcription_job.assert_not_called()

    def test_owner_permanently_deletes_meeting_and_linked_records(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO decisions(meeting_id,author_id,description) VALUES(%s,%s,'Decision')",
                (MEETING, OWNER),
            )
            cur.execute(
                "INSERT INTO reminders(action_item_id,recipient_id,scheduled_for) VALUES(%s,%s,now())",
                (ITEM, MEMBER),
            )
        status, _ = self.call("DELETE", f"/meetings/{MEETING}")
        self.assertEqual(status, 200)
        for table in ("meeting_participants", "decisions", "action_items"):
            self.assertEqual(self.scalar(f"SELECT count(*) FROM {table}"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM reminders"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM users"), 4)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 1)
        self.assertEqual(
            self.call("GET", f"/meetings/{OTHER_MEETING}", "other-owner")[0], 200
        )
        self.assertEqual(self.call("GET", f"/meetings/{MEETING}")[0], 404)
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 404)

    def test_deletion_removes_self_linked_ai_results(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO ai_results(meeting_id,requested_by,kind,service,input_text) VALUES(%s,%s,'summary','bedrock','Notes') RETURNING id",
                (MEETING, OWNER),
            )
            first = cur.fetchone()[0]
            cur.execute(
                "INSERT INTO ai_results(meeting_id,requested_by,kind,service,input_text,input_result_id) VALUES(%s,%s,'summary','bedrock','Notes',%s)",
                (MEETING, OWNER, first),
            )
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 0)

    def test_deletion_removes_uploaded_files_from_storage(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO uploaded_files(meeting_id,uploaded_by,kind,original_name,content_type,s3_bucket,s3_key) VALUES(%s,%s,'recording','call.mp4','video/mp4','test-bucket','call.mp4')",
                (MEETING, OWNER),
            )
        storage = MagicMock()
        with patch.object(self.handler, "_s3", return_value=storage):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        storage.delete_object.assert_called_once_with(
            Bucket="test-bucket", Key="call.mp4"
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 1)

    def test_storage_failure_keeps_meeting_and_file_records(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO uploaded_files(meeting_id,uploaded_by,kind,original_name,content_type,s3_bucket,s3_key) VALUES(%s,%s,'recording','call.mp4','video/mp4','test-bucket','call.mp4')",
                (MEETING, OWNER),
            )
        storage = MagicMock()
        storage.delete_object.side_effect = RuntimeError("storage unavailable")
        with patch.object(self.handler, "_s3", return_value=storage):
            status, body = self.call("DELETE", f"/meetings/{MEETING}")
        self.assertEqual(status, 503)
        self.assertIn("try deleting it again", body["message"])
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 1)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)
        self.assertTrue(
            self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["deleting"]
        )

    def test_partial_storage_failure_resumes_without_losing_remaining_files(self):
        first, second = (
            "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        )
        with self.db, self.db.cursor() as cur:
            for file_id in (first, second):
                cur.execute(
                    "INSERT INTO uploaded_files(id,meeting_id,uploaded_by,kind,original_name,content_type,s3_bucket,s3_key,upload_status) VALUES(%s,%s,%s,'recording','call.mp4','video/mp4','test-bucket',%s,'uploaded')",
                    (file_id, MEETING, OWNER, file_id + ".mp4"),
                )
            # A finished transcript of the first recording, with S3 output.
            cur.execute(
                "INSERT INTO ai_results(meeting_id,requested_by,kind,service,input_file_id,external_job_id,processing_status,result_text,result_s3_bucket,result_s3_key) VALUES(%s,%s,'transcript','transcribe',%s,'mm-done','succeeded','Words.','out-bucket','out.json') RETURNING id",
                (MEETING, OWNER, first),
            )
            transcript_id = cur.fetchone()[0]
        storage = MagicMock()
        # Objects are removed in (bucket, key) order: the transcript output,
        # then the first recording; storage then fails on the second.
        storage.delete_object.side_effect = [
            None,
            None,
            RuntimeError("storage unavailable"),
        ]
        with (
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 503)
            # No record is dropped before cleanup succeeds, so the remaining
            # file can never be orphaned; the meeting stays marked instead.
            self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 2)
            self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 1)
            _, details = self.call("GET", f"/meetings/{MEETING}", "member")
            self.assertTrue(details["meeting"]["deleting"])
            _, listed = self.call("GET", "/meetings")
            self.assertTrue(
                next(m for m in listed["meetings"] if m["id"] == MEETING)["deleting"]
            )
            # The meeting is read-only while deletion is unfinished.
            for method, path, subject, body in [
                ("PATCH", f"/meetings/{MEETING}", "owner", {"title": "Renamed"}),
                (
                    "POST",
                    f"/meetings/{MEETING}/participants",
                    "owner",
                    {"userId": OUTSIDER},
                ),
                ("DELETE", f"/meetings/{MEETING}/participants/{MEMBER}", "owner", None),
                ("PATCH", f"/meetings/{MEETING}/recordings/{second}", "owner", None),
                (
                    "POST",
                    f"/meetings/{MEETING}/recordings/{second}/transcripts",
                    "owner",
                    None,
                ),
                (
                    "PATCH",
                    f"/meetings/{MEETING}/transcripts/{transcript_id}",
                    "owner",
                    {"text": "Edited.", "approved": True},
                ),
                ("PATCH", f"/action-items/{ITEM}", "member", {"status": "completed"}),
            ]:
                with self.subTest(method=method, path=path):
                    self.assertEqual(self.call(method, path, subject, body)[0], 409)
            self.assertEqual(self.start_upload()[0], 409)
            storage.generate_presigned_post.assert_not_called()
            self.assertEqual(
                self.scalar("SELECT title FROM meetings WHERE id = %s", (MEETING,)),
                "Our meeting",
            )
            # Retrying repeats cleanup (already-removed objects succeed) and
            # only then removes the records.
            storage.delete_object.side_effect = None
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        keys = [first + ".mp4", second + ".mp4"]
        self.assertEqual(
            [c.kwargs["Key"] for c in storage.delete_object.call_args_list],
            ["out.json", *keys, "out.json", *keys],
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 1)
        self.assertEqual(self.call("GET", f"/meetings/{MEETING}")[0], 404)

    def start_upload(self, subject="owner", **overrides):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE meetings SET status = 'completed' WHERE id = %s", (MEETING,)
            )
        body = {"fileName": "Weekly sync.mp4", "contentType": "video/mp4"}
        body["sizeBytes"] = 1234
        body.update(overrides)
        return self.call("POST", f"/meetings/{MEETING}/recordings", subject, body)

    def test_owner_uploads_recording_and_it_appears_after_confirmation(self):
        storage = MagicMock()
        storage.generate_presigned_post.return_value = {
            "url": "https://media.example/",
            "fields": {"key": "k"},
        }
        storage.head_object.return_value = {"ContentLength": 1234}
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_s3", return_value=storage),
            patch.object(self.handler, "_transcribe", return_value=MagicMock()),
        ):
            status, started = self.start_upload()
            self.assertEqual(status, 201)
            self.assertEqual(started["upload"]["url"], "https://media.example/")
            bucket, key = storage.generate_presigned_post.call_args.args
            self.assertEqual(bucket, "media-bucket")
            self.assertEqual(
                key, f"meetings/{MEETING}/recordings/{started['recordingId']}.mp4"
            )
            self.assertIn(
                ["content-length-range", 1234, 1234],
                storage.generate_presigned_post.call_args.kwargs["Conditions"],
            )
            # Pending uploads are not listed as recordings.
            _, before = self.call("GET", f"/meetings/{MEETING}", "member")
            self.assertEqual(before["meeting"]["recordings"], [])
            path = f"/meetings/{MEETING}/recordings/{started['recordingId']}"
            status, finished = self.call("PATCH", path)
            self.assertEqual(status, 200)
            self.assertEqual(self.call("PATCH", path)[0], 200)
        storage.head_object.assert_called_once_with(Bucket="media-bucket", Key=key)
        recordings = finished["meeting"]["recordings"]
        self.assertEqual(len(recordings), 1)
        self.assertEqual(recordings[0]["fileName"], "Weekly sync.mp4")
        self.assertEqual(recordings[0]["sizeBytes"], 1234)
        self.assertEqual(recordings[0]["uploadedByName"], "Owner")
        _, seen = self.call("GET", f"/meetings/{MEETING}", "member")
        self.assertEqual(seen["meeting"]["recordings"][0]["id"], started["recordingId"])

    def test_only_owner_can_upload_recordings(self):
        storage = MagicMock()
        with (
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            self.assertEqual(self.start_upload("member")[0], 403)
            self.assertEqual(self.start_upload("outsider")[0], 404)
            self.assertEqual(
                self.call(
                    "PATCH", f"/meetings/{MEETING}/recordings/{uuid4()}", "member"
                )[0],
                403,
            )
        storage.generate_presigned_post.assert_not_called()
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)

    def test_invalid_recordings_are_rejected_before_signing(self):
        storage = MagicMock()
        with (
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            for overrides in [
                {"contentType": "video/quicktime"},
                {"fileName": "notes.txt"},
                {"fileName": ""},
                {"sizeBytes": 0},
                {"sizeBytes": 2 * 1024**3 + 1},
                {"sizeBytes": "1234"},
                {"sizeBytes": True},
                {"s3Key": "elsewhere.mp4"},
            ]:
                with self.subTest(overrides=overrides):
                    self.assertEqual(self.start_upload(**overrides)[0], 400)
        storage.generate_presigned_post.assert_not_called()
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)

    def test_unfinished_or_foreign_uploads_cannot_be_confirmed(self):
        from botocore.exceptions import ClientError

        storage = MagicMock()
        storage.generate_presigned_post.return_value = {"url": "u", "fields": {}}
        storage.head_object.side_effect = aws_error("404", "HeadObject")
        with (
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            _, started = self.start_upload()
            path = f"/meetings/{MEETING}/recordings/{started['recordingId']}"
            self.assertEqual(self.call("PATCH", path)[0], 409)
            other = f"/meetings/{OTHER_MEETING}/recordings/{started['recordingId']}"
            self.assertEqual(self.call("PATCH", other, "other-owner")[0], 404)
        self.assertEqual(
            self.scalar("SELECT upload_status FROM uploaded_files"), "pending"
        )

    AWS_ENV = {
        "MEDIA_BUCKET": "media-bucket",
        "TRANSCRIPT_BUCKET": "transcript-bucket",
        "TRANSCRIBE_VOCABULARY": "meeting-vocab",
    }

    def upload(self, transcriber, storage=None):
        """Upload and confirm a recording; returns (recording ID, meeting)."""
        storage = storage or MagicMock()
        storage.generate_presigned_post.return_value = {"url": "u", "fields": {}}
        storage.head_object.return_value = {"ContentLength": 1234}
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_s3", return_value=storage),
            patch.object(self.handler, "_transcribe", return_value=transcriber),
        ):
            _, started = self.start_upload()
            recording_id = started["recordingId"]
            status, data = self.call(
                "PATCH", f"/meetings/{MEETING}/recordings/{recording_id}"
            )
        self.assertEqual(status, 200)
        return recording_id, data["meeting"]

    def add_transcript(self, status="succeeded", text="Raw words."):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO uploaded_files(meeting_id,uploaded_by,kind,original_name,content_type,s3_bucket,s3_key,upload_status) VALUES(%s,%s,'recording','call.mp4','video/mp4','media-bucket',%s,'uploaded') RETURNING id",
                (MEETING, OWNER, f"call-{uuid4().hex}.mp4"),
            )
            file_id = cur.fetchone()[0]
            cur.execute(
                "INSERT INTO ai_results(meeting_id,requested_by,kind,service,input_file_id,external_job_id,processing_status,result_text,result_s3_bucket,result_s3_key) VALUES(%s,%s,'transcript','transcribe',%s,'mm-test',%s,%s,'transcript-bucket','out.json') RETURNING id",
                (
                    MEETING,
                    OWNER,
                    file_id,
                    status,
                    text if status == "succeeded" else None,
                ),
            )
            return str(file_id), str(cur.fetchone()[0])

    def finish_event(self, job_name, status="COMPLETED"):
        return {
            "detail": {
                "TranscriptionJobName": job_name,
                "TranscriptionJobStatus": status,
            }
        }

    def run_event(self, event, storage=None, transcriber=None):
        with (
            patch.object(self.events.Handler, "_get_conn", return_value=self.db),
            patch.object(self.events.Handler, "_s3", return_value=storage),
            patch.object(self.events.Handler, "_transcribe", return_value=transcriber),
        ):
            return self.events.lambda_handler(event, None)

    def test_bedrock_review_flow_requires_confirmed_input_and_assignment(self):
        from botocore.exceptions import ClientError

        import BedrockJobs

        _, transcript_id = self.add_transcript()
        source_path = f"/meetings/{MEETING}/transcripts/{transcript_id}"
        summary_path = f"/meetings/{MEETING}/summaries"
        source = {"transcriptId": transcript_id}
        self.assertEqual(self.call("POST", summary_path, "member", source)[0], 403)
        self.assertEqual(self.call("POST", summary_path, body=source)[0], 409)
        approved_text = "Member agreed to prepare a budget by Friday."
        self.assertEqual(
            self.call(
                "PATCH", source_path, body={"text": approved_text, "approved": True}
            )[0],
            200,
        )

        dispatch = MagicMock()
        dispatch.invoke.side_effect = ClientError(
            {"Error": {"Code": "AccessDeniedException"}}, "Invoke"
        )
        with (
            patch.dict(
                os.environ,
                {
                    "BEDROCK_MODEL_ID": "test-model",
                    "BEDROCK_WORKER_NAME": "test-worker",
                },
            ),
            patch.object(self.handler, "_summary_jobs", return_value=dispatch),
        ):
            status, data = self.call("POST", summary_path, body=source)
            self.assertEqual(status, 202)
            self.assertEqual(data["meeting"]["summaries"][0]["status"], "failed")
            dispatch.invoke.reset_mock(side_effect=True)
            status, data = self.call("POST", summary_path, body=source)
            self.assertEqual(status, 202)
            summary_id = data["meeting"]["summaries"][0]["id"]
            self.assertEqual(data["meeting"]["summaries"][0]["status"], "queued")
            self.assertEqual(self.call("POST", summary_path, body=source)[0], 200)
        dispatch.invoke.assert_called_once()
        job = json.loads(dispatch.invoke.call_args.kwargs["Payload"])
        self.assertEqual(job, {"resultId": summary_id})

        model = MagicMock()
        model.converse.return_value = {
            "stopReason": "end_turn",
            "output": {
                "message": {
                    "content": [
                        {
                            "text": json.dumps(
                                {
                                    "summary": "The team discussed the budget.",
                                    "actionItems": [
                                        {
                                            "description": "Prepare a budget",
                                            "owner": "Member",
                                            "due": "Friday",
                                        }
                                    ],
                                }
                            )
                        }
                    ]
                }
            },
        }
        with (
            patch.object(BedrockJobs.Handler, "_get_conn", return_value=self.db),
            patch.object(BedrockJobs, "_runtime", return_value=model),
        ):
            self.assertTrue(BedrockJobs.lambda_handler(job, None)["updated"])
            self.assertFalse(BedrockJobs.lambda_handler(job, None)["updated"])
        model.converse.assert_called_once()
        self.assertEqual(
            model.converse.call_args.kwargs["messages"][0]["content"][0]["text"],
            approved_text,
        )
        _, data = self.call("GET", f"/meetings/{MEETING}")
        summary = data["meeting"]["summaries"][0]
        draft = summary["drafts"][0]
        self.assertEqual(summary["reviewStatus"], "pending")
        self.assertIsNone(draft["assigneeId"])
        self.assertIsNone(draft["dueAt"])
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 1)
        self.assertEqual(
            self.call("GET", f"/meetings/{MEETING}", "member")[1]["meeting"][
                "summaries"
            ],
            [],
        )

        draft_path = f"/meetings/{MEETING}/action-item-drafts/{draft['id']}"
        edit = {
            "reviewStatus": "pending",
            "description": "Revise the demo plan",
            "assigneeId": MEMBER,
            "dueAt": "2026-12-05T17:00:00Z",
        }
        self.assertEqual(self.call("PATCH", draft_path, "member", edit)[0], 403)
        code, edited = self.call("PATCH", draft_path, body=edit)
        self.assertEqual(code, 200)
        saved_draft = edited["meeting"]["summaries"][0]["drafts"][0]
        self.assertEqual(saved_draft["description"], edit["description"])
        self.assertEqual(saved_draft["assigneeId"], MEMBER)
        self.assertIsNotNone(saved_draft["dueAt"])
        self.assertEqual(
            self.call("PATCH", draft_path, body={**edit, "assigneeId": OUTSIDER})[0],
            400,
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 1)
        assignment = {
            "reviewStatus": "accepted",
            "description": "Prepare the revised budget",
            "assigneeId": MEMBER,
            "dueAt": "2026-12-05T17:00:00Z",
        }
        self.assertEqual(self.call("PATCH", draft_path, body=assignment)[0], 409)
        self.assertEqual(
            self.call(
                "PATCH",
                f"{summary_path}/{summary_id}",
                body={
                    "text": "The team agreed on a budget follow-up.",
                    "approved": True,
                },
            )[0],
            200,
        )
        self.assertEqual(
            self.call("PATCH", draft_path, body={**assignment, "assigneeId": OUTSIDER})[
                0
            ],
            400,
        )
        for status in ("rejected", "rejected", "pending", "pending"):
            self.assertEqual(
                self.call("PATCH", draft_path, body={"reviewStatus": status})[0], 200
            )
        self.assertEqual(
            self.call("PATCH", draft_path, "member", {"reviewStatus": "pending"})[0],
            403,
        )
        for change in (
            {"text": "Stale", "approved": False},
            {"text": "Stale", "approved": True, "originalText": "Old text"},
        ):
            self.assertEqual(
                self.call("PATCH", f"{summary_path}/{summary_id}", body=change)[0], 409
            )
        self.assertEqual(self.call("PATCH", draft_path, "member", assignment)[0], 403)
        self.assertEqual(self.call("PATCH", draft_path, body=assignment)[0], 200)
        self.assertEqual(self.call("PATCH", draft_path, body=assignment)[0], 200)
        self.assertEqual(
            self.call("PATCH", draft_path, body={"reviewStatus": "pending"})[0], 409
        )
        _, data = self.call("GET", "/action-items", "member")
        self.assertEqual(
            [item["description"] for item in data["actionItems"]].count(
                assignment["description"]
            ),
            1,
        )
        _, data = self.call("GET", f"/meetings/{MEETING}", "member")
        reviewed = data["meeting"]["summaries"][0]
        self.assertEqual(reviewed["text"], "The team agreed on a budget follow-up.")
        self.assertEqual(reviewed["drafts"], [])
        self.assertNotIn("originalText", reviewed)

    def test_bedrock_invalid_output_does_not_create_partial_drafts(self):
        import BedrockJobs

        _, transcript_id = self.add_transcript()
        result_id = str(uuid4())
        with self.db, self.db.cursor() as cur:
            cur.execute(
                """INSERT INTO ai_results(id,meeting_id,requested_by,kind,service,model_id,input_result_id,input_text)
                    VALUES(%s,%s,%s,'summary','bedrock','test-model',%s,'Reviewed transcript')""",
                (result_id, MEETING, OWNER, transcript_id),
            )
        model = MagicMock()
        model.converse.return_value = {
            "stopReason": "end_turn",
            "output": {
                "message": {
                    "content": [
                        {
                            "text": json.dumps(
                                {
                                    "summary": "Budget",
                                    "actionItems": [
                                        {
                                            "description": "Valid draft",
                                            "owner": None,
                                            "due": None,
                                        },
                                        {
                                            "description": "Invalid draft",
                                            "owner": {"id": MEMBER},
                                            "due": None,
                                        },
                                    ],
                                }
                            )
                        }
                    ]
                }
            },
        }
        with (
            patch.object(BedrockJobs.Handler, "_get_conn", return_value=self.db),
            patch.object(BedrockJobs, "_runtime", return_value=model),
        ):
            self.assertFalse(
                BedrockJobs.lambda_handler({"resultId": result_id}, None)["updated"]
            )
        self.assertEqual(self.scalar("SELECT count(*) FROM action_item_drafts"), 0)
        self.assertEqual(
            self.scalar(
                "SELECT processing_status FROM ai_results WHERE id = %s", (result_id,)
            ),
            "failed",
        )

    def test_confirmed_upload_starts_one_transcription_job(self):
        transcriber = MagicMock()
        recording_id, meeting = self.upload(transcriber)
        job = transcriber.start_transcription_job.call_args.kwargs
        self.assertEqual(
            job["Media"]["MediaFileUri"],
            f"s3://media-bucket/meetings/{MEETING}/recordings/{recording_id}.mp4",
        )
        self.assertEqual(job["OutputBucketName"], "transcript-bucket")
        self.assertEqual(job["Settings"]["VocabularyName"], "meeting-vocab")
        self.assertTrue(job["TranscriptionJobName"].startswith("mm-"))
        transcript = meeting["recordings"][0]["transcript"]
        self.assertEqual(transcript["status"], "processing")
        self.assertEqual(job["TranscriptionJobName"], "mm-" + transcript["id"])
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_transcribe", return_value=transcriber),
        ):
            path = f"/meetings/{MEETING}/recordings/{recording_id}"
            self.assertEqual(self.call("PATCH", path)[0], 200)
        transcriber.start_transcription_job.assert_called_once()
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 1)

    def test_failed_start_keeps_recording_and_owner_can_retry_once(self):
        from botocore.exceptions import ClientError

        transcriber = MagicMock()
        transcriber.start_transcription_job.side_effect = [
            ClientError({"Error": {"Code": "ThrottlingException"}}, "Start"),
            None,
        ]
        recording_id, meeting = self.upload(transcriber)
        self.assertEqual(len(meeting["recordings"]), 1)
        failed = meeting["recordings"][0]["transcript"]
        self.assertEqual(failed["status"], "failed")
        self.assertTrue(failed["errorMessage"])
        path = f"/meetings/{MEETING}/recordings/{recording_id}/transcripts"
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_transcribe", return_value=transcriber),
        ):
            self.assertEqual(self.call("POST", path, "member")[0], 403)
            status, data = self.call("POST", path)
            self.assertEqual(status, 200)
            retried = data["meeting"]["recordings"][0]["transcript"]
            self.assertEqual(retried["status"], "processing")
            self.assertNotEqual(retried["id"], failed["id"])
            self.assertEqual(self.call("POST", path)[0], 409)
        self.assertEqual(transcriber.start_transcription_job.call_count, 2)

    def test_completion_event_saves_timestamped_transcript_once(self):
        _, meeting = self.upload(MagicMock())
        transcript_id = meeting["recordings"][0]["transcript"]["id"]
        output = {
            "results": {
                "transcripts": [{"transcript": "Hello team. Thanks."}],
                "audio_segments": [
                    {
                        "start_time": "1.2",
                        "speaker_label": "spk_0",
                        "transcript": "Hello team.",
                    },
                    {
                        "start_time": "65.0",
                        "speaker_label": "spk_1",
                        "transcript": "Thanks.",
                    },
                ],
            }
        }
        storage = MagicMock()
        storage.get_object.return_value = {
            "Body": io.BytesIO(json.dumps(output).encode())
        }
        event = self.finish_event("mm-" + transcript_id)
        self.assertEqual(self.run_event(event, storage), {"updated": True})
        self.assertEqual(self.run_event(event, storage), {"updated": False})
        storage.get_object.assert_called_once_with(
            Bucket="transcript-bucket",
            Key=f"meetings/{MEETING}/transcripts/{transcript_id}.json",
        )
        _, data = self.call("GET", f"/meetings/{MEETING}", "member")
        transcript = data["meeting"]["recordings"][0]["transcript"]
        self.assertEqual(transcript["status"], "succeeded")
        self.assertEqual(
            transcript["text"],
            "[00:00:01] Speaker 1: Hello team.\n[00:01:05] Speaker 2: Thanks.",
        )
        self.assertEqual(transcript["reviewStatus"], "pending")
        self.assertFalse(transcript["edited"])

    def test_failed_silent_and_unknown_jobs(self):
        _, meeting = self.upload(MagicMock())
        transcript_id = meeting["recordings"][0]["transcript"]["id"]
        transcriber = MagicMock()
        transcriber.get_transcription_job.return_value = {
            "TranscriptionJob": {"FailureReason": "Unsupported media."}
        }
        event = self.finish_event("mm-" + transcript_id, "FAILED")
        self.assertEqual(
            self.run_event(event, transcriber=transcriber), {"updated": True}
        )
        self.assertEqual(
            self.scalar("SELECT error_message FROM ai_results"),
            "Transcription failed: Unsupported media.",
        )
        _, second = self.upload(MagicMock())
        silent = MagicMock()
        silent.get_object.return_value = {
            "Body": io.BytesIO(
                json.dumps({"results": {"transcripts": [{"transcript": ""}]}}).encode()
            )
        }
        second_id = second["recordings"][1]["transcript"]["id"]
        self.run_event(self.finish_event("mm-" + second_id), silent)
        self.assertEqual(
            self.scalar(
                "SELECT processing_status FROM ai_results WHERE id = %s", (second_id,)
            ),
            "failed",
        )
        with self.assertRaises(LookupError):
            self.run_event(self.finish_event("mm-unknown"))
        self.assertEqual(
            self.run_event({"detail": {"TranscriptionJobStatus": "IN_PROGRESS"}}),
            {"updated": False},
        )

    def job_status(self, status, reason=None):
        transcriber = MagicMock()
        job = {"TranscriptionJobStatus": status}
        if reason:
            job["FailureReason"] = reason
        transcriber.get_transcription_job.return_value = {"TranscriptionJob": job}
        return transcriber

    def age_attempts(self):
        # Move attempts past the grace period for in-flight start requests.
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE ai_results SET created_at = now() - interval '5 minutes'"
            )

    def retry(self, recording_id, transcriber, storage=None):
        path = f"/meetings/{MEETING}/recordings/{recording_id}/transcripts"
        with (
            patch.dict(os.environ, self.AWS_ENV),
            patch.object(self.handler, "_s3", return_value=storage or MagicMock()),
            patch.object(self.handler, "_transcribe", return_value=transcriber),
        ):
            return self.call("POST", path)

    def test_lost_start_response_after_aws_accepts_never_starts_second_job(self):
        from botocore.exceptions import ReadTimeoutError

        # AWS accepts the job, but the response times out on the way back.
        transcriber = self.job_status("IN_PROGRESS")
        transcriber.start_transcription_job.side_effect = ReadTimeoutError(
            endpoint_url="https://transcribe.example"
        )
        recording_id, meeting = self.upload(transcriber)
        attempt = meeting["recordings"][0]["transcript"]
        self.assertEqual(attempt["status"], "queued")
        # The job name and output location were saved before the call.
        job_name = transcriber.start_transcription_job.call_args.kwargs[
            "TranscriptionJobName"
        ]
        self.assertEqual(
            self.scalar(
                "SELECT external_job_id || ' ' || result_s3_key FROM ai_results"
            ),
            f"{job_name} meetings/{MEETING}/transcripts/{attempt['id']}.json",
        )
        # While the start may still be in flight, a retry neither checks nor starts.
        self.assertEqual(self.retry(recording_id, transcriber)[0], 409)
        transcriber.get_transcription_job.assert_not_called()
        # Later, the same job name shows AWS accepted it: still no second job.
        self.age_attempts()
        status, body = self.retry(recording_id, transcriber)
        self.assertEqual(status, 409)
        self.assertIn("still in progress", body["message"])
        transcriber.get_transcription_job.assert_called_once_with(
            TranscriptionJobName=job_name
        )
        transcriber.start_transcription_job.assert_called_once()
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 1)
        self.assertEqual(
            self.scalar("SELECT processing_status FROM ai_results"), "processing"
        )
        # The completion event still saves the result.
        storage = MagicMock()
        storage.get_object.return_value = {
            "Body": io.BytesIO(
                json.dumps(
                    {"results": {"transcripts": [{"transcript": "Hi."}]}}
                ).encode()
            )
        }
        self.assertEqual(
            self.run_event(self.finish_event(job_name), storage), {"updated": True}
        )
        self.assertEqual(
            self.scalar("SELECT processing_status FROM ai_results"), "succeeded"
        )

    def test_completion_event_settles_attempt_whose_start_response_was_lost(self):
        from botocore.exceptions import ConnectTimeoutError

        transcriber = MagicMock()
        transcriber.start_transcription_job.side_effect = ConnectTimeoutError(
            endpoint_url="https://transcribe.example"
        )
        _, meeting = self.upload(transcriber)
        attempt_id = meeting["recordings"][0]["transcript"]["id"]
        failed = self.job_status("FAILED", "Unsupported media.")
        self.assertEqual(
            self.run_event(
                self.finish_event("mm-" + attempt_id, "FAILED"), transcriber=failed
            ),
            {"updated": True},
        )
        self.assertEqual(
            self.scalar("SELECT error_message FROM ai_results"),
            "Transcription failed: Unsupported media.",
        )

    def test_start_aws_never_received_can_be_retried(self):
        from botocore.exceptions import ClientError, ReadTimeoutError

        transcriber = MagicMock()
        transcriber.start_transcription_job.side_effect = [
            ReadTimeoutError(endpoint_url="https://transcribe.example"),
            None,
        ]
        transcriber.get_transcription_job.side_effect = aws_error("NotFoundException", "GetTranscriptionJob")
        recording_id, meeting = self.upload(transcriber)
        lost_id = meeting["recordings"][0]["transcript"]["id"]
        self.age_attempts()
        status, data = self.retry(recording_id, transcriber)
        self.assertEqual(status, 200)
        retried = data["meeting"]["recordings"][0]["transcript"]
        self.assertNotEqual(retried["id"], lost_id)
        self.assertEqual(retried["status"], "processing")
        self.assertEqual(transcriber.start_transcription_job.call_count, 2)
        self.assertEqual(
            self.scalar(
                "SELECT processing_status FROM ai_results WHERE id = %s", (lost_id,)
            ),
            "failed",
        )

    def test_retried_start_finding_existing_job_counts_as_started(self):
        from botocore.exceptions import ClientError

        transcriber = MagicMock()
        transcriber.start_transcription_job.side_effect = aws_error("ConflictException", "StartTranscriptionJob")
        _, meeting = self.upload(transcriber)
        self.assertEqual(meeting["recordings"][0]["transcript"]["status"], "processing")

    def test_missed_completion_event_is_recovered_without_new_job(self):
        transcriber = MagicMock()
        recording_id, meeting = self.upload(transcriber)
        attempt_id = meeting["recordings"][0]["transcript"]["id"]
        # No completion event arrives; AWS finished the job meanwhile.
        finished = self.job_status("COMPLETED")
        storage = MagicMock()
        storage.get_object.return_value = {
            "Body": io.BytesIO(
                json.dumps(
                    {"results": {"transcripts": [{"transcript": "Done."}]}}
                ).encode()
            )
        }
        status, data = self.retry(recording_id, finished, storage)
        self.assertEqual(status, 200)
        recovered = data["meeting"]["recordings"][0]["transcript"]
        self.assertEqual(recovered["id"], attempt_id)
        self.assertEqual(recovered["status"], "succeeded")
        self.assertEqual(recovered["text"], "Done.")
        storage.get_object.assert_called_once_with(
            Bucket="transcript-bucket",
            Key=f"meetings/{MEETING}/transcripts/{attempt_id}.json",
        )
        finished.start_transcription_job.assert_not_called()
        self.assertEqual(self.retry(recording_id, finished)[0], 409)
        # A job that failed while its event was missed is marked failed, also
        # without starting another; the owner can then retry deliberately.
        second_id, second = self.upload(MagicMock())
        failed = self.job_status("FAILED", "Unsupported media.")
        status, data = self.retry(second_id, failed)
        self.assertEqual(status, 200)
        self.assertEqual(
            data["meeting"]["recordings"][1]["transcript"]["errorMessage"],
            "Transcription failed: Unsupported media.",
        )
        failed.start_transcription_job.assert_not_called()
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 2)

    def test_missed_completion_event_does_not_block_deletion(self):
        self.upload(MagicMock())
        storage = MagicMock()
        storage.get_object.return_value = {
            "Body": io.BytesIO(
                json.dumps(
                    {"results": {"transcripts": [{"transcript": "Done."}]}}
                ).encode()
            )
        }
        with (
            patch.object(self.handler, "_s3", return_value=storage),
            patch.object(
                self.handler, "_transcribe", return_value=self.job_status("COMPLETED")
            ),
        ):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 1)

    def test_status_check_failure_never_starts_a_job(self):
        from botocore.exceptions import EndpointConnectionError

        recording_id, _ = self.upload(MagicMock())
        unreachable = MagicMock()
        unreachable.get_transcription_job.side_effect = EndpointConnectionError(
            endpoint_url="https://transcribe.example"
        )
        self.assertEqual(self.retry(recording_id, unreachable)[0], 503)
        unreachable.start_transcription_job.assert_not_called()
        self.assertEqual(
            self.scalar("SELECT processing_status FROM ai_results"), "processing"
        )

    def test_owner_edits_and_approves_while_original_is_kept(self):
        _, transcript_id = self.add_transcript()
        path = f"/meetings/{MEETING}/transcripts/{transcript_id}"
        status, data = self.call(
            "PATCH", path, body={"text": "Fixed words.", "approved": False}
        )
        self.assertEqual(status, 200)
        saved = data["meeting"]["recordings"][0]["transcript"]
        self.assertEqual(
            (saved["text"], saved["edited"], saved["reviewStatus"]),
            ("Fixed words.", True, "pending"),
        )
        _, data = self.call(
            "PATCH", path, body={"text": "Fixed words.", "approved": True}
        )
        approved = data["meeting"]["recordings"][0]["transcript"]
        self.assertEqual(approved["reviewStatus"], "approved")
        self.assertEqual(approved["reviewedByName"], "Owner")
        self.assertIsNotNone(approved["reviewedAt"])
        # Editing approved text clears the approval.
        _, data = self.call(
            "PATCH", path, body={"text": "Fixed again.", "approved": False}
        )
        edited = data["meeting"]["recordings"][0]["transcript"]
        self.assertEqual(edited["reviewStatus"], "pending")
        self.assertIsNone(edited["reviewedByName"])
        self.assertIsNone(edited["reviewedAt"])
        self.assertEqual(
            self.scalar("SELECT result_text FROM ai_results"), "Raw words."
        )

    def test_transcript_review_permissions_and_validation(self):
        _, transcript_id = self.add_transcript()
        path = f"/meetings/{MEETING}/transcripts/{transcript_id}"
        good = {"text": "Words.", "approved": True}
        self.assertEqual(self.call("PATCH", path, "member", good)[0], 403)
        self.assertEqual(self.call("PATCH", path, "outsider", good)[0], 404)
        self.assertEqual(
            self.call(
                "PATCH",
                f"/meetings/{OTHER_MEETING}/transcripts/{transcript_id}",
                "other-owner",
                good,
            )[0],
            404,
        )
        for body in [
            {"text": "  ", "approved": True},
            {"text": "Words.", "approved": "yes"},
            {"text": "Words."},
            {"text": "Words.", "approved": True, "reviewedBy": MEMBER},
            {"text": "x" * 500_001, "approved": False},
        ]:
            with self.subTest(body=body):
                self.assertEqual(self.call("PATCH", path, body=body)[0], 400)
        self.assertEqual(self.scalar("SELECT review_status FROM ai_results"), "pending")
        _, running_id = self.add_transcript(status="processing")
        running = f"/meetings/{MEETING}/transcripts/{running_id}"
        self.assertEqual(self.call("PATCH", running, body=good)[0], 409)

    def test_deletion_waits_for_transcription_then_removes_output(self):
        _, transcript_id = self.add_transcript(status="processing")
        recording_key = self.scalar("SELECT s3_key FROM uploaded_files")
        with patch.object(
            self.handler, "_transcribe", return_value=self.job_status("IN_PROGRESS")
        ):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 409)
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE ai_results SET processing_status='succeeded', result_text='Done.' WHERE id=%s",
                (transcript_id,),
            )
        storage = MagicMock()
        with patch.object(self.handler, "_s3", return_value=storage):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        deleted = {
            (c.kwargs["Bucket"], c.kwargs["Key"])
            for c in storage.delete_object.call_args_list
        }
        self.assertEqual(
            deleted,
            {("transcript-bucket", "out.json"), ("media-bucket", recording_key)},
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM ai_results"), 0)

    def test_only_meeting_owner_can_delete(self):
        for subject, expected in (
            ("member", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ):
            self.assertEqual(
                self.call("DELETE", f"/meetings/{MEETING}", subject)[0], expected
            )
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)
        request = event("DELETE", f"/meetings/{MEETING}")
        request["requestContext"] = {}
        self.assertEqual(self.handler.lambda_handler(request, None)["statusCode"], 401)

    def test_deletion_cancels_reminder_schedules_before_removing_rows(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO reminders(action_item_id,recipient_id,scheduled_for,scheduler_name,status) VALUES(%s,%s,now(),'mm-reminder-1','scheduled')",
                (ITEM, MEMBER),
            )
        # A schedule that can't be removed keeps every record for a retry.
        self.scheduler.delete_schedule.side_effect = aws_error("ThrottlingException", "DeleteSchedule")
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 503)
        self.assertEqual(self.scalar("SELECT count(*) FROM reminders"), 1)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 1)
        # A schedule that already ran or was removed counts as removed.
        self.scheduler.delete_schedule.side_effect = aws_error("ResourceNotFoundException", "DeleteSchedule")
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        self.scheduler.delete_schedule.assert_called_with(
            Name="mm-reminder-1", GroupName="reminders"
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM reminders"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 0)

    # Reminders: EventBridge Scheduler and SNS are both faked.

    def enable_reminders(self, subject="member", email="member@example.com"):
        status, data = self.call(
            "PATCH",
            "/profile",
            subject,
            {"notificationEmail": email, "notificationsEnabled": True},
        )
        self.assertEqual(status, 200, data)
        return data["profile"]

    def reminder_rows(self, item=None):
        """(recipient, status, scheduled_for, scheduler_name, error, sent_at)"""
        with self.db, self.db.cursor() as cur:
            cur.execute(
                """SELECT recipient_id::text, status, scheduled_for, scheduler_name,
                        error_message, sent_at FROM reminders
                    WHERE %s::uuid IS NULL OR action_item_id = %s::uuid
                    ORDER BY created_at, id""",
                (item, item),
            )
            return cur.fetchall()

    def scheduled_times(self):
        return [
            call.kwargs["ScheduleExpression"]
            for call in self.scheduler.create_schedule.call_args_list
        ]

    def create_item(self, due, assignee=MEMBER):
        status, data = self.call(
            "POST",
            f"/meetings/{MEETING}/action-items",
            body={"description": "Send the report", "assigneeId": assignee, "dueAt": due},
        )
        self.assertEqual(status, 201, data)
        # Each request is its own transaction, so the newest row is this one.
        return self.scalar(
            "SELECT id::text FROM action_items ORDER BY created_at DESC, id DESC LIMIT 1"
        )

    def test_reminder_email_subscription_is_filtered_to_its_own_user(self):
        profile = self.enable_reminders()
        self.assertEqual(profile["notificationStatus"], "pending")
        self.assertEqual(profile["reminderLeadMinutes"], 1440)
        self.sns.subscribe.assert_called_once()
        options = self.sns.subscribe.call_args.kwargs
        self.assertEqual(
            (options["Protocol"], options["Endpoint"], options["ReturnSubscriptionArn"]),
            ("email", "member@example.com", True),
        )
        self.assertEqual(
            json.loads(options["Attributes"]["FilterPolicy"]), {"recipientId": [MEMBER]}
        )
        self.assertEqual(options["Attributes"]["FilterPolicyScope"], "MessageAttributes")
        # Saving again while unconfirmed resends the confirmation email.
        self.enable_reminders()
        self.assertEqual(self.sns.subscribe.call_count, 2)
        self.set_confirmation("false")
        _, loaded = self.call("GET", "/profile", "member")
        self.assertEqual(loaded["profile"]["notificationStatus"], "confirmed")
        self.assertNotIn("snsSubscriptionArn", loaded["profile"])
        self.enable_reminders()
        self.assertEqual(self.sns.subscribe.call_count, 2)
        # A new address replaces the old subscription.
        old_arn = self.scalar(
            "SELECT sns_subscription_arn FROM users WHERE id = %s", (MEMBER,)
        )
        self.set_confirmation("true")
        self.enable_reminders(email="new@example.com")
        self.sns.unsubscribe.assert_called_once_with(SubscriptionArn=old_arn)
        self.assertEqual(self.sns.subscribe.call_args.kwargs["Endpoint"], "new@example.com")
        # Opting out removes the subscription.
        status, data = self.call(
            "PATCH", "/profile", "member", {"notificationsEnabled": False}
        )
        self.assertEqual(status, 200)
        self.assertEqual(data["profile"]["notificationStatus"], "off")
        self.assertEqual(self.sns.unsubscribe.call_count, 2)
        self.assertIsNone(
            self.scalar("SELECT sns_subscription_arn FROM users WHERE id = %s", (MEMBER,))
        )
        # Another user's profile is untouched throughout.
        self.assertIsNone(
            self.scalar("SELECT sns_subscription_arn FROM users WHERE id = %s", (OWNER,))
        )

    def test_unsubscribed_or_failed_subscriptions_are_reported(self):
        self.enable_reminders()
        self.sns.get_subscription_attributes.side_effect = aws_error("NotFound", "GetSubscriptionAttributes")
        _, loaded = self.call("GET", "/profile", "member")
        self.assertEqual(loaded["profile"]["notificationStatus"], "unsubscribed")
        self.sns.subscribe.side_effect = aws_error("InternalError", "Subscribe")
        status, _ = self.call(
            "PATCH",
            "/profile",
            "owner",
            {"notificationEmail": "owner@example.com", "notificationsEnabled": True},
        )
        self.assertEqual(status, 503)
        self.assertFalse(
            self.scalar("SELECT notifications_enabled FROM users WHERE id = %s", (OWNER,))
        )

    def test_reminder_is_scheduled_a_day_before_due_in_utc(self):
        self.enable_reminders()
        self.scheduler.reset_mock()
        item = self.create_item("2030-01-10T15:30:00-05:00")
        self.assertEqual(self.scheduled_times(), ["at(2030-01-09T20:30:00)"])
        options = self.scheduler.create_schedule.call_args.kwargs
        self.assertEqual(options["ScheduleExpressionTimezone"], "UTC")
        self.assertEqual(options["GroupName"], "reminders")
        self.assertEqual(options["ActionAfterCompletion"], "DELETE")
        self.assertEqual(options["FlexibleTimeWindow"], {"Mode": "OFF"})
        self.assertTrue(options["Target"]["Arn"].endswith(":function:reminders"))
        [row] = self.reminder_rows(item)
        self.assertEqual((row[0], row[1], row[3]), (MEMBER, "scheduled", options["Name"]))
        self.assertEqual(
            json.loads(options["Target"]["Input"]),
            {
                "reminderId": self.scalar(
                    "SELECT id::text FROM reminders WHERE action_item_id = %s", (item,)
                )
            },
        )
        # Only the assignee sees the reminder's status.
        _, mine = self.call("GET", "/action-items", "member")
        seen = next(i for i in mine["actionItems"] if i["id"] == item)
        self.assertEqual(seen["reminderStatus"], "scheduled")
        _, owned = self.call("GET", "/action-items", "owner")
        seen = next(i for i in owned["actionItems"] if i["id"] == item)
        self.assertIsNone(seen["reminderStatus"])

    def test_reminder_follows_due_date_assignee_and_completion(self):
        self.enable_reminders()
        self.scheduler.reset_mock()
        item = self.create_item("2030-01-10T15:30:00Z")
        path = "/action-items/" + item
        first_name = self.scheduler.create_schedule.call_args.kwargs["Name"]
        # A new due date replaces the schedule.
        self.assertEqual(
            self.call("PATCH", path, body={"dueAt": "2030-01-12T09:00:00Z"})[0], 200
        )
        self.scheduler.delete_schedule.assert_called_once_with(
            Name=first_name, GroupName="reminders"
        )
        self.assertEqual(self.scheduled_times()[-1], "at(2030-01-11T09:00:00)")
        rows = self.reminder_rows(item)
        self.assertEqual([r[1] for r in rows], ["cancelled", "scheduled"])
        self.assertEqual(rows[0][4], "The due date changed.")
        # Unrelated edits leave it alone.
        calls = len(self.scheduled_times())
        self.call("PATCH", path, body={"description": "Send the final report"})
        self.call("PATCH", path, "member", {"progressNotes": "Drafting"})
        self.assertEqual(len(self.scheduled_times()), calls)
        # Completing cancels it; reopening schedules it again without a
        # duplicate row for the same time.
        self.call("PATCH", path, "member", {"status": "completed"})
        self.assertEqual(self.reminder_rows(item)[-1][1], "cancelled")
        self.call("PATCH", path, "member", {"status": "in_progress"})
        rows = self.reminder_rows(item)
        self.assertEqual(len(rows), 2)
        self.assertEqual(sorted(r[1] for r in rows), ["cancelled", "scheduled"])
        # Reassigning to someone with reminders off cancels it, and nobody
        # else is scheduled.
        self.assertEqual(self.call("PATCH", path, body={"assigneeId": OWNER})[0], 200)
        rows = self.reminder_rows(item)
        self.assertEqual({r[1] for r in rows}, {"cancelled"})
        self.assertIn("The action item was reassigned.", {r[4] for r in rows})
        self.assertEqual({r[0] for r in self.reminder_rows()}, {MEMBER})

    def test_opting_in_and_out_schedules_and_cancels_existing_work(self):
        self.enable_reminders()
        [row] = self.reminder_rows(ITEM)
        self.assertEqual(row[1], "scheduled")
        self.call("PATCH", "/profile", "member", {"notificationsEnabled": False})
        self.scheduler.delete_schedule.assert_called_once_with(
            Name=row[3], GroupName="reminders"
        )
        [row] = self.reminder_rows(ITEM)
        self.assertEqual((row[1], row[4]), ("cancelled", "Reminders were turned off."))

    def test_near_term_item_is_reminded_about_a_minute_after_saving(self):
        self.enable_reminders()
        due = self.scalar(
            """SELECT to_char((now() + interval '10 minutes') AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS"Z"')"""
        )
        item = self.create_item(due)
        [row] = self.reminder_rows(item)
        self.assertEqual(row[1], "scheduled")
        lead = self.scalar(
            "SELECT extract(epoch FROM scheduled_for - now()) FROM reminders WHERE action_item_id = %s",
            (item,),
        )
        self.assertTrue(30 <= lead <= 120, lead)
        # Nothing is scheduled for a time that has already passed.
        past = self.create_item("2020-01-01T00:00:00Z")
        self.assertEqual(self.reminder_rows(past), [])

    def test_scheduling_failure_is_recorded_and_the_item_still_saves(self):
        self.enable_reminders()
        self.scheduler.create_schedule.side_effect = aws_error("ThrottlingException", "CreateSchedule")
        item = self.create_item("2030-01-10T15:30:00Z")
        [row] = self.reminder_rows(item)
        self.assertEqual(row[1], "failed")
        self.assertIn("ThrottlingException", row[4])
        _, mine = self.call("GET", "/action-items", "member")
        seen = next(i for i in mine["actionItems"] if i["id"] == item)
        self.assertEqual(seen["reminderStatus"], "failed")

    # The sender Lambda that each schedule invokes.

    def scheduled_reminder(self, confirmed=True):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                """UPDATE users SET notification_email = 'member@example.com',
                    notifications_enabled = TRUE, sns_subscription_arn = 'arn:sub'
                    WHERE id = %s""",
                (MEMBER,),
            )
            cur.execute(
                """INSERT INTO reminders(action_item_id,recipient_id,scheduled_for,scheduler_name,status)
                    VALUES(%s,%s,now(),%s,'scheduled') RETURNING id::text""",
                (ITEM, MEMBER, f"mm-reminder-{uuid4().hex}"),
            )
            reminder = cur.fetchone()[0]
        self.set_confirmation("false" if confirmed else "true")
        return reminder

    def send(self, reminder_id):
        with patch.object(self.reminders.Handler, "_get_conn", return_value=self.db):
            return self.reminders.lambda_handler({"reminderId": reminder_id}, None)

    def test_sender_publishes_only_to_the_assignee_and_records_it_once(self):
        reminder = self.scheduled_reminder()
        self.assertEqual(self.send(reminder), {"status": "sent"})
        self.sns.publish.assert_called_once()
        message = self.sns.publish.call_args.kwargs
        self.assertEqual(
            message["MessageAttributes"]["recipientId"],
            {"DataType": "String", "StringValue": MEMBER},
        )
        for text in ("Assigned work", "Our meeting", "UTC", "http://site.example/action-items/"):
            self.assertIn(text, message["Message"])
        self.assertLessEqual(len(message["Subject"]), 100)
        [row] = self.reminder_rows(ITEM)
        self.assertEqual(row[1], "sent")
        self.assertIsNotNone(row[5])
        # Scheduler may invoke twice; the second does nothing.
        self.assertEqual(self.send(reminder), {"status": "ignored"})
        self.sns.publish.assert_called_once()
        self.assertEqual(self.send(str(uuid4())), {"status": "ignored"})
        self.assertEqual(self.send("not-an-id"), {"status": "ignored"})

    def test_sender_records_why_a_reminder_was_not_sent(self):
        reminder = self.scheduled_reminder(confirmed=False)
        self.assertEqual(self.send(reminder), {"status": "failed"})
        self.assertIn("hasn't been confirmed", self.reminder_rows(ITEM)[0][4])
        self.sns.publish.assert_not_called()
        with self.db, self.db.cursor() as cur:
            cur.execute("DELETE FROM reminders")
        reminder = self.scheduled_reminder()
        self.sns.publish.side_effect = aws_error("InternalError", "Publish")
        self.assertEqual(self.send(reminder), {"status": "failed"})
        [row] = self.reminder_rows(ITEM)
        self.assertIn("InternalError", row[4])
        self.assertIsNone(row[5])
        with self.db, self.db.cursor() as cur:
            cur.execute("DELETE FROM reminders")
            cur.execute(
                "UPDATE action_items SET status = 'completed', completed_at = now() WHERE id = %s",
                (ITEM,),
            )
        reminder = self.scheduled_reminder()
        self.sns.publish.reset_mock()
        self.assertEqual(self.send(reminder), {"status": "cancelled"})
        self.sns.publish.assert_not_called()

    def test_new_account_gets_one_profile_without_manual_inserts(self):
        status, first = self.call("GET", "/profile", "new-user")
        self.assertEqual(status, 200)
        self.assertEqual(first["profile"]["userType"], "team_member")
        status, second = self.call("GET", "/profile", "new-user")
        self.assertEqual(first["profile"]["id"], second["profile"]["id"])
        self.assertEqual(
            self.scalar("SELECT count(*) FROM users WHERE cognito_sub='new-user'"), 1
        )

    def test_matching_seed_subject_keeps_id_membership_and_user_type(self):
        status, data = self.call("GET", "/profile")
        self.assertEqual(status, 200)
        self.assertEqual(data["profile"]["id"], OWNER)
        self.assertEqual(data["profile"]["userType"], "meeting_owner")
        self.assertEqual(
            self.scalar("SELECT count(*) FROM meetings WHERE owner_id=%s", (OWNER,)), 1
        )

    def test_same_email_does_not_claim_a_seeded_identity(self):
        request = event("GET", "/profile", "different-subject")
        request["requestContext"]["authorizer"]["claims"]["email"] = "owner@example.com"
        result = self.handler.lambda_handler(request, None)
        self.assertEqual(result["statusCode"], 200)
        self.assertNotEqual(json.loads(result["body"])["profile"]["id"], OWNER)

    def test_profile_preferences_persist_without_changing_type(self):
        status, data = self.call(
            "PATCH",
            "/profile",
            "member",
            {
                "notificationEmail": "reminders@example.com",
                "notificationsEnabled": True,
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(data["profile"]["userType"], "team_member")
        _, loaded = self.call("GET", "/profile", "member")
        self.assertEqual(
            loaded["profile"]["notificationEmail"], "reminders@example.com"
        )
        self.assertTrue(loaded["profile"]["notificationsEnabled"])

    def test_profile_update_cannot_promote_or_target_another_user(self):
        for field in ["userType", "user_type", "id", "userId", "cognito_sub", "email"]:
            with self.subTest(field=field):
                self.assertEqual(
                    self.call("PATCH", "/profile", "member", {field: OWNER})[0], 400
                )
        self.assertEqual(
            self.scalar("SELECT user_type FROM users WHERE id=%s", (MEMBER,)),
            "team_member",
        )
        self.assertEqual(
            self.call(
                "PATCH", "/profile/" + OWNER, "member", {"notificationsEnabled": False}
            )[0],
            404,
        )

    def test_invalid_notification_preferences_do_not_save(self):
        for body in [
            {"notificationEmail": "bad", "notificationsEnabled": True},
            {"notificationsEnabled": "false"},
            {"notificationEmail": None, "notificationsEnabled": True},
            {"notificationEmail": 42},
        ]:
            with self.subTest(body=body):
                self.assertEqual(self.call("PATCH", "/profile", "member", body)[0], 400)
        self.assertIsNone(
            self.scalar("SELECT notification_email FROM users WHERE id=%s", (MEMBER,))
        )

    def test_all_protected_routes_reject_missing_authorizer_even_with_fake_header(self):
        for method, path in [
            ("GET", "/profile"),
            ("PATCH", "/profile"),
            ("GET", "/users"),
            ("GET", "/meetings"),
            ("POST", "/meetings"),
            ("GET", "/meetings/" + MEETING),
            ("PATCH", "/meetings/" + MEETING),
            ("POST", f"/meetings/{MEETING}/participants"),
            ("DELETE", f"/meetings/{MEETING}/participants/{MEMBER}"),
            ("POST", f"/meetings/{MEETING}/recordings"),
            ("PATCH", f"/meetings/{MEETING}/recordings/{ITEM}"),
            ("POST", f"/meetings/{MEETING}/recordings/{ITEM}/transcripts"),
            ("PATCH", f"/meetings/{MEETING}/transcripts/{ITEM}"),
            ("POST", f"/meetings/{MEETING}/action-items"),
            ("POST", f"/meetings/{MEETING}/decisions"),
            ("PATCH", f"/meetings/{MEETING}/decisions/{ITEM}"),
            ("GET", "/action-items"),
            ("PATCH", "/action-items/" + ITEM),
        ]:
            with self.subTest(method=method, path=path):
                request = event(method, path)
                request["requestContext"] = {}
                request["headers"] = {"X-Auth-Token": "forged-token"}
                result = self.handler.lambda_handler(request, None)
                self.assertEqual(result["statusCode"], 401)

    def test_malformed_authorizer_claims_fail_closed(self):
        for claims in [
            {},
            {"sub": ""},
            {"sub": "owner"},
            {"sub": 42, "email": "owner@example.com"},
        ]:
            request = event("GET", "/meetings")
            request["requestContext"]["authorizer"]["claims"] = claims
            self.assertEqual(
                self.handler.lambda_handler(request, None)["statusCode"], 401
            )

    def test_owner_and_participant_see_only_their_meetings(self):
        for subject in ["owner", "member"]:
            status, data = self.call("GET", "/meetings", subject)
            self.assertEqual(status, 200)
            self.assertEqual([m["id"] for m in data["meetings"]], [MEETING])
        self.assertEqual(self.call("GET", "/meetings", "outsider")[1]["meetings"], [])
        self.assertEqual(
            self.call("GET", "/meetings", "other-owner")[1]["meetings"][0]["id"],
            OTHER_MEETING,
        )

    def test_detail_permissions_are_specific_to_the_meeting(self):
        for subject in ["owner", "member"]:
            status, data = self.call("GET", "/meetings/" + MEETING, subject)
            self.assertEqual(status, 200)
            self.assertEqual(data["meeting"]["canManage"], subject == "owner")
            self.assertEqual(data["meeting"]["participants"][0]["id"], MEMBER)
        for subject in ["outsider", "other-owner"]:
            self.assertEqual(self.call("GET", "/meetings/" + MEETING, subject)[0], 404)

    def test_any_signed_in_user_can_create_their_own_meeting(self):
        status, data = self.call(
            "POST",
            "/meetings",
            "member",
            {
                "title": " New meeting ",
                "startsAt": "2026-12-01T10:00:00Z",
                "endsAt": None,
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(data["meeting"]["ownerId"], MEMBER)
        self.assertEqual(data["meeting"]["title"], "New meeting")
        self.assertEqual(
            self.scalar(
                "SELECT count(*) FROM meeting_participants WHERE meeting_id=%s AND user_id=%s",
                (data["meeting"]["id"], MEMBER),
            ),
            1,
        )
        self.assertEqual(
            self.scalar("SELECT user_type FROM users WHERE id=%s", (MEMBER,)),
            "meeting_owner",
        )
        # Owning a new meeting never grants control over an existing one.
        self.assertEqual(
            self.call("PATCH", "/meetings/" + MEETING, "member", {"title": "Stolen"})[
                0
            ],
            403,
        )

    def test_forged_owner_is_rejected(self):
        body = {"title": "Test", "startsAt": "2026-12-01T10:00:00Z", "ownerId": OWNER}
        self.assertEqual(self.call("POST", "/meetings", "outsider", body)[0], 400)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)

    def test_meeting_creation_validates_input_and_rolls_back_profile(self):
        for body in [
            {"title": " ", "startsAt": "2026-12-01T10:00:00Z"},
            {"title": "Test", "startsAt": "2026-12-01T10:00:00"},
            {"title": "Test", "startsAt": "invalid"},
            {
                "title": "Test",
                "startsAt": "2026-12-01T10:00:00Z",
                "endsAt": "2026-12-01T09:00:00Z",
            },
            {"title": "Test", "startsAt": "2026-12-01T10:00:00Z", "endsAt": ""},
        ]:
            with self.subTest(body=body):
                self.assertEqual(
                    self.call("POST", "/meetings", "new-user", body)[0], 400
                )
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)
        self.assertEqual(
            self.scalar("SELECT count(*) FROM users WHERE cognito_sub='new-user'"), 0
        )

    def test_only_meeting_owner_can_edit_owner_controlled_fields(self):
        for subject, expected in [
            ("member", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ]:
            self.assertEqual(
                self.call(
                    "PATCH", "/meetings/" + MEETING, subject, {"title": "Unauthorized"}
                )[0],
                expected,
            )
        self.assertEqual(
            self.call(
                "PATCH",
                "/meetings/" + MEETING,
                "owner",
                {"title": "Updated", "notes": "Saved notes"},
            )[0],
            200,
        )
        _, data = self.call("GET", "/meetings/" + MEETING, "member")
        self.assertEqual(data["meeting"]["notes"], "Saved notes")

    def test_meeting_edits_reject_ownership_changes_and_invalid_times(self):
        for body in [
            {"ownerId": OUTSIDER},
            {"status": "bogus"},
            {"title": ""},
            {"endsAt": "2020-01-01T00:00:00Z"},
        ]:
            with self.subTest(body=body):
                self.assertEqual(
                    self.call("PATCH", "/meetings/" + MEETING, "owner", body)[0], 400
                )
        self.assertEqual(
            self.scalar("SELECT title FROM meetings WHERE id=%s", (MEETING,)),
            "Our meeting",
        )

    def test_only_owner_can_manage_participants(self):
        path = f"/meetings/{MEETING}/participants"
        for subject, expected in [
            ("member", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ]:
            self.assertEqual(
                self.call("POST", path, subject, {"userId": OUTSIDER})[0], expected
            )
            self.assertEqual(
                self.call("DELETE", path + "/" + MEMBER, subject)[0], expected
            )
        self.assertEqual(self.call("POST", path, "owner", {"userId": OUTSIDER})[0], 200)
        self.assertEqual(self.call("POST", path, "owner", {"userId": OUTSIDER})[0], 200)
        self.assertEqual(
            self.scalar(
                "SELECT count(*) FROM meeting_participants WHERE meeting_id=%s AND user_id=%s",
                (MEETING, OUTSIDER),
            ),
            1,
        )
        self.assertEqual(self.call("GET", "/meetings/" + MEETING, "outsider")[0], 200)
        self.assertEqual(self.call("DELETE", path + "/" + OUTSIDER)[0], 200)
        self.assertEqual(self.call("GET", "/meetings/" + MEETING, "outsider")[0], 404)

    def test_owner_cannot_be_removed_or_unknown_participant_added(self):
        path = f"/meetings/{MEETING}/participants"
        self.assertEqual(self.call("DELETE", path + "/" + OWNER)[0], 400)
        self.assertEqual(self.call("POST", path, body={"userId": str(uuid4())})[0], 400)

    def test_action_items_are_visible_only_to_owner_and_assignee(self):
        for subject in ["owner", "member"]:
            status, data = self.call("GET", "/action-items", subject)
            self.assertEqual(status, 200)
            self.assertEqual([i["id"] for i in data["actionItems"]], [ITEM])
        for subject in ["outsider", "other-owner"]:
            self.assertEqual(
                self.call("GET", "/action-items", subject)[1]["actionItems"], []
            )

    def test_assignee_can_complete_and_reopen_item_without_losing_notes(self):
        path = "/action-items/" + ITEM
        status, data = self.call(
            "PATCH",
            path,
            "member",
            {"status": "completed", "progressNotes": "Finished"},
        )
        self.assertEqual(status, 200)
        completed = data["actionItem"]["completedAt"]
        self.assertIsNotNone(completed)
        _, repeated = self.call("PATCH", path, "member", {"status": "completed"})
        self.assertEqual(repeated["actionItem"]["completedAt"], completed)
        _, reopened = self.call("PATCH", path, "member", {"status": "in_progress"})
        self.assertIsNone(reopened["actionItem"]["completedAt"])
        self.assertEqual(reopened["actionItem"]["progressNotes"], "Finished")

    def test_non_assignees_and_field_spoofing_cannot_update_progress(self):
        path = "/action-items/" + ITEM
        for subject, expected in [
            ("owner", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ]:
            self.assertEqual(
                self.call("PATCH", path, subject, {"status": "completed"})[0], expected
            )
        for body in [
            {"assigneeId": OUTSIDER},
            {"completedAt": "2026-01-01"},
            {"description": "Changed"},
            {"status": "cancelled"},
        ]:
            self.assertEqual(self.call("PATCH", path, "member", body)[0], 400)
        self.assertEqual(
            self.scalar("SELECT status FROM action_items WHERE id=%s", (ITEM,)), "open"
        )

    def test_owner_creates_item_that_assignee_sees_with_full_details(self):
        path = f"/meetings/{MEETING}/action-items"
        status, data = self.call(
            "POST",
            path,
            body={
                "description": "  Draft the budget  ",
                "assigneeId": MEMBER,
                "dueAt": "2026-12-05T17:00:00Z",
            },
        )
        self.assertEqual(status, 201)
        created = next(i for i in data["meeting"]["actionItems"] if i["id"] != ITEM)
        self.assertEqual(created["description"], "Draft the budget")
        self.assertEqual(created["status"], "open")
        self.assertEqual(created["createdById"], OWNER)
        _, mine = self.call("GET", "/action-items", "member")
        item = next(i for i in mine["actionItems"] if i["id"] == created["id"])
        for field, value in {
            "meetingTitle": "Our meeting",
            "assigneeName": "Member",
            "createdByName": "Owner",
            "assignedToMe": True,
            "createdByMe": False,
            "canUpdateProgress": True,
            "canManage": False,
        }.items():
            self.assertEqual(item[field], value)
        self.assertTrue(item["dueAt"].startswith("2026-12-05T17:00:00"))
        _, owned = self.call("GET", "/action-items", "owner")
        item = next(i for i in owned["actionItems"] if i["id"] == created["id"])
        self.assertTrue(item["createdByMe"] and item["canManage"])
        self.assertFalse(item["assignedToMe"])
        # The owner may also assign work to themselves.
        status, _ = self.call(
            "POST",
            path,
            body={
                "description": "Book a room",
                "assigneeId": OWNER,
                "dueAt": "2026-12-06T09:00:00-05:00",
            },
        )
        self.assertEqual(status, 201)

    def test_only_owner_creates_items_for_invited_people(self):
        path = f"/meetings/{MEETING}/action-items"
        valid = {
            "description": "Follow up",
            "assigneeId": MEMBER,
            "dueAt": "2026-12-05T17:00:00Z",
        }
        for subject, expected in [
            ("member", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ]:
            self.assertEqual(self.call("POST", path, subject, valid)[0], expected)
        for body in [
            {**valid, "assigneeId": OUTSIDER},
            {**valid, "assigneeId": str(uuid4())},
            {**valid, "assigneeId": None},
            {**valid, "description": "   "},
            {**valid, "description": "x" * 2001},
            {**valid, "dueAt": None},
            {**valid, "dueAt": "2026-12-05T17:00:00"},
            {**valid, "status": "completed"},
            {**valid, "createdBy": MEMBER},
        ]:
            self.assertEqual(self.call("POST", path, body=body)[0], 400, body)
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE meetings SET deletion_started_at = now() WHERE id = %s",
                (MEETING,),
            )
        self.assertEqual(self.call("POST", path, body=valid)[0], 409)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 1)

    def test_owner_edits_reassigns_cancels_and_restores_items(self):
        path = "/action-items/" + ITEM
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO meeting_participants(meeting_id,user_id) VALUES(%s,%s)",
                (MEETING, OUTSIDER),
            )
        status, data = self.call(
            "PATCH",
            path,
            body={
                "description": "Revised work",
                "assigneeId": OUTSIDER,
                "dueAt": "2026-12-10T12:00:00Z",
            },
        )
        self.assertEqual(status, 200)
        item = data["actionItem"]
        self.assertEqual(
            (item["description"], item["assigneeId"], item["assigneeName"]),
            ("Revised work", OUTSIDER, "Outsider"),
        )
        self.assertEqual(
            self.call("GET", "/action-items", "member")[1]["actionItems"], []
        )
        # Reassigning to someone not invited is rejected.
        self.assertEqual(
            self.call("PATCH", path, body={"assigneeId": OTHER_OWNER})[0], 400
        )
        # The owner reports no progress for someone else.
        self.assertEqual(self.call("PATCH", path, body={"progressNotes": "x"})[0], 400)
        _, cancelled = self.call("PATCH", path, body={"status": "cancelled"})
        self.assertEqual(cancelled["actionItem"]["status"], "cancelled")
        self.assertFalse(cancelled["actionItem"]["canUpdateProgress"])
        self.assertEqual(
            self.call("PATCH", path, "outsider", {"status": "completed"})[0], 409
        )
        self.assertEqual(
            self.call("PATCH", path, body={"status": "in_progress"})[0], 409
        )
        _, restored = self.call("PATCH", path, body={"status": "open"})
        self.assertEqual(restored["actionItem"]["status"], "open")
        self.assertEqual(
            self.call("PATCH", path, "outsider", {"status": "completed"})[0], 200
        )

    def decision_path(self, decision_id=None, meeting=MEETING):
        path = f"/meetings/{meeting}/decisions"
        return f"{path}/{decision_id}" if decision_id else path

    def add_decision(self, description="Ship on Friday", subject="owner"):
        return self.call(
            "POST", self.decision_path(), subject, {"description": description}
        )

    def recorded(self, description="Ship on Friday", subject="owner"):
        """Record a decision, failing with the response body if it was refused."""
        status, data = self.add_decision(description, subject)
        self.assertEqual(status, 201, data)
        return data["meeting"]["decisions"][-1]

    def test_owner_records_decision_with_author_time_and_meeting(self):
        status, data = self.add_decision("  Ship on Friday  ")
        self.assertEqual(status, 201, data)
        self.assertEqual(len(data["meeting"]["decisions"]), 1)
        decision = data["meeting"]["decisions"][0]
        self.assertEqual(decision["description"], "Ship on Friday")
        self.assertEqual(decision["authorId"], OWNER)
        self.assertEqual(decision["authorName"], "Owner")
        self.assertIsNotNone(datetime.fromisoformat(decision["createdAt"]).tzinfo)
        self.assertEqual(
            self.scalar(
                "SELECT meeting_id::text FROM decisions WHERE id = %s",
                (decision["id"],),
            ),
            MEETING,
        )

    def test_owner_edits_decision_without_changing_author_or_recorded_time(self):
        before = self.recorded("Original")
        status, data = self.call(
            "PATCH",
            self.decision_path(before["id"]),
            "owner",
            {"description": " Revised "},
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(data["meeting"]["decisions"]), 1)
        after = data["meeting"]["decisions"][0]
        self.assertEqual(after["description"], "Revised")
        for field in ("id", "authorId", "authorName", "createdAt"):
            self.assertEqual(after[field], before[field])
        # The database trigger moves updatedAt forward, so edits are visible.
        self.assertEqual(before["updatedAt"], before["createdAt"])
        self.assertGreater(
            datetime.fromisoformat(after["updatedAt"]),
            datetime.fromisoformat(after["createdAt"]),
        )

    def test_decisions_persist_for_later_requests_and_participants(self):
        self.recorded("First")
        self.recorded("Second")
        # Every call is a new request, as after a refresh or signing in again.
        for subject in ("owner", "member"):
            _, data = self.call("GET", f"/meetings/{MEETING}", subject)
            self.assertEqual(
                [d["description"] for d in data["meeting"]["decisions"]],
                ["First", "Second"],
            )
        self.assertEqual(self.scalar("SELECT count(*) FROM decisions"), 2)

    def test_decisions_belong_to_their_own_meeting(self):
        self.recorded("Ours")
        status, theirs = self.call(
            "POST",
            self.decision_path(meeting=OTHER_MEETING),
            "other-owner",
            {"description": "Theirs"},
        )
        self.assertEqual(status, 201, theirs)
        theirs_id = theirs["meeting"]["decisions"][0]["id"]
        _, ours = self.call("GET", f"/meetings/{MEETING}")
        self.assertEqual(
            [d["description"] for d in ours["meeting"]["decisions"]], ["Ours"]
        )
        # A decision cannot be changed through a different meeting's URL.
        for meeting in (MEETING, OTHER_MEETING):
            with self.subTest(meeting=meeting):
                status, _ = self.call(
                    "PATCH",
                    self.decision_path(theirs_id, meeting),
                    "owner",
                    {"description": "Hijacked"},
                )
                self.assertEqual(status, 404)
        self.assertEqual(
            self.scalar(
                "SELECT description FROM decisions WHERE id = %s", (theirs_id,)
            ),
            "Theirs",
        )
        self.assertEqual(
            self.call(
                "PATCH",
                self.decision_path(str(uuid4())),
                "owner",
                {"description": "Nothing here"},
            )[0],
            404,
        )
        self.assertEqual(
            self.call(
                "PATCH",
                self.decision_path("not-a-uuid"),
                "owner",
                {"description": "Bad id"},
            )[0],
            400,
        )

    def test_empty_or_invalid_decisions_are_rejected(self):
        decision_id = self.recorded("Keep me")["id"]
        for body in [
            {},
            {"description": ""},
            {"description": "   \n\t"},
            {"description": None},
            {"description": 42},
            {"description": ["text"]},
            {"description": "x" * 2001},
            {"description": "bad\x00text"},
            {"description": "Fine", "authorId": MEMBER},
            {"description": "Fine", "createdAt": "2020-01-01T00:00:00Z"},
            {"description": "Fine", "meetingId": OTHER_MEETING},
        ]:
            with self.subTest(body=body):
                self.assertEqual(
                    self.call("POST", self.decision_path(), "owner", body)[0], 400
                )
                self.assertEqual(
                    self.call("PATCH", self.decision_path(decision_id), "owner", body)[
                        0
                    ],
                    400,
                )
        for raw in ["{", "null", "[]"]:
            request = event("POST", self.decision_path())
            request["body"] = raw
            self.assertEqual(
                self.handler.lambda_handler(request, None)["statusCode"], 400
            )
        self.assertEqual(self.scalar("SELECT count(*) FROM decisions"), 1)
        self.assertEqual(self.scalar("SELECT description FROM decisions"), "Keep me")
        # The limit itself is allowed.
        self.assertEqual(self.add_decision("x" * 2000)[0], 201)

    def test_only_meeting_owner_can_record_or_edit_decisions(self):
        decision_id = self.recorded("Original")["id"]
        for subject, expected in (
            ("member", 403),
            ("outsider", 404),
            ("other-owner", 404),
        ):
            with self.subTest(subject=subject):
                self.assertEqual(self.add_decision("Intruder", subject)[0], expected)
                self.assertEqual(
                    self.call(
                        "PATCH",
                        self.decision_path(decision_id),
                        subject,
                        {"description": "Changed"},
                    )[0],
                    expected,
                )
        # Permission is checked before the body, so an unauthorized empty
        # request is a 403, not a validation error.
        self.assertEqual(self.add_decision("", "member")[0], 403)
        for method, path in (
            ("POST", self.decision_path()),
            ("PATCH", self.decision_path(decision_id)),
        ):
            request = event(method, path, body={"description": "Forged"})
            request["requestContext"] = {}
            request["headers"] = {"X-Auth-Token": "forged-token"}
            self.assertEqual(
                self.handler.lambda_handler(request, None)["statusCode"], 401
            )
        self.assertEqual(self.scalar("SELECT count(*) FROM decisions"), 1)
        self.assertEqual(self.scalar("SELECT description FROM decisions"), "Original")
        # Participants can still read them.
        _, seen = self.call("GET", f"/meetings/{MEETING}", "member")
        self.assertFalse(seen["meeting"]["canManage"])
        self.assertEqual(len(seen["meeting"]["decisions"]), 1)

    def test_decisions_cannot_change_while_meeting_is_being_deleted(self):
        decision_id = self.recorded("Original")["id"]
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE meetings SET deletion_started_at = now() WHERE id = %s",
                (MEETING,),
            )
        self.assertEqual(self.add_decision("More")[0], 409)
        self.assertEqual(
            self.call(
                "PATCH",
                self.decision_path(decision_id),
                "owner",
                {"description": "Changed"},
            )[0],
            409,
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM decisions"), 1)
        self.assertEqual(self.scalar("SELECT description FROM decisions"), "Original")
    def search(self, term=None, subject="owner"):
        request = event("GET", "/search", subject)
        if term is not None:
            request["queryStringParameters"] = {"q": term}
        result = self.handler.lambda_handler(request, None)
        return result["statusCode"], json.loads(result["body"])

    def add_meeting(self, title, owner=OWNER, starts="now()", members=()):
        meeting_id = str(uuid4())
        with self.db, self.db.cursor() as cur:
            cur.execute(
                f"INSERT INTO meetings(id,owner_id,title,starts_at,ends_at) "
                f"VALUES(%s,%s,%s,{starts},{starts}+interval '1 hour')",
                (meeting_id, owner, title),
            )
            for user_id in members:
                cur.execute(
                    "INSERT INTO meeting_participants(meeting_id,user_id) VALUES(%s,%s)",
                    (meeting_id, user_id),
                )
        return meeting_id

    def add_decision_row(self, meeting_id, description, author=OWNER):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO decisions(meeting_id,author_id,description) VALUES(%s,%s,%s) RETURNING id",
                (meeting_id, author, description),
            )
            return str(cur.fetchone()[0])

    def add_action_row(self, meeting_id, description, assignee=MEMBER):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO action_items(meeting_id,created_by,assignee_id,description,due_at) "
                "VALUES(%s,%s,%s,%s,now()+interval '1 day') RETURNING id",
                (meeting_id, OWNER, assignee, description),
            )
            return str(cur.fetchone()[0])

    def test_search_finds_titles_decisions_and_action_items(self):
        decision_id = self.add_decision_row(MEETING, "Adopt the quarterly roadmap")
        status, data = self.search("our meeting")
        self.assertEqual(status, 200)
        self.assertEqual(len(data["results"]), 1)
        title_hit = data["results"][0]
        self.assertEqual(
            (title_hit["matchType"], title_hit["meetingId"], title_hit["itemId"]),
            ("meeting", MEETING, None),
        )
        self.assertEqual(title_hit["title"], "Our meeting")
        self.assertIsNotNone(title_hit["startsAt"])

        _, data = self.search("roadmap")
        self.assertEqual(len(data["results"]), 1)
        hit = data["results"][0]
        self.assertEqual(
            (hit["matchType"], hit["meetingId"], hit["itemId"], hit["title"]),
            ("decision", MEETING, decision_id, "Our meeting"),
        )
        self.assertEqual(hit["text"], "Adopt the quarterly roadmap")

        _, data = self.search("assigned work")
        self.assertEqual(len(data["results"]), 1)
        hit = data["results"][0]
        self.assertEqual(
            (hit["matchType"], hit["meetingId"], hit["itemId"]),
            ("action_item", MEETING, ITEM),
        )

    def test_search_is_case_insensitive_partial_and_trims_input(self):
        self.add_decision_row(MEETING, "Adopt the Quarterly Roadmap")
        for term in ["QUARTERLY", "terly road", "  roadmap  "]:
            with self.subTest(term=term):
                status, data = self.search(term)
                self.assertEqual(status, 200)
                self.assertEqual(len(data["results"]), 1)

    def test_search_one_term_can_match_all_three_kinds_in_one_meeting(self):
        self.add_decision_row(MEETING, "Budget approved")
        self.add_action_row(MEETING, "Send budget summary")
        with self.db, self.db.cursor() as cur:
            cur.execute("UPDATE meetings SET title='Budget review' WHERE id=%s", (MEETING,))
        _, data = self.search("budget")
        self.assertEqual(
            sorted(r["matchType"] for r in data["results"]),
            ["action_item", "decision", "meeting"],
        )
        self.assertEqual({r["meetingId"] for r in data["results"]}, {MEETING})

    def test_participant_can_search_the_meeting_they_are_in(self):
        self.add_decision_row(MEETING, "Hire a designer")
        status, data = self.search("designer", "member")
        self.assertEqual(status, 200)
        self.assertEqual([r["meetingId"] for r in data["results"]], [MEETING])

    def test_search_never_returns_meetings_the_user_cannot_access(self):
        # Matching content exists only in OTHER_MEETING.
        self.add_decision_row(OTHER_MEETING, "Confidential acquisition plan", OTHER_OWNER)
        self.add_action_row(OTHER_MEETING, "Confidential layoffs list", OTHER_OWNER)
        for subject in ["owner", "member", "outsider"]:
            for term in ["private meeting", "confidential", "acquisition", "layoffs"]:
                with self.subTest(subject=subject, term=term):
                    status, data = self.search(term, subject)
                    self.assertEqual(status, 200)
                    self.assertEqual(data, {"results": [], "truncated": False})
        # The rightful owner still finds it.
        _, data = self.search("confidential", "other-owner")
        self.assertEqual(len(data["results"]), 2)
        # An outsider gets the same empty shape as for a term that matches nothing,
        # so the response cannot reveal that hidden matches exist.
        self.assertEqual(
            self.search("confidential", "outsider"),
            self.search("zzz-no-such-thing", "outsider"),
        )

    def test_search_only_returns_matches_from_accessible_meetings_when_mixed(self):
        self.add_decision_row(MEETING, "Shared launch date")
        self.add_decision_row(OTHER_MEETING, "Secret launch date", OTHER_OWNER)
        _, data = self.search("launch date")
        self.assertEqual([r["meetingId"] for r in data["results"]], [MEETING])
        _, data = self.search("launch date", "other-owner")
        self.assertEqual([r["meetingId"] for r in data["results"]], [OTHER_MEETING])

    def test_assignee_outside_the_meeting_cannot_find_its_content(self):
        # Assigned work does not grant access to the whole meeting's records.
        item = self.add_action_row(MEETING, "Prepare outsider handoff", OUTSIDER)
        status, data = self.search("handoff", "outsider")
        self.assertEqual((status, data["results"]), (200, []))
        self.assertTrue(item)

    def test_search_results_stop_when_access_is_revoked(self):
        self.add_decision_row(MEETING, "Approve vendor contract")
        self.assertEqual(len(self.search("vendor", "member")[1]["results"]), 1)
        self.assertEqual(
            self.call("DELETE", f"/meetings/{MEETING}/participants/{MEMBER}")[0], 200
        )
        self.assertEqual(self.search("vendor", "member")[1]["results"], [])
        self.assertEqual(len(self.search("vendor", "owner")[1]["results"]), 1)

    def test_search_hides_meetings_being_deleted_and_deleted_meetings(self):
        self.add_decision_row(MEETING, "Approve vendor contract")
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "UPDATE meetings SET deletion_started_at = now() WHERE id = %s",
                (MEETING,),
            )
        for term in ["vendor", "our meeting", "assigned work"]:
            with self.subTest(term=term):
                self.assertEqual(self.search(term)[1]["results"], [])
        with self.db, self.db.cursor() as cur:
            cur.execute("UPDATE meetings SET deletion_started_at = NULL WHERE id = %s", (MEETING,))
        self.assertEqual(len(self.search("vendor")[1]["results"]), 1)
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        self.assertEqual(self.search("vendor")[1]["results"], [])

    def test_search_reflects_edited_records(self):
        decision_id = self.add_decision_row(MEETING, "Original wording")
        self.call(
            "PATCH",
            self.decision_path(decision_id),
            "owner",
            {"description": "Revised wording"},
        )
        self.assertEqual(self.search("original")[1]["results"], [])
        self.assertEqual(len(self.search("revised")[1]["results"]), 1)

    def test_search_empty_result_is_a_successful_empty_response(self):
        status, data = self.search("nothing matches this")
        self.assertEqual(status, 200)
        self.assertEqual(data, {"results": [], "truncated": False})

    def test_search_rejects_missing_blank_oversized_and_invalid_terms(self):
        for term in [None, "", "   ", "\t\n", "x" * 101, "bad\x00term"]:
            with self.subTest(term=term):
                status, data = self.search(term)
                self.assertEqual(status, 400)
                self.assertIn("message", data)
        # The limit itself is allowed.
        self.assertEqual(self.search("x" * 100)[0], 200)
        request = event("GET", "/search")
        request["queryStringParameters"] = {"q": 42}
        self.assertEqual(self.handler.lambda_handler(request, None)["statusCode"], 400)

    def test_search_treats_wildcards_literally(self):
        with self.db, self.db.cursor() as cur:
            cur.execute("UPDATE meetings SET title='Plan A' WHERE id=%s", (MEETING,))
        pct = self.add_meeting("Hit 100% of goals")
        under = self.add_meeting("snake_case naming")
        bang = self.add_meeting("Ship it! today")
        for term, expected in [("%", pct), ("_", under), ("!", bang), ("100%", pct)]:
            with self.subTest(term=term):
                _, data = self.search(term)
                self.assertEqual([r["meetingId"] for r in data["results"]], [expected])
        # "%" and "_" must not behave as match-everything wildcards.
        self.assertEqual(self.search("P%A")[1]["results"], [])
        self.assertEqual(self.search("Pl_n")[1]["results"], [])

    def test_search_is_safe_against_sql_injection_attempts(self):
        for term in ["' OR '1'='1", "'; DROP TABLE meetings; --", "%' OR TRUE --"]:
            with self.subTest(term=term):
                status, data = self.search(term)
                self.assertEqual((status, data["results"]), (200, []))
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)

    def test_search_orders_newest_meeting_first(self):
        old = self.add_meeting("Budget old", starts="now() - interval '30 days'")
        new = self.add_meeting("Budget new", starts="now() + interval '30 days'")
        mid = self.add_meeting("Budget mid", starts="now()")
        _, data = self.search("budget")
        self.assertEqual([r["meetingId"] for r in data["results"]], [new, mid, old])

    def test_search_limits_results_and_reports_truncation(self):
        for number in range(50):
            self.add_decision_row(MEETING, f"Capped item {number}")
        _, data = self.search("capped item")
        self.assertEqual((len(data["results"]), data["truncated"]), (50, False))
        self.add_decision_row(MEETING, "Capped item 50")
        _, data = self.search("capped item")
        self.assertEqual((len(data["results"]), data["truncated"]), (50, True))

    def test_search_results_expose_only_the_documented_fields(self):
        self.add_decision_row(MEETING, "Adopt the roadmap")
        _, data = self.search("roadmap")
        self.assertEqual(set(data), {"results", "truncated"})
        self.assertEqual(
            set(data["results"][0]),
            {"meetingId", "title", "startsAt", "matchType", "text", "itemId"},
        )

    def test_search_truncates_long_matching_text_in_results(self):
        self.add_decision_row(MEETING, "needle " + "x" * 1500)
        _, data = self.search("needle")
        self.assertEqual(len(data["results"][0]["text"]), 300)

    def test_search_requires_an_authorizer_identity(self):
        request = event("GET", "/search")
        request["requestContext"] = {}
        request["headers"] = {"X-Auth-Token": "forged-token"}
        request["queryStringParameters"] = {"q": "meeting"}
        self.assertEqual(self.handler.lambda_handler(request, None)["statusCode"], 401)

    def test_search_only_supports_get(self):
        for method in ["POST", "PATCH", "DELETE"]:
            with self.subTest(method=method):
                request = event(method, "/search")
                request["queryStringParameters"] = {"q": "meeting"}
                self.assertEqual(
                    self.handler.lambda_handler(request, None)["statusCode"], 404
                )

    def test_search_database_failure_is_sanitized(self):
        with patch.object(
            self.handler, "_search", side_effect=RuntimeError("secret-database-detail")
        ):
            status, data = self.search("meeting")
        self.assertEqual(status, 500)
        self.assertNotIn("secret", json.dumps(data))
        self.assertEqual(self.search("meeting")[0], 200)

    def test_directory_only_exposes_display_names_and_ids(self):
        status, data = self.call("GET", "/users")
        self.assertEqual(status, 200)
        self.assertTrue(data["users"])
        self.assertEqual(set(data["users"][0]), {"id", "displayName"})

    def test_invalid_json_and_ids_have_readable_errors(self):
        for body in ["{", "null", "[]", '"text"']:
            request = event("PATCH", "/profile")
            request["body"] = body
            self.assertEqual(
                self.handler.lambda_handler(request, None)["statusCode"], 400
            )
        self.assertEqual(self.call("GET", "/meetings/not-a-uuid")[0], 400)
        self.assertEqual(self.call("GET", "/meetings/" + str(uuid4()))[0], 404)

    def test_base64_body_and_gateway_stage_path_parameters(self):
        request = event("PATCH", "/profile", "member")
        request["body"] = base64.b64encode(b'{"notificationsEnabled":false}').decode()
        request["isBase64Encoded"] = True
        self.assertEqual(self.handler.lambda_handler(request, None)["statusCode"], 200)
        request = event("GET", "/meetings/{meetingId}", "member")
        request["path"] = "/prod/meetings/" + MEETING
        request["pathParameters"] = {"meetingId": MEETING}
        self.assertEqual(self.handler.lambda_handler(request, None)["statusCode"], 200)

    def test_database_failure_is_sanitized_and_following_requests_work(self):
        with patch.object(
            self.handler,
            "_dispatch",
            side_effect=RuntimeError("secret-database-detail"),
        ):
            status, data = self.call("GET", "/profile")
        self.assertEqual(status, 500)
        self.assertNotIn("secret", json.dumps(data))
        self.assertEqual(self.call("GET", "/profile")[0], 200)

    def test_create_saves_full_meeting_and_deduplicates_members(self):
        status, data = self.call(
            "POST",
            "/meetings",
            "owner",
            {
                "title": "Planning",
                "description": "A short description",
                "agenda": "First topic\nSecond topic",
                "startsAt": "2026-12-01T10:00:00-05:00",
                "endsAt": "2026-12-01T11:00:00-05:00",
                "status": "scheduled",
                "participantIds": [MEMBER, MEMBER.upper(), OWNER, OUTSIDER],
            },
        )
        self.assertEqual(status, 201)
        meeting = data["meeting"]
        self.assertEqual(meeting["ownerName"], "Owner")
        self.assertEqual(
            {p["id"] for p in meeting["participants"]}, {OWNER, MEMBER, OUTSIDER}
        )
        self.assertEqual(sum(p["isOwner"] for p in meeting["participants"]), 1)
        _, saved = self.call("GET", "/meetings/" + meeting["id"], "member")
        self.assertEqual(saved["meeting"]["agenda"], "First topic\nSecond topic")
        self.assertEqual(saved["meeting"]["description"], "A short description")
        self.assertEqual(saved["meeting"]["startsAt"], "2026-12-01T15:00:00+00:00")

    def test_invalid_participants_roll_back_entire_creation(self):
        for ids in [[str(uuid4())], "not-a-list", [None], [MEMBER] * 201]:
            with self.subTest(ids=ids):
                status, _ = self.call(
                    "POST",
                    "/meetings",
                    "new-user",
                    {
                        "title": "Should not exist",
                        "startsAt": "2026-12-01T10:00:00Z",
                        "participantIds": ids,
                    },
                )
                self.assertEqual(status, 400)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)
        self.assertEqual(
            self.scalar("SELECT count(*) FROM users WHERE cognito_sub='new-user'"), 0
        )

    def test_owner_can_replace_members_and_edit_fields_in_one_save(self):
        path = "/meetings/" + MEETING
        status, updated = self.call(
            "PATCH",
            path,
            "owner",
            {
                "title": "Revised",
                "agenda": "New agenda",
                "description": "New description",
                "startsAt": "2026-12-02T10:00:00Z",
                "endsAt": None,
                "status": "completed",
                "participantIds": [OUTSIDER, OUTSIDER],
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            {p["id"] for p in updated["meeting"]["participants"]}, {OWNER, OUTSIDER}
        )
        self.assertEqual(self.call("GET", path, "member")[0], 404)
        _, loaded = self.call("GET", path, "outsider")
        for field, value in {
            "title": "Revised",
            "agenda": "New agenda",
            "description": "New description",
            "status": "completed",
            "endsAt": None,
        }.items():
            self.assertEqual(loaded["meeting"][field], value)
        # Removing membership does not revoke independently assigned work.
        self.assertEqual(
            self.call(
                "PATCH", "/action-items/" + ITEM, "member", {"status": "completed"}
            )[0],
            200,
        )

    def test_replacing_members_always_keeps_owner_and_preserves_notes(self):
        self.assertEqual(
            self.call(
                "PATCH", "/meetings/" + MEETING, "owner", {"notes": "Keep these notes"}
            )[0],
            200,
        )
        _, result = self.call(
            "PATCH", "/meetings/" + MEETING, "owner", {"participantIds": []}
        )
        self.assertEqual([p["id"] for p in result["meeting"]["participants"]], [OWNER])
        self.assertEqual(result["meeting"]["notes"], "Keep these notes")

    def test_invalid_edit_leaves_existing_fields_and_members_unchanged(self):
        status, _ = self.call(
            "PATCH",
            "/meetings/" + MEETING,
            "owner",
            {
                "title": "Should not save",
                "participantIds": [str(uuid4())],
            },
        )
        self.assertEqual(status, 400)
        self.assertEqual(
            self.scalar("SELECT title FROM meetings WHERE id=%s", (MEETING,)),
            "Our meeting",
        )
        self.assertEqual(
            self.scalar(
                "SELECT count(*) FROM meeting_participants WHERE meeting_id=%s AND user_id=%s",
                (MEETING, MEMBER),
            ),
            1,
        )

    def test_notes_save_and_clear_without_changing_other_meeting_data(self):
        path = "/meetings/" + MEETING
        self.call("PATCH", path, "owner", {"agenda": "Keep agenda"})
        for notes in ["First line\nSecond line", "Updated notes", ""]:
            self.assertEqual(
                self.call("PATCH", path, "owner", {"notes": notes})[0], 200
            )
            _, loaded = self.call("GET", path, "member")
            self.assertEqual(loaded["meeting"]["notes"], notes)
            self.assertEqual(loaded["meeting"]["agenda"], "Keep agenda")
            self.assertIn(MEMBER, {p["id"] for p in loaded["meeting"]["participants"]})

    def test_members_cannot_change_notes_or_membership_with_bulk_patch(self):
        for body in [{"notes": "Unauthorized"}, {"participantIds": [OUTSIDER]}]:
            for subject, expected in [
                ("member", 403),
                ("outsider", 404),
                ("other-owner", 404),
            ]:
                with self.subTest(subject=subject, body=body):
                    self.assertEqual(
                        self.call("PATCH", "/meetings/" + MEETING, subject, body)[0],
                        expected,
                    )

    def test_meeting_details_include_existing_decisions_and_assignment_names(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO decisions(meeting_id,author_id,description) VALUES(%s,%s,%s)",
                (MEETING, OWNER, "Recorded decision"),
            )
        status, data = self.call("GET", "/meetings/" + MEETING, "member")
        self.assertEqual(status, 200)
        self.assertEqual(
            data["meeting"]["decisions"][0]["description"], "Recorded decision"
        )
        self.assertEqual(data["meeting"]["decisions"][0]["authorName"], "Owner")
        self.assertEqual(data["meeting"]["actionItems"][0]["assigneeName"], "Member")

    def test_meeting_details_include_existing_decisions_and_assignment_names(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO decisions(meeting_id,author_id,description) VALUES(%s,%s,%s)",
                (MEETING, OWNER, "Recorded decision"),
            )
        status, data = self.call("GET", "/meetings/" + MEETING, "member")
        self.assertEqual(status, 200)
        self.assertEqual(
            data["meeting"]["decisions"][0]["description"], "Recorded decision"
        )
        self.assertEqual(data["meeting"]["decisions"][0]["authorName"], "Owner")
        self.assertEqual(data["meeting"]["actionItems"][0]["assigneeName"], "Member")

    def test_invalid_extended_meeting_fields_do_not_create_records(self):
        for extra in [
            {"status": "invalid"},
            {"agenda": None},
            {"description": "x" * 20001},
        ]:
            with self.subTest(extra=extra):
                status, _ = self.call(
                    "POST",
                    "/meetings",
                    "owner",
                    {"title": "Test", "startsAt": "2026-12-01T10:00:00Z", **extra},
                )
                self.assertEqual(status, 400)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)


if __name__ == "__main__":
    unittest.main()
