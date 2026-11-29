export const appearanceKey = "meeting-momentum.appearance";
export type Appearance = "system" | "light" | "dark";

export function appearanceChoice(value: string | null | undefined): Appearance {
  return value === "light" || value === "dark" ? value : "system";
}

// The static HTML has no access to browser storage. Apply a saved override
// while the document head is being parsed, before any page content is painted.
export const appearanceBootstrap = `try {
  const choice = localStorage.getItem("${appearanceKey}");
  if (choice === "light" || choice === "dark") document.documentElement.dataset.theme = choice;
} catch {}`;
