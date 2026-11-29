// The start page: the drop area, and the recent files under it.

import { strings } from "../strings";
import { basename, h, iconButton, userText } from "./dom";

export const MAX_RECENT_FILES = 10;

/** The recent files after opening `path`: it first, once, at most `MAX_RECENT_FILES`. */
export function withRecent(recent: string[], path: string): string[] {
  return [path, ...recent.filter((p) => p !== path)].slice(0, MAX_RECENT_FILES);
}

export interface StartPageHost {
  /** The files the start page lists. */
  recentFiles(): string[];
  open(): void;
  openPath(path: string): void;
  /** Keeps a shorter list. */
  saveRecent(recentFiles: string[]): void;
}

/** "Open or drop a Markdown file", and the recent files under it. */
export function drawEmpty(empty: HTMLElement, host: StartPageHost): void {
  const drop = h("button", "drop", strings.emptyState);
  drop.addEventListener("click", () => host.open());
  empty.replaceChildren(drop);
  const recent = host.recentFiles();
  if (recent.length === 0) return;
  const section = h("section", "recent");
  const list = h("ul");
  recent.forEach((path, index) => {
    const item = userText("button", "recent-file", basename(path));
    item.title = path;
    item.addEventListener("click", () => host.openPath(path));
    const remove = iconButton("recent-remove", strings.icons.closeTab);
    remove.title = strings.recentRemove(basename(path));
    remove.setAttribute("aria-label", remove.title);
    remove.addEventListener("click", () =>
      dropRecent(
        empty,
        host,
        recent.filter((p) => p !== path),
        index,
      ),
    );
    const li = h("li");
    li.append(item, remove);
    list.append(li);
  });
  const clear = h("button", "recent-clear", strings.recentClear);
  clear.addEventListener("click", () => dropRecent(empty, host, [], 0));
  section.append(h("h2", "", strings.recentFiles), list, clear);
  empty.append(section);
}

/** Redraws the page and puts focus on the X now in `index`'s place, or on the drop area. */
function dropRecent(
  empty: HTMLElement,
  host: StartPageHost,
  recentFiles: string[],
  index: number,
): void {
  host.saveRecent(recentFiles);
  drawEmpty(empty, host);
  const removes = empty.querySelectorAll<HTMLElement>(".recent-remove");
  (
    removes[Math.min(index, removes.length - 1)] ?? empty.querySelector<HTMLElement>(".drop")
  )?.focus();
}
