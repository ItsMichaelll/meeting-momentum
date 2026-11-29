import type { MeetingDetails, MeetingInput, MeetingStatus } from "./api";

export function recordingForStatus(status: MeetingStatus, file: File | null) {
  return status === "completed" ? file : null;
}

export async function createMeetingWithRecording(
  input: MeetingInput,
  file: File | null,
  create: (input: MeetingInput) => Promise<{ meeting: MeetingDetails }>,
  startUpload: (meeting: MeetingDetails, file: File) => void,
) {
  const { meeting } = await create(input);
  const recording = recordingForStatus(input.status, file);
  if (recording) startUpload(meeting, recording);
  return meeting;
}
