"use client";

import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { fetchProfile, updateProfile, type Profile } from "../lib/api";

export function ProfileContent() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchProfile(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setProfile(value);
        setEmail(value.notificationEmail ?? "");
        setEnabled(value.notificationsEnabled);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(
            err instanceof Error
              ? err.message
              : "We couldn't load your profile.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setNotice("");
    setError("");
    const address = email.trim();
    if (
      (enabled && !address) ||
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
        notificationsEnabled: enabled,
      });
      setProfile(updated);
      setEmail(updated.notificationEmail ?? "");
      setEnabled(updated.notificationsEnabled);
      setNotice("Preferences saved.");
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
      {loading ? (
        <p role="status">Loading your profile…</p>
      ) : !profile ? (
        <section>
          <p className="auth-alert" role="alert">
            {error}
          </p>
          <button
            className="button button-quiet"
            onClick={() => {
              setError("");
              setLoading(true);
              setRetry((value) => value + 1);
            }}
          >
            Try again
          </button>
        </section>
      ) : (
        <div className="profile-layout">
          <section
            className="profile-identity"
            aria-labelledby="profile-details-title"
          >
            <h2 id="profile-details-title">Account details</h2>
            <dl>
              <div>
                <dt>Name</dt>
                <dd>{profile.displayName}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{profile.email}</dd>
              </div>
              <div>
                <dt>User type</dt>
                <dd>
                  {profile.userType === "meeting_owner"
                    ? "Meeting owner"
                    : "Team member"}
                </dd>
              </div>
            </dl>
            <p className="auth-hint">
              You can create meetings and manage the ones you own. Your account
              details come from your sign-in account.
            </p>
          </section>
          <section
            className="profile-preferences"
            aria-labelledby="preferences-title"
          >
            <h2 id="preferences-title">Notification preferences</h2>
            <p className="auth-card-copy">
              Choose where you would like to receive action-item reminders.
            </p>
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
                    aria-describedby="notification-hint"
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
              <p id="notification-hint" className="auth-hint">
                These preferences are saved now. Reminder delivery and email
                confirmation will be added separately.
              </p>
              {error && (
                <p className="auth-alert" role="alert">
                  {error}
                </p>
              )}
              <p className="profile-notice" role="status">
                {notice}
              </p>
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
      )}
    </main>
  );
}
