// A tab: its strip entry, its canvas and sheet, and what it has loaded.

import { strings } from "../strings";
import { h, iconButton, userText } from "./dom";
import { type Entry, History } from "./links";
import type { Section } from "./outline";

export interface Tab {
  /** The core's token for the tab: it holds the read grant on the folder of the tab's file. */
  id: Promise<number>;
  history: History;
  /** The tab's entry in the tab strip, and the file name on it. */
  handle: HTMLElement;
  label: HTMLElement;
  /** The grey canvas that scrolls; each tab keeps its own, so switching keeps the scroll. */
  canvas: HTMLElement;
  sheet: HTMLElement;
  /** View source: the file's Markdown in place of the sheet, while shown. */
  source: HTMLPreElement;
  /** The Markdown last read, for View source. */
  text: string;
  /** The outline of what the sheet shows. */
  sections: Section[];
  /** Counts loads and reloads, so only the latest request fills the sheet. */
  loads: number;
  /** The load in flight, or the last one. */
  loading: Promise<void>;
  /** The path the tab watches, and how to stop; follows the file the tab shows. */
  watched?: { path: string; stop: () => void };
}

export const pathOf = (tab: Tab) => tab.history.current.path;
/** What the tab shows: the rendered sheet, or its source. */
export const shown = (tab: Tab) => (tab.source.hidden ? tab.sheet : tab.source);

/** The tab `id` and its elements, not yet in the window: `menu` is its ▾, `close` its X. */
export function buildTab(
  id: Promise<number>,
  entry: Entry,
  close: HTMLButtonElement,
): { tab: Tab; menu: HTMLButtonElement } {
  const handle = h("div", "tab");
  handle.setAttribute("role", "tab");
  // Named in update(), since following a link changes the tab's file.
  const label = userText("button", "tab-label", "");
  const menu = iconButton("tab-menu", strings.icons.fileMenu);
  menu.title = strings.fileMenu.button;
  menu.setAttribute("aria-label", strings.fileMenu.button);
  menu.setAttribute("aria-haspopup", "menu");
  menu.setAttribute("aria-expanded", "false");
  handle.append(label, menu, close);

  const canvas = h("div", "canvas");
  const sheet = h("article", "sheet");
  const source = userText("pre", "sheet source", "");
  source.hidden = true;
  canvas.append(sheet, source);
  const tab: Tab = {
    id,
    history: new History(entry),
    handle,
    label,
    canvas,
    sheet,
    source,
    text: "",
    sections: [],
    loads: 0,
    loading: Promise.resolve(),
  };
  return { tab, menu };
}
