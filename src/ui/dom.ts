// Small DOM helpers shared by the window's parts.

const ARROW_STEPS: Record<string, number> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/** Arrows pick the next or previous choice of a radio group, wrapping, as a native one does. */
export function arrowKeys(group: HTMLElement, items: HTMLElement[]): void {
  group.addEventListener("keydown", (e) => {
    const step = ARROW_STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const at = items.indexOf(e.target as HTMLElement);
    const next = items[(at + step + items.length) % items.length];
    next.focus();
    next.click();
  });
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A button showing `icon`: a glyph, or SVG path data on Material Symbols' 960 grid. */
export function iconButton(className: string, icon: string): HTMLButtonElement {
  if (!icon.startsWith("M")) return h("button", className, icon);
  const button = h("button", className);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 -960 960 960");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", icon);
  svg.append(path);
  button.append(svg);
  return button;
}

/** Text that comes from the user's files, not from `strings` (file names, paths, errors). */
export function userText<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string,
) {
  const node = h(tag, className, text);
  node.dataset.user = "";
  return node;
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}
