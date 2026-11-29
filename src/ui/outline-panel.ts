// The outline panel beside the sheet; which sections it lists is worked out in outline.ts.

import { strings } from "../strings";
import { h, userText } from "./dom";
import { currentSection, type Section } from "./outline";
import type { Tab } from "./tabs";

export class OutlinePanel {
  readonly panel = h("nav", "outline");
  open = false;
  /** The sections the panel lists, so it is redrawn only when they change. */
  private drawn: Section[] | null = null;
  /** After a click in the outline, the clicked entry stays current until the reader scrolls. */
  held = false;

  constructor(private readonly view: HTMLElement) {
    this.panel.setAttribute("aria-label", strings.actions.outline);
  }

  toggle(): void {
    this.open = !this.open;
  }

  /** Shows the active tab's outline, redrawn only when its sections changed. */
  draw(tab: Tab | null): void {
    // The outline lists rendered headings, so a tab showing its source has none.
    const open = this.open && tab?.source.hidden === true;
    this.panel.hidden = !open;
    this.view.classList.toggle("with-outline", open);
    if (!open) return;
    if (this.drawn !== tab.sections) this.list(tab.sections);
    if (!this.held) this.mark(currentSection(tab.canvas, tab.sections));
  }

  /** The canvas scrolled: follow it, unless a click holds the entry. */
  follow(tab: Tab): void {
    if (this.open && !this.held) this.mark(currentSection(tab.canvas, tab.sections));
  }

  private list(list: Section[]): void {
    this.drawn = list;
    this.held = false;
    if (list.length === 0) {
      this.panel.replaceChildren(h("p", "outline-empty", strings.outlineEmpty));
      return;
    }
    const top = Math.min(...list.map((s) => s.heading.level));
    const ul = h("ul");
    for (const [i, { heading, node }] of list.entries()) {
      const item = userText("button", "outline-item", heading.text);
      item.title = heading.text;
      item.style.setProperty("--depth", String(heading.level - top));
      item.addEventListener("click", () => {
        this.held = true;
        node.scrollIntoView?.();
        this.mark(i);
      });
      const li = h("li");
      li.append(item);
      ul.append(li);
    }
    this.panel.replaceChildren(ul);
  }

  private mark(index: number): void {
    for (const [i, item] of this.panel.querySelectorAll(".outline-item").entries()) {
      item.classList.toggle("current", i === index);
      if (i === index) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    }
  }
}
