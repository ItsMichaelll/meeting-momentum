"""API authorization against a disposable PostgreSQL schema, never AWS.

Run with MM_RUN_DATABASE_TESTS=true and standard PGHOST/PGPORT/PGUSER/
PGPASSWORD/PGDATABASE settings. The fixture schema is removed after the suite.
"""

import base64
import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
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

    def call(self, method, path, subject="owner", body=None):
        result = self.handler.lambda_handler(event(method, path, subject, body), None)
        return result["statusCode"], json.loads(result["body"])

    def scalar(self, query, params=()):
        with self.db, self.db.cursor() as cur:
            cur.execute(query, params)
            return cur.fetchone()[0]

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
        self.assertTrue(self.call("GET", f"/meetings/{MEETING}")[1]["meeting"]["deleting"])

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
        storage = MagicMock()
        # The first object is removed, then storage fails on the second.
        storage.delete_object.side_effect = [None, RuntimeError("storage unavailable")]
        with (
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
        ):
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 503)
            # The deleted object's row is gone for good; the other is kept.
            self.assertEqual(
                self.scalar("SELECT array_agg(id::text) FROM uploaded_files"), [second]
            )
            _, details = self.call("GET", f"/meetings/{MEETING}", "member")
            self.assertTrue(details["meeting"]["deleting"])
            self.assertEqual(len(details["meeting"]["recordings"]), 1)
            _, listed = self.call("GET", "/meetings")
            self.assertTrue(
                next(m for m in listed["meetings"] if m["id"] == MEETING)["deleting"]
            )
            # The meeting is read-only while deletion is unfinished.
            for method, path, subject, body in [
                ("PATCH", f"/meetings/{MEETING}", "owner", {"title": "Renamed"}),
                ("POST", f"/meetings/{MEETING}/participants", "owner", {"userId": OUTSIDER}),
                ("DELETE", f"/meetings/{MEETING}/participants/{MEMBER}", "owner", None),
                ("PATCH", f"/meetings/{MEETING}/recordings/{second}", "owner", None),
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
            # Retrying resumes with the remaining file and finishes the deletion.
            storage.delete_object.side_effect = None
            self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 200)
        self.assertEqual(
            [c.kwargs["Key"] for c in storage.delete_object.call_args_list],
            [first + ".mp4", second + ".mp4", second + ".mp4"],
        )
        self.assertEqual(self.scalar("SELECT count(*) FROM uploaded_files"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 0)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 1)
        self.assertEqual(self.call("GET", f"/meetings/{MEETING}")[0], 404)

    def start_upload(self, subject="owner", **overrides):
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
            patch.dict(os.environ, {"MEDIA_BUCKET": "media-bucket"}),
            patch.object(self.handler, "_s3", return_value=storage),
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
        storage.head_object.side_effect = ClientError(
            {"Error": {"Code": "404"}}, "HeadObject"
        )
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

    def test_deletion_preserves_links_to_external_jobs(self):
        with self.db, self.db.cursor() as cur:
            cur.execute(
                "INSERT INTO reminders(action_item_id,recipient_id,scheduled_for,scheduler_name) VALUES(%s,%s,now(),'external-schedule')",
                (ITEM, MEMBER),
            )
        self.assertEqual(self.call("DELETE", f"/meetings/{MEETING}")[0], 409)
        self.assertEqual(self.scalar("SELECT count(*) FROM meetings"), 2)
        self.assertEqual(self.scalar("SELECT count(*) FROM action_items"), 1)
        self.assertEqual(self.scalar("SELECT count(*) FROM reminders"), 1)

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
