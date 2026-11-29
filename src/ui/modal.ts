// The overlay that holds the print, settings and about dialogs: one at a time.

import { h } from "./dom";

export class Modal {
  /** The overlay while open. */
  current: HTMLElement | null = null;

  constructor(
    private readonly root: HTMLElement,
    /** Where the wheel goes when it is over the overlay but beside the panel. */
    private readonly scroller: () => HTMLElement | undefined,
  ) {}

  /** Shows `panel` over the whole window; a click beside it or Esc closes it. The wheel still scrolls the page. */
  show(panel: HTMLElement, focus: HTMLElement): void {
    const overlay = h("div", "print-overlay");
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) this.close();
    });
    overlay.addEventListener(
      "wheel",
      (e) => {
        if (!panel.contains(e.target as Node)) this.scroller()?.scrollBy(e.deltaX, e.deltaY);
      },
      { passive: true },
    );
    overlay.append(panel);
    this.root.append(overlay);
    this.current = overlay;
    focus.focus();
  }

  close(): void {
    this.current?.remove();
    this.current = null;
  }
}

/** An empty dialog panel, named for assistive tech. */
export function dialogPanel(className: string, label: string): HTMLElement {
  const panel = h("section", className);
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", label);
  return panel;
}
