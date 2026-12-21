// What the window reopens after it reloads itself (remote images on, a new language).

/** What to reopen after the remote-images reload, kept only for that reload. */
export const REOPEN = "nacho-viewer.reopen";

export interface Reopen {
  paths: string[];
  guide: string;
  settings: boolean;
  remoteDocs: string[];
  /** The start tab: "" none, "open" behind a file, "active" showing. */
  startTab: "" | "open" | "active";
}

export function takeReopen(): Reopen {
  const none = { paths: [], guide: "", settings: false, remoteDocs: [], startTab: "" as const };
  try {
    const saved = sessionStorage.getItem(REOPEN);
    sessionStorage.removeItem(REOPEN);
    if (saved) return { ...none, ...JSON.parse(saved) };
  } catch {}
  return none;
}

export function keepReopen(reopen: Reopen): void {
  try {
    sessionStorage.setItem(REOPEN, JSON.stringify(reopen));
  } catch {}
}
