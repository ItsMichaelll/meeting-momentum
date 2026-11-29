"use client";

import type {
  AudioVideoFacade,
  AudioVideoObserver,
  MeetingSessionStatus,
  VideoTileState,
} from "amazon-chime-sdk-js";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  endVideoCall,
  fetchMeeting,
  finalizeVideoRecording,
  joinVideoCall,
  startVideoRecording,
  stopVideoRecording,
  type MeetingDetails,
} from "../lib/api";

// Chime reports call changes to the backend, so the page checks for them.
const CALL_REFRESH_MS = 10_000;

type Tile = { id: number; local: boolean; userId: string | null };

const message = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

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
  onChange: (meeting: MeetingDetails) => void;
}) {
  const [audioVideo, setAudioVideo] = useState<AudioVideoFacade | null>(null);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [muted, setMuted] = useState(false);
  const [hasMic, setHasMic] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [pending, setPending] = useState(false);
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
  const setupPending = call?.recordingSetupPending === true;
  const processing = call?.recordingStatus === "processing" && !setupPending;
  const canManage = meeting.canManage && !meeting.deleting;
  const canStartRecording =
    canManage &&
    (call?.recordingStatus === "none" || (recording && setupPending));
  const pendingFinalizations = meeting.pendingRecordingFinalizations ?? [];

  const release = useCallback(async () => {
    joinAttempt.current?.abort();
    joinAttempt.current = null;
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
    setMuted(false);
    setHasMic(true);
    setCameraOn(false);
    setPending(false);
  }, []);

  // Leaving the page must turn the camera and microphone off.
  useEffect(
    () => () => {
      void release();
    },
    [release],
  );

  const shouldRefresh = !meeting.deleting;
  useEffect(() => {
    if (!shouldRefresh) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      fetchMeeting(meeting.id, controller.signal)
        .then((data) => onChange(data.meeting))
        // A missed refresh is retried on the next interval.
        .catch(() => undefined);
    }, CALL_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [shouldRefresh, meeting.id, onChange]);

  async function join() {
    if (joinAttempt.current) return;
    const attempt = new AbortController();
    joinAttempt.current = attempt;
    const { signal } = attempt;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const data = await joinVideoCall(meeting.id);
      if (signal.aborted) return;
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
      const observer: AudioVideoObserver = {
        videoTileDidUpdate(state: VideoTileState) {
          if (signal.aborted || state.tileId === null || state.isContent)
            return;
          if (!state.localTile && !state.boundAttendeeId) return;
          const tile: Tile = {
            id: state.tileId,
            local: state.localTile,
            userId: state.boundExternalUserId,
          };
          setTiles((current) => [
            ...current.filter((item) => item.id !== tile.id),
            tile,
          ]);
        },
        videoTileWasRemoved(tileId: number) {
          if (signal.aborted) return;
          setTiles((current) => current.filter((item) => item.id !== tileId));
        },
        audioVideoDidStop(status: MeetingSessionStatus) {
          if (session.current?.audioVideo !== av) return;
          const ended =
            status.statusCode() === sdk.MeetingSessionStatusCode.MeetingEnded;
          void release();
          resetCall();
          setNotice(ended ? "The video call has ended." : "");
          if (!ended) setError("You were disconnected from the video call.");
        },
      };
      av.addObserver(observer);
      session.current = { audioVideo: av, observer };
      try {
        const device = await requestDevice("audio");
        if (signal.aborted) return;
        await av.startAudioInput(device);
      } catch {
        // People without a microphone can still watch and listen.
        if (!signal.aborted) {
          setHasMic(false);
          setNotice("Joined without a microphone.");
        }
      }
      if (signal.aborted) {
        // An input that finished starting after release still needs to stop.
        await av.stopAudioInput();
        return;
      }
      if (audio.current) await av.bindAudioElement(audio.current);
      if (signal.aborted) return;
      av.start();
      setAudioVideo(av);
      const latest = await fetchMeeting(meeting.id);
      if (!signal.aborted) onChange(latest.meeting);
    } catch (err) {
      if (signal.aborted) return;
      void release();
      resetCall();
      setError(message(err, "We couldn't join the video call."));
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  function leave() {
    void release();
    resetCall();
  }

  function toggleMute() {
    if (!audioVideo) return;
    if (muted) audioVideo.realtimeUnmuteLocalAudio();
    else audioVideo.realtimeMuteLocalAudio();
    setMuted(!muted);
  }

  async function toggleCamera() {
    const signal = joinAttempt.current?.signal;
    if (!audioVideo || session.current?.audioVideo !== audioVideo || !signal)
      return;
    setPending(true);
    setError("");
    try {
      if (cameraOn) {
        audioVideo.stopLocalVideoTile();
        await audioVideo.stopVideoInput();
        if (!signal.aborted) setCameraOn(false);
      } else {
        const device = await requestDevice("video");
        if (signal.aborted) return;
        await audioVideo.startVideoInput(device);
        if (signal.aborted) {
          await audioVideo.stopVideoInput();
          return;
        }
        audioVideo.startLocalVideoTile();
        setCameraOn(true);
      }
    } catch (err) {
      if (!signal.aborted)
        setError(message(err, "We couldn't use your camera."));
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  async function runOwnerAction(
    action: () => Promise<{ meeting: MeetingDetails }>,
  ) {
    setPending(true);
    setError("");
    try {
      const data = await action();
      onChange(data.meeting);
      return true;
    } catch (err) {
      setError(message(err, "We couldn't update the video call."));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function endForEveryone() {
    if (await runOwnerAction(() => endVideoCall(meeting.id))) {
      await release();
      resetCall();
      setNotice("The video call has ended.");
    }
  }

  const nameFor = (tile: Tile) =>
    meeting.participants.find((person) => person.id === tile.userId)
      ?.displayName ?? "Participant";

  return (
    <section
      className="meeting-section video-call"
      aria-labelledby="video-call-heading"
    >
      <div className="meeting-section-heading">
        <h2 id="video-call-heading">Video call</h2>
        {live && <span className="video-live">Live</span>}
      </div>
      <audio ref={audio} />
      {recording && (
        <p className="video-recording" role="status">
          {setupPending
            ? "This call is being recorded. Recording setup is still pending."
            : "This call is being recorded and will be transcribed."}
        </p>
      )}
      {audioVideo ? (
        <>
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
            <p className="meeting-empty-copy">No cameras are on yet.</p>
          )}
          <div className="video-controls">
            <button
              type="button"
              className="button button-secondary"
              disabled={!hasMic}
              aria-pressed={muted}
              onClick={toggleMute}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={pending}
              aria-pressed={cameraOn}
              onClick={() => void toggleCamera()}
            >
              {cameraOn ? "Turn camera off" : "Turn camera on"}
            </button>
            {canStartRecording && (
              <button
                type="button"
                className="button button-secondary"
                disabled={pending}
                onClick={() =>
                  void runOwnerAction(() => startVideoRecording(meeting.id))
                }
              >
                {setupPending ? "Retry recording setup" : "Start recording"}
              </button>
            )}
            {canManage && recording && (
              <button
                type="button"
                className="button button-secondary"
                disabled={pending}
                onClick={() =>
                  void runOwnerAction(() => stopVideoRecording(meeting.id))
                }
              >
                Stop recording
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={leave}
            >
              Leave
            </button>
            {canManage && (
              <button
                type="button"
                className="button button-primary"
                disabled={pending}
                onClick={() => void endForEveryone()}
              >
                End for everyone
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="video-controls">
          {meeting.deleting ? (
            <p className="meeting-empty-copy">
              Video calls are unavailable while this meeting is being deleted.
            </p>
          ) : live || meeting.canManage ? (
            <button
              type="button"
              className="button button-primary"
              disabled={pending}
              onClick={() => void join()}
            >
              {pending
                ? "Connecting…"
                : live
                  ? "Join video call"
                  : "Start video call"}
            </button>
          ) : (
            <p className="meeting-empty-copy">
              The meeting owner hasn&apos;t started a video call.
            </p>
          )}
        </div>
      )}
      {setupPending && !recording && (
        <p className="meeting-record-meta" role="status">
          The recording still needs to be finalized.
        </p>
      )}
      {canManage && pendingFinalizations.length > 0 && (
        <div className="video-controls">
          {pendingFinalizations.map(({ id, createdAt }) => (
            <button
              key={id}
              type="button"
              className="button button-secondary"
              disabled={pending}
              onClick={() =>
                void runOwnerAction(() =>
                  finalizeVideoRecording(meeting.id, id),
                )
              }
            >
              Finalize recording
              {pendingFinalizations.length > 1 || id !== call?.id
                ? ` (${new Date(createdAt).toLocaleString()})`
                : ""}
            </button>
          ))}
        </div>
      )}
      {processing && (
        <p className="meeting-record-meta status-with-spinner" role="status">
          <span className="inline-spinner" aria-hidden="true" />
          <span>
            Preparing the recording. It will appear under Recordings when ready.
          </span>
        </p>
      )}
      {call?.recordingStatus === "failed" && (
        <p className="meeting-record-meta" role="status">
          The last call recording couldn&apos;t be saved.
        </p>
      )}
      {notice && (
        <p className="meeting-record-meta" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
