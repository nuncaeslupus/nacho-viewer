// The title bar's window handling: dragging by the bar, and the minimize/maximize/close buttons.

import { strings } from "../strings";
import { h, iconButton } from "./dom";
import type { Backend } from "./ipc";

type Controls = NonNullable<Backend["window"]>;

/** Linux: moves the window only once the mouse moves with the button held. Started on a bare
 * press, as data-tauri-drag-region does, GTK keeps the window grabbed after the release and
 * later clicks move the window instead of reaching the app. */
export function dragOnMove(
  titleBar: HTMLElement,
  handles: HTMLElement[],
  controls: Controls | undefined,
  signal: AbortSignal,
): void {
  if (!controls) return;
  const handle = (t: EventTarget | null) =>
    handles.includes(t as HTMLElement) || handles[1]?.contains(t as Node) === true;
  let pressed: { x: number; y: number } | null = null;
  const on = { signal };
  titleBar.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0 || !handle(e.target)) return;
      if (e.detail === 2) void Promise.resolve().then(() => controls.toggleMaximize());
      else pressed = { x: e.clientX, y: e.clientY };
    },
    on,
  );
  window.addEventListener(
    "mousemove",
    (e) => {
      if (!pressed) return;
      if (!(e.buttons & 1)) pressed = null;
      else if (Math.abs(e.clientX - pressed.x) + Math.abs(e.clientY - pressed.y) > 3) {
        pressed = null;
        void Promise.resolve()
          .then(() => controls.startDragging())
          .catch(() => {});
      }
    },
    on,
  );
  window.addEventListener("mouseup", () => (pressed = null), on);
}

/** The window's three buttons at the bar's right end. `onStop` gets the function that ends the
 * resize listener, unless the shell is `disposed` by then (then it is called at once). */
export function addWindowButtons(
  titleBar: HTMLElement,
  controls: Controls,
  disposed: () => boolean,
  onStop: (stop: () => void) => void,
): void {
  const w = strings.windowControls;
  const i = strings.icons;
  const box = h("div", "window-controls");
  for (const [label, icon, act] of [
    [w.minimize, i.minimize, () => controls.minimize()],
    [w.maximize, i.maximize, () => controls.toggleMaximize()],
    [w.close, i.closeWindow, () => controls.close()],
  ] as const) {
    const button = iconButton("window-button", icon);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => void act());
    box.append(button);
  }
  box.lastElementChild?.classList.add("window-close");
  titleBar.append(box);
  // Maximize turns into Restore while the window is maximized, as on Chrome.
  const maximize = box.children[1] as HTMLButtonElement;
  const sync = () =>
    Promise.resolve()
      .then(() => controls.isMaximized())
      .then((max) => {
        const label = max ? w.restore : w.maximize;
        const icon = iconButton("window-button", max ? i.restore : i.maximize);
        maximize.replaceChildren(...icon.childNodes);
        maximize.title = label;
        maximize.setAttribute("aria-label", label);
      })
      .catch(() => {});
  void sync();
  Promise.resolve()
    .then(() => controls.onResized(() => void sync()))
    .then((stop) => {
      if (disposed()) stop();
      else onStop(stop);
    })
    .catch(() => {});
}
