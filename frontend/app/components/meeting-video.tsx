"use client";

import type {
  AudioVideoFacade,
  AudioVideoObserver,
  MeetingSessionStatus,
  VideoTileState,
} from "amazon-chime-sdk-js";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  endVideoCall,
  fetchMeeting,
  joinVideoCall,
  startVideoRecording,
  stopVideoRecording,
  type MeetingDetails,
} from "../lib/api";
import type { ApplyMeetingPatch } from "../lib/meeting-changes";
import { Icon } from "./icons";
import { InPageLink } from "./in-page-link";
import { MeetingDialog, MeetingDialogTrigger } from "./meeting-dialog";
import { PendingLabel } from "./pending-label";
import { WorkStatus } from "./work-status";

// Chime reports call changes to the backend, so the page checks for them.
const CALL_REFRESH_MS = 10_000;

type Connection = "idle" | "connecting" | "connected" | "reconnecting";
type Device = "microphone" | "camera";
type OwnerAction = "record" | "retry" | "stop" | "end";
type Tile = { id: number; local: boolean; userId: string | null };

const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

function deviceError(error: unknown, device: Device) {
  if (error instanceof Error) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return `Access to your ${device} is blocked. Allow it in your browser's site settings, then try again.`;
    }
    if (error.name === "NotFoundError") {
      return `No ${device} was found. Connect one and try again.`;
    }
    if (error.name === "NotReadableError") {
      return `We couldn't open your ${device}. Check that another app isn't using it, then try again.`;
    }
  }
  return `We couldn't turn on your ${device}. Check that it's connected and allowed in your browser, then try again.`;
}

// Device IDs stay hidden until the browser has been granted access.
async function requestDevice(kind: "audio" | "video") {
  if (!navigator.mediaDevices)
    throw new Error("Video calls need a secure (HTTPS) page.");
  const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true });
  const deviceId = stream.getTracks()[0]?.getSettings().deviceId;
  stream.getTracks().forEach((track) => track.stop());
  if (!deviceId) throw new Error("No device was found.");
  return deviceId;
}

function VideoTile({
  tile,
  name,
  audioVideo,
}: {
  tile: Tile;
  name: string;
  audioVideo: AudioVideoFacade;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) audioVideo.bindVideoElement(tile.id, video.current);
    return () => audioVideo.unbindVideoElement(tile.id);
  }, [audioVideo, tile.id]);
  return (
    <figure className="video-tile">
      <video ref={video} autoPlay playsInline muted />
      <figcaption>{tile.local ? `${name} (you)` : name}</figcaption>
    </figure>
  );
}

export function MeetingVideo({
  meeting,
  onChange,
}: {
  meeting: MeetingDetails;
  onChange: ApplyMeetingPatch;
}) {
  const [audioVideo, setAudioVideo] = useState<AudioVideoFacade | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [micOn, setMicOn] = useState(false);
  const [connection, setConnection] = useState<Connection>("idle");
  const [cameraOn, setCameraOn] = useState(false);
  const [devicePending, setDevicePending] = useState<Device | null>(null);
  const [deviceFailure, setDeviceFailure] = useState<Device | null>(null);
  const [ownerPending, setOwnerPending] = useState<OwnerAction | null>(null);
  const [confirmation, setConfirmation] = useState<"record" | "end" | null>(
    null,
  );
  const [confirmationError, setConfirmationError] = useState("");
  const ownerBusy = useRef(false);
  const deviceBusy = useRef(false);
  const microphoneStarted = useRef(false);
  const updateRevision = useRef(0);
  const endedCallId = useRef<string | null>(null);
  const mounted = useRef(true);
  const focusNext = useRef(false);
  const joinButton = useRef<HTMLButtonElement>(null);
  const cancelJoinButton = useRef<HTMLButtonElement>(null);
  const microphoneButton = useRef<HTMLButtonElement>(null);
  const recordingStatus = useRef<HTMLDivElement>(null);
  const focusRecording = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const joinAttempt = useRef<AbortController | null>(null);
  const session = useRef<{
    audioVideo: AudioVideoFacade;
    observer: AudioVideoObserver;
  } | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const call = meeting.videoCall ?? null;
  const live = call?.active === true;
  const recording = live && call?.recordingStatus === "recording";
  const setupPending = recording && call?.recordingSetupPending === true;
  const processing = call?.recordingStatus === "processing";
  const canManage = meeting.canManage && !meeting.deleting;
  const canStartRecording =
    canManage && (call?.recordingStatus === "none" || setupPending);

  const canJoin =
    !meeting.deleting &&
    (live || (canManage && meeting.status !== "cancelled"));
  const inCall = connection === "connected" || connection === "reconnecting";

  const release = useCallback(async () => {
    joinAttempt.current?.abort();
    joinAttempt.current = null;
    microphoneStarted.current = false;
    deviceBusy.current = false;
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.audioVideo.removeObserver(current.observer);
    current.audioVideo.stopLocalVideoTile();
    current.audioVideo.stop();
    current.audioVideo.unbindAudioElement();
    await Promise.allSettled([
      current.audioVideo.stopVideoInput(),
      current.audioVideo.stopAudioInput(),
    ]);
  }, []);

  const resetCall = useCallback(() => {
    setAudioVideo(null);
    setTiles([]);
    setMicOn(false);
    setConnection("idle");
    setCameraOn(false);
    setDevicePending(null);
    setDeviceFailure(null);
  }, []);

  // Leaving the page must turn the camera and microphone off.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void release();
    };
  }, [release]);

  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const target =
      connection === "connecting"
        ? cancelJoinButton.current
        : connection === "connected"
          ? microphoneButton.current
          : (joinButton.current ?? heading.current);
    target?.focus({ preventScroll: true });
  }, [connection]);

  const applyVideoUpdate = useCallback(
    (updated: MeetingDetails) => {
      onChange((current) => {
        const recordings = current.recordings ?? [];
        const knownIds = new Set(recordings.map(({ id }) => id));
        const newRecordings = updated.recordings?.filter(
          ({ id }) => !knownIds.has(id),
        );
        return {
          videoCall:
            updated.videoCall?.active &&
            updated.videoCall.id === endedCallId.current
              ? current.videoCall
              : updated.videoCall,
          status: updated.status,
          deleting: updated.deleting,
          ...(newRecordings?.length
            ? { recordings: [...recordings, ...newRecordings] }
            : {}),
        };
      });
    },
    [onChange],
  );

  const shouldRefresh = !meeting.deleting;
  useEffect(() => {
    if (!shouldRefresh) return;
    const controller = new AbortController();
    let refreshing = false;
    const timer = window.setInterval(() => {
      if (refreshing || ownerBusy.current) return;
      const revision = updateRevision.current;
      refreshing = true;
      fetchMeeting(meeting.id, controller.signal)
        .then(({ meeting: updated }) => {
          if (
            !controller.signal.aborted &&
            revision === updateRevision.current
          ) {
            applyVideoUpdate(updated);
          }
        })
        // A missed refresh is retried on the next interval.
        .catch(() => undefined)
        .finally(() => {
          refreshing = false;
        });
    }, CALL_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [shouldRefresh, meeting.id, applyVideoUpdate]);

  async function join() {
    if (joinAttempt.current || !canJoin) return;
    const attempt = new AbortController();
    joinAttempt.current = attempt;
    const { signal } = attempt;
    focusNext.current = true;
    setConnection("connecting");
    setError("");
    setNotice("");
    let requestedSession = false;
    try {
      const data = await joinVideoCall(meeting.id);
      if (signal.aborted) return;
      requestedSession = true;
      const revision = ++updateRevision.current;
      // Refreshing call metadata is separate from establishing audio and video.
      void fetchMeeting(meeting.id, signal)
        .then(({ meeting: updated }) => {
          if (!signal.aborted && revision === updateRevision.current) {
            applyVideoUpdate(updated);
          }
        })
        .catch(() => undefined);
      const sdk = await import("amazon-chime-sdk-js");
      if (signal.aborted) return;
      const logger = new sdk.ConsoleLogger("video-call", sdk.LogLevel.ERROR);
      const devices = new sdk.DefaultDeviceController(logger);
      const configuration = new sdk.MeetingSessionConfiguration(
        data.session.meeting,
        data.session.attendee,
      );
      const meetingSession = new sdk.DefaultMeetingSession(
        configuration,
        logger,
        devices,
      );
      const av = meetingSession.audioVideo;
      let connectedOnce = false;
      const observer: AudioVideoObserver = {
        audioVideoDidStartConnecting(reconnecting) {
          if (!signal.aborted && reconnecting && connectedOnce)
            setConnection("reconnecting");
        },
        audioVideoDidStart() {
          if (signal.aborted) return;
          connectedOnce = true;
          const wasConnecting =
            document.activeElement === cancelJoinButton.current;
          if (wasConnecting) focusNext.current = true;
          setAudioVideo(av);
          setConnection("connected");
        },
        videoTileDidUpdate(state: VideoTileState) {
          if (signal.aborted || state.tileId === null || state.isContent)
            return;
          if (!state.localTile && !state.boundAttendeeId) return;
          const tile: Tile = {
            id: state.tileId,
            local: state.localTile,
            userId: state.boundExternalUserId,
          };
          setTiles((current) => {
            const existing = current.find((item) => item.id === tile.id);
            if (!existing) return [...current, tile];
            if (
              existing.local === tile.local &&
              existing.userId === tile.userId
            )
              return current;
            return current.map((item) => (item.id === tile.id ? tile : item));
          });
        },
        videoTileWasRemoved(tileId: number) {
          if (signal.aborted) return;
          setTiles((current) => current.filter((item) => item.id !== tileId));
        },
        audioVideoDidStop(status: MeetingSessionStatus) {
          if (session.current?.audioVideo !== av) return;
          const ended =
            status.statusCode() === sdk.MeetingSessionStatusCode.MeetingEnded;
          if (ended) {
            endedCallId.current = data.callId;
            ++updateRevision.current;
            onChange((current) => {
              const previous = current.videoCall;
              if (!previous || previous.id !== data.callId) return {};
              return {
                videoCall: {
                  ...previous,
                  active: false,
                  recordingStatus:
                    previous.recordingStatus === "recording"
                      ? "processing"
                      : previous.recordingStatus,
                },
              };
            });
          }
          const focused = document.activeElement;
          focusNext.current =
            focused instanceof HTMLElement &&
            Boolean(heading.current?.closest("section")?.contains(focused));
          void release();
          resetCall();
          setConfirmation(null);
          setNotice(ended ? "The video call has ended." : "");
          if (!ended)
            setError(
              "You were disconnected. Join again when your connection is back.",
            );
        },
      };
      av.addObserver(observer);
      session.current = { audioVideo: av, observer };
      av.realtimeMuteLocalAudio();
      if (audio.current) await av.bindAudioElement(audio.current);
      if (signal.aborted) return;
      av.start();
    } catch (err) {
      if (signal.aborted) return;
      focusNext.current = document.activeElement === cancelJoinButton.current;
      void release();
      resetCall();
      setError(message(err, "We couldn't join the video call. Try again."));
      if (!requestedSession) {
        const revision = ++updateRevision.current;
        void fetchMeeting(meeting.id)
          .then(({ meeting: updated }) => {
            if (mounted.current && revision === updateRevision.current)
              applyVideoUpdate(updated);
          })
          .catch(() => undefined);
      }
    }
  }

  function leave() {
    focusNext.current = true;
    void release();
    resetCall();
    setConfirmation(null);
    setError("");
    setNotice(
      inCall ? "You left the video call." : "You canceled your connection.",
    );
  }

  async function toggleDevice(device: Device) {
    const signal = joinAttempt.current?.signal;
    if (
      !audioVideo ||
      session.current?.audioVideo !== audioVideo ||
      !signal ||
      deviceBusy.current ||
      connection !== "connected"
    )
      return;
    deviceBusy.current = true;
    setDevicePending(device);
    setDeviceFailure(null);
    setError("");
    try {
      if (device === "microphone") {
        if (micOn) {
          audioVideo.realtimeMuteLocalAudio();
          setMicOn(false);
          return;
        }
        if (!microphoneStarted.current) {
          const deviceId = await requestDevice("audio");
          if (signal.aborted) return;
          await audioVideo.startAudioInput(deviceId);
          if (signal.aborted) {
            await audioVideo.stopAudioInput();
            return;
          }
          microphoneStarted.current = true;
        }
        if (!audioVideo.realtimeUnmuteLocalAudio()) {
          throw new Error("Microphone could not be unmuted.");
        }
        setMicOn(true);
      } else if (cameraOn) {
        audioVideo.stopLocalVideoTile();
        setCameraOn(false);
        await audioVideo.stopVideoInput();
      } else {
        const deviceId = await requestDevice("video");
        if (signal.aborted) return;
        await audioVideo.startVideoInput(deviceId);
        if (signal.aborted) {
          await audioVideo.stopVideoInput();
          return;
        }
        audioVideo.startLocalVideoTile();
        setCameraOn(true);
      }
    } catch (err) {
      if (!signal.aborted) {
        setDeviceFailure(device);
        setError(deviceError(err, device));
      }
    } finally {
      if (!signal.aborted) {
        deviceBusy.current = false;
        setDevicePending(null);
      }
    }
  }

  async function runOwnerAction(kind: OwnerAction) {
    if (ownerBusy.current || !canManage) return;
    ownerBusy.current = true;
    ++updateRevision.current;
    setOwnerPending(kind);
    setError("");
    setConfirmationError("");
    try {
      const action =
        kind === "end"
          ? endVideoCall
          : kind === "stop"
            ? stopVideoRecording
            : startVideoRecording;
      const { meeting: updated } = await action(meeting.id);
      if (!mounted.current) return;
      if (kind !== "end") focusRecording.current = true;
      applyVideoUpdate(updated);
      if (kind === "end") {
        focusNext.current = true;
        void release();
        resetCall();
        setNotice("The video call has ended.");
      }
      setConfirmation(null);
    } catch (err) {
      if (!mounted.current) return;
      const copy = message(
        err,
        "We couldn't update the video call. Try again.",
      );
      if (kind === "end" || kind === "record") setConfirmationError(copy);
      else setError(copy);
      // Setup can fail after capture starts. Refresh so Retry setup and Stop are shown.
      try {
        const { meeting: updated } = await fetchMeeting(meeting.id);
        if (mounted.current) {
          applyVideoUpdate(updated);
          if (
            kind === "record" &&
            updated.videoCall?.recordingStatus !== "none"
          ) {
            focusRecording.current = true;
            setConfirmation(null);
            setError(copy);
          }
        }
      } catch {
        // Keep the original error available to the person who took the action.
      }
    } finally {
      ownerBusy.current = false;
      if (mounted.current) setOwnerPending(null);
    }
  }

  const nameFor = (tile: Tile) =>
    meeting.participants.find((person) => person.id === tile.userId)
      ?.displayName ?? "Participant";

  const connectionLabel = {
    idle: "",
    connecting: "Connecting to the video call…",
    connected: "You joined the video call.",
    reconnecting: "Reconnecting to the video call…",
  }[connection];
  const recordingLabel = recording
    ? setupPending
      ? "Recording · setup needs attention"
      : "Recording"
    : processing
      ? "Preparing recording"
      : call?.recordingStatus === "ready"
        ? "Recording ready"
        : call?.recordingStatus === "failed"
          ? "Recording unavailable"
          : "";
  const ready = call?.recordingStatus === "ready";
  const failed = call?.recordingStatus === "failed";
  const endDialog = confirmation === "end";

  useLayoutEffect(() => {
    if (ownerPending || !focusRecording.current) return;
    focusRecording.current = false;
    recordingStatus.current?.focus({ preventScroll: true });
  }, [ownerPending]);
  const recordingDetail = setupPending
    ? canManage
      ? "Capture is running. Retry setup so the recording can be saved as an MP4."
      : "Capture is running. The owner needs to finish setting up the MP4."
    : recording
      ? "Audio and video from this call will be saved under Recordings."
      : processing
        ? "The MP4 will appear under Recordings. Transcription starts when it's ready."
        : failed
          ? "The call recording couldn't be saved."
          : "";

  return (
    <section
      className="meeting-section video-call"
      aria-labelledby="video-call-heading"
    >
      <div className="meeting-section-heading video-call-heading">
        <h2 id="video-call-heading" tabIndex={-1} ref={heading}>
          Video call
        </h2>
        {live && (
          <span className="video-live">
            <span aria-hidden="true" />
            Live
          </span>
        )}
      </div>
      <audio ref={audio} />
      <p className="video-announcement" role="status" aria-atomic="true">
        {connectionLabel}
      </p>
      <p className="video-announcement" role="status" aria-atomic="true">
        {recordingLabel}
      </p>
      {recordingLabel && (
        <div
          ref={recordingStatus}
          tabIndex={-1}
          className={`video-recording-status ${recording ? "video-recording-active" : failed ? "video-recording-failed" : ""}`}
        >
          <div>
            <strong>
              {recording && (
                <span className="video-record-dot" aria-hidden="true" />
              )}
              {recordingLabel}
            </strong>
            {recordingDetail && <p>{recordingDetail}</p>}
          </div>
          {ready && (
            <InPageLink targetId="recordings-heading">
              View recordings
            </InPageLink>
          )}
        </div>
      )}

      {audioVideo && inCall ? (
        <>
          <div className="video-stage">
            {tiles.length ? (
              <div className="video-grid">
                {tiles.map((tile) => (
                  <VideoTile
                    key={tile.id}
                    tile={tile}
                    name={nameFor(tile)}
                    audioVideo={audioVideo}
                  />
                ))}
              </div>
            ) : (
              <div className="video-audio-stage">
                <span className="video-stage-icon">
                  <Icon name="video-camera" size={23} />
                </span>
                <strong>No cameras are on</strong>
                <span>You can still talk and listen in the call.</span>
              </div>
            )}
          </div>
          <div className="video-connected-state">
            <span>
              {connection === "reconnecting" ? "Reconnecting…" : "In the call"}
            </span>
            <span>
              Mic {micOn ? "on" : "off"} <span aria-hidden="true">·</span>{" "}
              Camera {cameraOn ? "on" : "off"}
            </span>
          </div>
          <div
            className="video-controls"
            role="group"
            aria-label="Your call controls"
          >
            <button
              ref={microphoneButton}
              type="button"
              className="button button-secondary"
              aria-disabled={
                devicePending !== null || connection === "reconnecting"
              }
              onClick={() => void toggleDevice("microphone")}
            >
              <Icon name={micOn ? "mic" : "mic-off"} size={17} />
              <PendingLabel
                pending={devicePending === "microphone"}
                label={
                  micOn
                    ? "Mute mic"
                    : deviceFailure === "microphone"
                      ? "Retry mic"
                      : "Unmute mic"
                }
                pendingLabel="Opening mic…"
              />
            </button>
            <button
              type="button"
              className="button button-secondary"
              aria-disabled={
                devicePending !== null || connection === "reconnecting"
              }
              onClick={() => void toggleDevice("camera")}
            >
              <Icon
                name={cameraOn ? "video-camera" : "video-camera-off"}
                size={17}
              />
              <PendingLabel
                pending={devicePending === "camera"}
                label={
                  cameraOn
                    ? "Turn camera off"
                    : deviceFailure === "camera"
                      ? "Retry camera"
                      : "Turn camera on"
                }
                pendingLabel="Updating camera…"
              />
            </button>
            <button
              type="button"
              className="button button-secondary video-leave"
              onClick={leave}
            >
              Leave call
            </button>
          </div>
          {canManage && (
            <div className="video-host">
              <h3>Host controls</h3>
              <div
                className="video-controls"
                role="group"
                aria-label="Host controls"
              >
                {canStartRecording &&
                  (setupPending ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={ownerPending !== null}
                      onClick={() => void runOwnerAction("retry")}
                    >
                      <PendingLabel
                        pending={ownerPending === "retry"}
                        label="Retry recording setup"
                        pendingLabel="Retrying setup…"
                      />
                    </button>
                  ) : (
                    <MeetingDialogTrigger
                      className="button button-secondary"
                      disabled={ownerPending !== null}
                      onClick={() => {
                        setConfirmationError("");
                        setConfirmation("record");
                      }}
                    >
                      Start recording
                    </MeetingDialogTrigger>
                  ))}
                {recording && (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={ownerPending !== null}
                    onClick={() => void runOwnerAction("stop")}
                  >
                    <PendingLabel
                      pending={ownerPending === "stop"}
                      label="Stop recording"
                      pendingLabel="Stopping recording…"
                    />
                  </button>
                )}
                <MeetingDialogTrigger
                  className="button button-danger video-end"
                  disabled={ownerPending !== null}
                  onClick={() => {
                    setConfirmationError("");
                    setConfirmation("end");
                  }}
                >
                  End for everyone
                </MeetingDialogTrigger>
              </div>
            </div>
          )}
        </>
      ) : connection === "connecting" ? (
        <div className="video-lobby">
          <WorkStatus
            kind="upload"
            label="Connecting to the call"
            detail="Your microphone and camera are off."
          />
          <button
            ref={cancelJoinButton}
            type="button"
            className="button button-quiet"
            onClick={leave}
          >
            Cancel connection
          </button>
        </div>
      ) : (
        <div className="video-lobby">
          <div className="video-lobby-copy">
            <span className="video-lobby-icon">
              <Icon name="video-camera" size={22} />
            </span>
            <div>
              <strong>
                {meeting.deleting
                  ? "Video call unavailable"
                  : live
                    ? "Call in progress"
                    : canJoin
                      ? "Ready to start a call"
                      : meeting.status === "cancelled"
                        ? "Meeting cancelled"
                        : "Waiting for the meeting owner"}
              </strong>
              <p>
                {meeting.deleting
                  ? "This meeting is being deleted."
                  : canJoin
                    ? "Your microphone and camera start off."
                    : meeting.status === "cancelled"
                      ? "A new call can't start for a cancelled meeting."
                      : "You can join when the owner starts the call."}
              </p>
            </div>
          </div>
          {canJoin && (
            <button
              ref={joinButton}
              type="button"
              className="button button-primary"
              onClick={() => void join()}
            >
              {live ? "Join video call" : "Start video call"}
            </button>
          )}
        </div>
      )}
      <p className="video-feedback" role="status" aria-atomic="true">
        {notice}
      </p>
      <p className="auth-alert video-feedback" role="alert" aria-atomic="true">
        {error}
      </p>
      {confirmation && canManage && (
        <MeetingDialog
          title={endDialog ? "End call for everyone?" : "Start recording?"}
          pending={ownerPending !== null}
          initialFocus=".video-dialog-cancel"
          onClose={() => setConfirmation(null)}
          compact
        >
          <div className="video-confirmation">
            <p>
              {endDialog
                ? "Everyone will be disconnected from the video call."
                : "Anyone in the call can see when recording is active. Let them know before you start."}
            </p>
            {endDialog && meeting.status === "scheduled" && (
              <p>The meeting will be marked as completed.</p>
            )}
            {endDialog && recording && (
              <p>
                {setupPending
                  ? "Recording will stop. MP4 setup is incomplete."
                  : "The recording will stop and be prepared under Recordings."}
              </p>
            )}
            {!endDialog && (
              <p>
                Audio and video will appear under Recordings. Transcription
                starts when the file is ready.
              </p>
            )}
            <p className="auth-alert video-feedback" role="alert">
              {confirmationError}
            </p>
            <div className="video-controls">
              <button
                type="button"
                className="button button-secondary video-dialog-cancel"
                disabled={ownerPending !== null}
                onClick={() => setConfirmation(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`button ${endDialog ? "button-danger" : "button-primary"}`}
                aria-disabled={ownerPending !== null}
                onClick={() =>
                  void runOwnerAction(endDialog ? "end" : "record")
                }
              >
                <PendingLabel
                  pending={ownerPending !== null}
                  label={endDialog ? "End for everyone" : "Start recording"}
                  pendingLabel={
                    endDialog ? "Ending call…" : "Starting recording…"
                  }
                />
              </button>
            </div>
          </div>
        </MeetingDialog>
      )}
    </section>
  );
}
