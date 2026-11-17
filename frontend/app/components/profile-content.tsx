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

function ProfileForm({ initialProfile }: { initialProfile: Profile }) {
  const [email, setEmail] = useState(initialProfile.notificationEmail ?? "");
  const [enabled, setEnabled] = useState(initialProfile.notificationsEnabled);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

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
      setEmail(updated.notificationEmail ?? "");
      setEnabled(updated.notificationsEnabled);
      setNotice("Preferences saved");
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
