// The find box under the bar and the matches it marks in the active sheet; the search itself is
// in find.ts.

import { strings } from "../strings";
import type { ActionId } from "./definition";
import { h } from "./dom";
import { clearMatches, highlightMatches } from "./find";
import { shown, type Tab } from "./tabs";

const FIND_DEBOUNCE_MS = 100;
/** Find stops marking here, so a common word in a large document stays quick. */
const FIND_LIMIT = 1000;

export interface FindHost {
  readonly active: Tab | null;
  update(): void;
  actionButton(id: ActionId, className: string): HTMLButtonElement;
}

export class FindBar {
  private readonly box = h("div", "find");
  private readonly input = h("input", "find-input");
  private readonly count = h("span", "find-count");
  /** Find in page: the sheet holding the marks, the marks, and the current one. */
  private found = { open: false, root: null as HTMLElement | null, marks: [] as HTMLElement[] };
  private index = -1;
  private more = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly host: FindHost) {}

  get isOpen(): boolean {
    return this.found.open;
  }

  get root(): HTMLElement | null {
    return this.found.root;
  }

  get matches(): number {
    return this.found.marks.length;
  }

  /** Whether the input is the element, so the browser's own menu stays on it. */
  isInput(el: EventTarget | null): boolean {
    return el === this.input;
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  /** Find follows the active tab, and closes with the last one. */
  followTab(active: Tab | null): void {
    if (!active) {
      this.found.open = false;
      this.box.hidden = true;
    }
    if (this.found.root !== (this.found.open && active ? shown(active) : null)) this.run(true);
  }

  /** The find box under the bar, shown by Find: Enter and Shift+Enter cycle the matches. */
  build(): HTMLElement {
    this.box.hidden = true;
    this.box.setAttribute("role", "search");
    this.input.type = "text";
    this.input.placeholder = strings.findPlaceholder;
    this.input.setAttribute("aria-label", strings.findPlaceholder);
    const search = () => {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.run(true);
      this.host.update();
    };
    this.input.addEventListener("input", () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(search, FIND_DEBOUNCE_MS);
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      // Typed and Enter at once: the search runs first, then Enter moves on, as it would have.
      if (this.timer !== undefined) search();
      this.step(e.shiftKey ? -1 : 1);
    });
    this.count.setAttribute("aria-live", "polite");
    this.box.append(
      this.input,
      this.count,
      this.host.actionButton("findPrevious", "find-button"),
      this.host.actionButton("findNext", "find-button"),
      this.host.actionButton("findClose", "find-button"),
    );
    return this.box;
  }

  open(): void {
    clearTimeout(this.timer);
    this.found.open = true;
    this.box.hidden = false;
    this.input.focus();
    this.input.select();
    this.run(true);
    this.host.update();
  }

  close(): void {
    clearTimeout(this.timer);
    this.found.open = false;
    this.box.hidden = true;
    this.run(false);
    this.host.update();
  }

  /** Marks the query's matches in the active sheet. `jump` goes to the first match from the
   * reader's place; otherwise (a reload) the current match keeps its number. */
  run(jump: boolean): void {
    const tab = this.host.active;
    const keep = this.index;
    if (this.found.root) clearMatches(this.found.root);
    this.found.marks = [];
    this.found.root = this.found.open && tab ? shown(tab) : null;
    this.index = -1;
    const { marks, more } = this.found.root
      ? highlightMatches(this.found.root, this.input.value, FIND_LIMIT)
      : { marks: [], more: false };
    this.found.marks = marks;
    this.more = more;
    let index = -1;
    if (marks.length > 0 && !jump) index = Math.min(Math.max(keep, 0), marks.length - 1);
    else if (marks.length > 0 && tab) {
      const top = tab.canvas.getBoundingClientRect().top;
      index = Math.max(
        marks.findIndex((m) => m.getBoundingClientRect().top >= top),
        0,
      );
    }
    this.select(index, jump);
  }

  step(direction: 1 | -1): void {
    const count = this.found.marks.length;
    if (count > 0) this.select((this.index + direction + count) % count, true);
  }

  private select(index: number, scroll: boolean): void {
    this.found.marks[this.index]?.classList.remove("current");
    this.index = index;
    const mark = this.found.marks[index];
    if (mark) {
      mark.classList.add("current");
      if (scroll) {
        for (let d = mark.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
          d.open = true;
        }
        mark.scrollIntoView?.({ block: "center" });
      }
    }
    const count = this.found.marks.length;
    if (count > 0) {
      const counted = this.more ? strings.findCountMore : strings.findCount;
      this.count.textContent = counted(index + 1, count);
    } else if (this.found.open && this.input.value) this.count.textContent = strings.findNone;
    else this.count.replaceChildren();
  }
}
