"use client";

import { PendingLabel } from "./pending-label";
import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { fetchProfile, updateProfile, type Profile } from "../lib/api";
import { AuthGate } from "./auth-gate";
import { SuccessNotice } from "./success-notice";
import { AppearanceControl } from "./appearance-control";
import { useFormProblem } from "./form-problem";

const notificationEmailId = "notification-email";
const invalidEmailMessage =
  "Enter a valid notification email address, or turn reminders off and leave it empty.";

export function ProfileContent() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const prepare = useCallback(async (signal: AbortSignal) => {
    const loaded = await fetchProfile(signal);
    if (!signal.aborted) setProfile(loaded);
  }, []);

  return (
    <AuthGate prepare={prepare}>
      {profile && <ProfileForm initialProfile={profile} />}
    </AuthGate>
  );
}

function leadTime(minutes: number) {
  const plural = (count: number, unit: string) =>
    `${count} ${unit}${count === 1 ? "" : "s"}`;
  if (minutes % 1440 === 0) return plural(minutes / 1440, "day");
  if (minutes % 60 === 0) return plural(minutes / 60, "hour");
  return plural(minutes, "minute");
}

type PreferenceAction = "save" | "resend";
type PreferenceFeedback = {
  action: PreferenceAction;
  message: string;
  error?: boolean;
};

function ProfileForm({ initialProfile }: { initialProfile: Profile }) {
  const [saved, setSaved] = useState(initialProfile);
  const [email, setEmail] = useState(initialProfile.notificationEmail ?? "");
  const [enabled, setEnabled] = useState(initialProfile.notificationsEnabled);
  const [feedback, setFeedback] = useState<PreferenceFeedback | null>(null);
  const [pending, setPending] = useState<PreferenceAction | "check" | null>(
    null,
  );
  const [statusError, setStatusError] = useState("");
  const problem = useFormProblem();
  const emailError = problem.message(notificationEmailId);
  const busy = useRef(false);
  const resendButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const statusNote = useRef<HTMLDivElement>(null);
  const preferencesTitle = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const feedbackButton =
    feedback?.action === "resend" ? resendButton : saveButton;

  useEffect(() => {
    const notice = noticeRef.current;
    const trigger = feedbackButton.current;
    if (!feedback || !notice || !trigger) return;

    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const action = trigger.getBoundingClientRect();
    if (
      action.bottom > top &&
      action.top < bottom &&
      notice.getBoundingClientRect().bottom > bottom
    ) {
      notice.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
  }, [feedback, feedbackButton]);

  async function checkConfirmation() {
    if (busy.current) return;
    busy.current = true;
    setPending("check");
    setStatusError("");
    setFeedback(null);
    try {
      const updated = await fetchProfile();
      if (
        !updated.notificationStatus ||
        updated.notificationStatus === "unknown"
      ) {
        setStatusError(
          "We couldn't check confirmation. Try again in a moment.",
        );
        return;
      }
      if (
        updated.notificationStatus !== "pending" &&
        document.activeElement === checkButton.current
      ) {
        (updated.notificationStatus !== "off" && updated.notificationEmail
          ? statusNote.current
          : preferencesTitle.current
        )?.focus();
      }
      setSaved(updated);
    } catch {
      setStatusError("We couldn't check confirmation. Try again in a moment.");
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  async function submit(action: PreferenceAction) {
    if (busy.current) return;
    setFeedback(null);
    setStatusError("");
    const resending = action === "resend";
    if (!resending) problem.clear();
    const address = resending ? (saved.notificationEmail ?? "") : email.trim();
    const enabledValue = resending ? saved.notificationsEnabled : enabled;
    if (
      (enabledValue && !address) ||
      (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
    ) {
      if (resending)
        setFeedback({ action, error: true, message: invalidEmailMessage });
      else problem.report(notificationEmailId, invalidEmailMessage);
      return;
    }
    busy.current = true;
    setPending(action);
    try {
      const updated = await updateProfile({
        notificationEmail: address || null,
        notificationsEnabled: enabledValue,
      });
      setSaved(
        resending && !updated.notificationStatus
          ? { ...updated, notificationStatus: "unknown" }
          : updated,
      );
      setEmail((draft) =>
        resending && draft !== (saved.notificationEmail ?? "")
          ? draft
          : (updated.notificationEmail ?? ""),
      );
      setEnabled((draft) =>
        resending && draft !== saved.notificationsEnabled
          ? draft
          : updated.notificationsEnabled,
      );
      if (!resending) {
        setFeedback({ action, message: "Preferences saved" });
      } else if (updated.notificationStatus === "pending") {
        setFeedback({ action, message: "Confirmation requested" });
      } else if (updated.notificationStatus === "unsubscribed") {
        setFeedback({
          action,
          error: true,
          message:
            "No confirmation request is active. Try requesting another email.",
        });
      } else if (!updated.notificationStatus) {
        setFeedback({
          action,
          error: true,
          message:
            "Confirmation status is unavailable. Use Check confirmation to try again.",
        });
      } else if (updated.notificationStatus === "off") {
        setFeedback({ action, message: "Reminders are off" });
      }
      // The status note reports confirmed and unknown results directly.
    } catch (err) {
      setFeedback({
        action,
        error: true,
        message:
          err instanceof Error
            ? err.message
            : resending
              ? "We couldn't request a confirmation email. Try again."
              : "We couldn't save your preferences. Please try again.",
      });
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  const result =
    feedback &&
    (feedback.error ? (
      <p className="auth-alert profile-feedback" role="alert">
        {feedback.message}
      </p>
    ) : (
      <SuccessNotice
        title={feedback.message}
        className="profile-feedback"
        ref={noticeRef}
        onDismiss={() => {
          (feedbackButton.current ?? saveButton.current)?.focus();
          setFeedback(null);
        }}
      />
    ));

  return (
    <main id="main-content" className="page-width profile-page">
      <h1>Your profile</h1>
      <div className="profile-layout">
        <div>
          <section
            className="profile-identity"
            aria-labelledby="profile-details-title"
          >
            <h2 id="profile-details-title">Account details</h2>
            <dl>
              <div>
                <dt>Name</dt>
                <dd>{initialProfile.displayName}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{initialProfile.email}</dd>
              </div>
            </dl>
          </section>
          <AppearanceControl />
        </div>
        <section
          className="profile-preferences"
          aria-labelledby="preferences-title"
        >
          <h2 id="preferences-title" tabIndex={-1} ref={preferencesTitle}>
            Notification preferences
          </h2>
          <p className="auth-card-copy">
            When reminders are on, reminder emails are scheduled to go out{" "}
            {leadTime(saved.reminderLeadMinutes ?? 1440)} before each action
            item assigned to you is due. If it&apos;s due sooner, we schedule
            the email for about a minute after the item is assigned or changed.
            Times in reminder emails are in UTC. Completing an item or turning
            reminders off cancels its scheduled email.
          </p>
          <NotificationStatusNote
            profile={saved}
            pending={pending}
            resendRef={resendButton}
            onResend={() => void submit("resend")}
            checkRef={checkButton}
            noteRef={statusNote}
            onCheck={() => void checkConfirmation()}
            checkError={statusError}
          />
          {feedback?.action === "resend" && result}
          <form
            className="auth-form"
            onChange={() => {
              if (feedback?.action === "save") setFeedback(null);
              problem.clear(notificationEmailId);
            }}
            onSubmit={(event) => {
              event.preventDefault();
              void submit("save");
            }}
            aria-busy={pending === "save"}
            noValidate
          >
            <fieldset disabled={pending === "save"}>
              <div className="auth-field">
                <label htmlFor={notificationEmailId}>Notification email</label>
                <input
                  id={notificationEmailId}
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  value={email}
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={
                    emailError ? `${notificationEmailId}-error` : undefined
                  }
                  onChange={(event) => setEmail(event.target.value)}
                />
                {emailError && (
                  <p
                    id={`${notificationEmailId}-error`}
                    className="auth-field-error"
                    role="alert"
                  >
                    {emailError}
                  </p>
                )}
              </div>
              <label className="profile-checkbox">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(event) => setEnabled(event.target.checked)}
                />
                <span>Receive deadline reminders</span>
              </label>
            </fieldset>
            {feedback?.action === "save" && feedback.error && result}
            <div className="profile-save-actions">
              <button
                className="button button-primary"
                disabled={pending !== null}
                ref={saveButton}
                type="submit"
              >
                <PendingLabel
                  pending={pending === "save"}
                  label="Save preferences"
                />
              </button>
              {feedback?.action === "save" && !feedback.error && result}
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}

function NotificationStatusNote({
  profile,
  pending,
  resendRef,
  onResend,
  checkRef,
  noteRef,
  onCheck,
  checkError,
}: {
  profile: Profile;
  pending: PreferenceAction | "check" | null;
  resendRef: Ref<HTMLButtonElement>;
  onResend: () => void;
  checkRef: Ref<HTMLButtonElement>;
  noteRef: Ref<HTMLDivElement>;
  onCheck: () => void;
  checkError: string;
}) {
  const address = profile.notificationEmail;
  const status = profile.notificationStatus;
  if (!status || status === "off" || !address) return null;
  const resend = (
    <button
      type="button"
      className="button button-secondary"
      disabled={pending !== null}
      onClick={onResend}
      ref={resendRef}
    >
      {pending === "resend"
        ? "Requesting confirmation…"
        : "Resend confirmation email"}
    </button>
  );
  return (
    <div
      className={`notification-status notification-${status}`}
      role="status"
      ref={noteRef}
      tabIndex={-1}
    >
      {status === "confirmed" && (
        <p>
          <strong>Confirmed.</strong> Reminders go to {address}.
        </p>
      )}
      {status === "pending" && (
        <>
          <p>
            <strong>Confirmation needed.</strong> Check {address} for an email
            from AWS Notifications, including your spam folder. Choose{" "}
            <em>Confirm subscription</em> in the email, then{" "}
            <em>Confirm Subscription</em> on the AWS page. Return to Profile and
            choose <strong>Check confirmation</strong>.
          </p>
        </>
      )}
      {status === "unsubscribed" && (
        <>
          <p>
            <strong>Not subscribed.</strong> {address} was unsubscribed, or its
            confirmation link expired, so reminders can&apos;t reach it.
          </p>
          {resend}
        </>
      )}
      {status === "unknown" && !checkError && (
        <p>
          We couldn&apos;t check whether {address} is confirmed. Use{" "}
          <strong>Check confirmation</strong> to try again.
        </p>
      )}
      {(status === "pending" || status === "unknown") && (
        <div className="notification-status-actions">
          <button
            type="button"
            className="button button-secondary"
            aria-disabled={pending !== null}
            disabled={pending === "save" || pending === "resend"}
            onClick={onCheck}
            ref={checkRef}
          >
            <PendingLabel
              label="Check confirmation"
              pending={pending === "check"}
              pendingLabel="Checking…"
            />
          </button>
          {status === "pending" && resend}
        </div>
      )}
      {checkError && <p>{checkError}</p>}
    </div>
  );
}
