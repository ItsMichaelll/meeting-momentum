"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  appearanceChoice,
  appearanceKey,
  type Appearance,
} from "../lib/appearance";
import { Icon } from "./icons";

const labels = { system: "System", light: "Light", dark: "Dark" } as const;
const choices = ["system", "light", "dark"] as const;

function apply(choice: Appearance) {
  const root = document.documentElement;
  if (choice === "system") delete root.dataset.theme;
  else root.dataset.theme = choice;
}

function choose(choice: Appearance) {
  apply(choice);
  try {
    if (choice === "system") localStorage.removeItem(appearanceKey);
    else localStorage.setItem(appearanceKey, choice);
  } catch {
    // The choice still works for this page when storage is unavailable.
  }
  window.dispatchEvent(new Event("appearance-change"));
}

function subscribe(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== appearanceKey && event.key !== null) return;
    apply(appearanceChoice(event.newValue));
    notify();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener("appearance-change", notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("appearance-change", notify);
  };
}

const preference = () =>
  appearanceChoice(document.documentElement.dataset.theme);
const serverPreference = () => "system" as const;
const systemTheme = () => window.matchMedia("(prefers-color-scheme: dark)");

function subscribeToMode(notify: () => void) {
  const unsubscribe = subscribe(notify);
  const media = systemTheme();
  media.addEventListener("change", notify);
  return () => {
    unsubscribe();
    media.removeEventListener("change", notify);
  };
}

function effectiveDarkMode() {
  const choice = preference();
  return choice === "dark" || (choice === "system" && systemTheme().matches);
}

const serverMode = () => undefined;

export function AppearanceToggle() {
  const dark = useSyncExternalStore(
    subscribeToMode,
    effectiveDarkMode,
    serverMode,
  );
  useEffect(() => {
    const root = document.documentElement;
    const events = [
      "transitionrun",
      "transitionend",
      "transitioncancel",
    ] as const;
    function syncControlTransitions(event: TransitionEvent) {
      if (event.target === root && event.propertyName === "--appearance-dark") {
        root.toggleAttribute(
          "data-appearance-fading",
          event.type === "transitionrun",
        );
      }
    }
    for (const event of events)
      root.addEventListener(event, syncControlTransitions);
    return () => {
      for (const event of events)
        root.removeEventListener(event, syncControlTransitions);
      root.removeAttribute("data-appearance-fading");
    };
  }, []);
  return (
    <div className="appearance-menu">
      <button
        type="button"
        className="appearance-toggle"
        aria-label="Dark mode"
        aria-pressed={dark}
        title={
          dark === undefined
            ? undefined
            : dark
              ? "Switch to light mode"
              : "Switch to dark mode"
        }
        onClick={() => choose(effectiveDarkMode() ? "light" : "dark")}
      >
        <span className="appearance-icon appearance-icon--sun">
          <Icon name="sun" />
        </span>
        <span className="appearance-icon appearance-icon--moon">
          <Icon name="moon" />
        </span>
      </button>
    </div>
  );
}

export function AppearanceControl() {
  const selected = useSyncExternalStore(
    subscribe,
    preference,
    serverPreference,
  );
  return (
    <section className="profile-appearance" aria-labelledby="appearance-title">
      <h2 id="appearance-title">Appearance</h2>
      <p id="appearance-hint">
        System follows your device. This choice applies to this browser.
      </p>
      <fieldset
        className="appearance-options"
        aria-labelledby="appearance-title"
        aria-describedby="appearance-hint"
      >
        {choices.map((choice) => (
          <label key={choice}>
            <input
              type="radio"
              name="profile-appearance"
              value={choice}
              checked={selected === choice}
              onChange={() => choose(choice)}
            />
            {labels[choice]}
          </label>
        ))}
      </fieldset>
    </section>
  );
}
