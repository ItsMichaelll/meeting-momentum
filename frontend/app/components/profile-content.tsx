"use client";

import { useCallback, useRef, useState, type SubmitEvent } from "react";
import { fetchProfile, updateProfile, type Profile } from "../lib/api";
import { AuthGate } from "./auth-gate";
import { SuccessNotice } from "./success-notice";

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

function ProfileForm({ initialProfile }: { initialProfile: Profile }) {
  const [saved, setSaved] = useState(initialProfile);
  const [email, setEmail] = useState(initialProfile.notificationEmail ?? "");
  const [enabled, setEnabled] = useState(initialProfile.notificationsEnabled);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await submit(email, enabled, "Preferences saved");
  }

  async function submit(
    emailValue: string,
    enabledValue: boolean,
    success: string,
  ) {
    if (busy.current) return;
    setNotice("");
    setError("");
    const address = emailValue.trim();
    if (
      (enabledValue && !address) ||
      (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
    ) {
      setError(
        "Enter a valid notification email address, or turn reminders off and leave it empty.",
      );
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      const updated = await updateProfile({
        notificationEmail: address || null,
        notificationsEnabled: enabledValue,
      });
      setSaved(updated);
      setEmail(updated.notificationEmail ?? "");
      setEnabled(updated.notificationsEnabled);
      setNotice(success);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't save your preferences. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <main id="main-content" className="page-width profile-page">
      <h1>Your profile</h1>
      <div className="profile-layout">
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
        <section
          className="profile-preferences"
          aria-labelledby="preferences-title"
        >
          <h2 id="preferences-title">Notification preferences</h2>
          <p className="auth-card-copy">
            When reminders are on, we email you{" "}
            {leadTime(saved.reminderLeadMinutes ?? 1440)} before each action
            item assigned to you is due. Items due sooner than that are reminded
            about a minute after they&apos;re assigned or changed. Times in
            reminder emails are in UTC. Completing an item, or turning reminders
            off, cancels its reminder.
          </p>
          <NotificationStatusNote
            profile={saved}
            pending={pending}
            onResend={() =>
              void submit(
                saved.notificationEmail ?? "",
                true,
                "Confirmation email sent",
              )
            }
          />
          <form
            className="auth-form"
            onSubmit={save}
            aria-busy={pending}
            noValidate
          >
            <fieldset disabled={pending}>
              <div className="auth-field">
                <label htmlFor="notification-email">Notification email</label>
                <input
                  id="notification-email"
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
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
            {error && (
              <p className="auth-alert" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <SuccessNotice title={notice} onDismiss={() => setNotice("")} />
            )}
            <button
              className="button button-primary"
              disabled={pending}
              type="submit"
            >
              {pending ? "Saving…" : "Save preferences"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

function NotificationStatusNote({
  profile,
  pending,
  onResend,
}: {
  profile: Profile;
  pending: boolean;
  onResend: () => void;
}) {
  const address = profile.notificationEmail;
  const status = profile.notificationStatus;
  if (!status || status === "off" || !address) return null;
  const resend = (
    <button
      type="button"
      className="button button-secondary"
      disabled={pending}
      onClick={onResend}
    >
      Resend confirmation email
    </button>
  );
  return (
    <div className={`notification-status notification-${status}`} role="status">
      {status === "confirmed" && (
        <p>
          <strong>Confirmed.</strong> Reminders go to {address}.
        </p>
      )}
      {status === "pending" && (
        <>
          <p>
            <strong>Confirmation needed.</strong> AWS Notifications sent an
            email to {address}. Open it and choose <em>Confirm subscription</em>
            . Reminders can&apos;t be delivered until you do. If it isn&apos;t
            there, check your spam folder.
          </p>
          {resend}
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
      {status === "unknown" && (
        <p>
          We couldn&apos;t check whether {address} is confirmed right now. Try
          again later.
        </p>
      )}
    </div>
  );
}
