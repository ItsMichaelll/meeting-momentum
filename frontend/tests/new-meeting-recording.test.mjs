import assert from "node:assert/strict";
import test from "node:test";
import {
  createMeetingWithRecording,
  recordingForStatus,
} from "../app/lib/new-meeting-recording.ts";

const file = new File(["video"], "review.mp4", { type: "video/mp4" });
const input = {
  title: "Design review",
  status: "completed",
  startsAt: "2020-01-10T09:00:00Z",
  endsAt: null,
  description: "",
  agenda: "",
  participantIds: [],
};
const meeting = { ...input, id: "created-meeting" };

for (const status of ["scheduled", "cancelled"]) {
  test(`leaving Completed for ${status} discards the file, including on return`, () => {
    const cleared = recordingForStatus(status, file);
    assert.equal(cleared, null);
    assert.equal(recordingForStatus("completed", cleared), null);
  });

  test(`creating a past ${status} meeting cannot start a stale upload`, async () => {
    const draft = { ...input, status };
    const created = { ...meeting, status };
    const create = async (submitted) => {
      assert.deepEqual(submitted, draft);
      return { meeting: created };
    };
    const result = await createMeetingWithRecording(draft, file, create, () =>
      assert.fail("unexpected upload"),
    );
    assert.equal(result, created);
  });
}

test("a Completed meeting can be created without a recording", async () => {
  const result = await createMeetingWithRecording(
    input,
    null,
    async () => ({ meeting }),
    () => assert.fail("unexpected upload"),
  );
  assert.equal(result, meeting);
});

test("upload starts once, after creation succeeds, using the saved meeting", async () => {
  const uploads = [];
  let finishCreating;
  const creation = new Promise((resolve) => {
    finishCreating = resolve;
  });
  const saving = createMeetingWithRecording(
    input,
    file,
    () => creation,
    (...args) => uploads.push(args),
  );
  assert.deepEqual(uploads, []);
  finishCreating({ meeting });
  assert.equal(await saving, meeting);
  assert.deepEqual(uploads, [[meeting, file]]);
});

test("a failed creation cannot queue a recording", async () => {
  await assert.rejects(
    createMeetingWithRecording(
      input,
      file,
      async () => {
        throw new Error("Meeting creation failed");
      },
      () => assert.fail("unexpected upload"),
    ),
    /Meeting creation failed/,
  );
});
