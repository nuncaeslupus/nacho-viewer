// ⋮ More, the tab's file menu, and the update offer in the menu.

import { strings } from "../strings";
import { type ActionId, actions, menus } from "./definition";
import { h, iconButton } from "./dom";
import type { Backend } from "./ipc";

export interface MenuHost {
  readonly backend: Backend;
  run(id: ActionId): void;
  show(message: string): void;
}

export class Menus {
  /** The ⋮ button, its list and the file menu. */
  readonly bar = h("div", "menu-wrap");
  /** A tab's ▾, or a right-click on it: show its file in the file manager, or copy its path. */
  private readonly fileMenu = h("div", "menu file-menu");
  private fileMenuPath = "";
  /** View source's menu entry, which shows whether the tab is on its source. */
  sourceItem: HTMLElement | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: MenuHost,
  ) {}

  /** ⋮ More: the menu's sections in one list, divided by rules. */
  build(): HTMLElement {
    const button = iconButton("menu-button", strings.icons.more);
    button.title = strings.more;
    button.setAttribute("aria-label", strings.more);
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    const list = h("div", "menu");
    list.setAttribute("role", "menu");
    list.hidden = true;
    for (const [n, section] of menus.entries()) {
      if (n > 0) {
        const rule = h("div", "menu-rule");
        rule.setAttribute("role", "separator");
        list.append(rule);
      }
      for (const id of section) {
        const item = h("button", "menu-item", actions[id].label);
        item.setAttribute("role", "menuitem");
        item.dataset.action = id;
        // Each command shows its shortcut, as native menus do.
        item.setAttribute("aria-keyshortcuts", actions[id].key);
        item.append(h("kbd", "menu-key", actions[id].key));
        if (id === "viewSource") {
          this.sourceItem = item;
          item.setAttribute("role", "menuitemcheckbox");
        }
        if (id === "wideSheet") item.setAttribute("role", "menuitemcheckbox");
        item.addEventListener("click", () => {
          this.close();
          this.host.run(id);
        });
        list.append(item);
      }
    }
    button.addEventListener("click", () => {
      const opening = list.hidden;
      this.close();
      list.hidden = !opening;
      button.setAttribute("aria-expanded", String(opening));
    });
    this.bar.append(button, list, this.buildFileMenu());
    return this.bar;
  }

  private buildFileMenu(): HTMLElement {
    const menu = this.fileMenu;
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    const platform = navigator.platform;
    const m = strings.fileMenu;
    const reveal = /Mac/.test(platform)
      ? m.revealMac
      : /Win/.test(platform)
        ? m.revealWindows
        : m.revealLinux;
    const item = (label: string, act: (path: string) => Promise<void>, failed: string) => {
      const button = h("button", "menu-item", label);
      button.setAttribute("role", "menuitem");
      button.addEventListener("click", () => {
        this.close();
        act(this.fileMenuPath).catch(() => this.host.show(failed));
      });
      return button;
    };
    menu.append(
      item(reveal, (path) => this.host.backend.revealFile(path), strings.notices.revealFailed),
      item(m.copyPath, (path) => navigator.clipboard.writeText(path), strings.notices.copyFailed),
    );
    return menu;
  }

  /** The file menu of the tab ▾ at `x`,`y`. */
  openFileMenu(x: number, y: number, path: string): void {
    this.close();
    this.fileMenuPath = path;
    this.fileMenu.hidden = false;
    // Kept inside the window when opened near its right or bottom edge.
    const { innerWidth, innerHeight } = this.root.ownerDocument.defaultView ?? window;
    const { width, height } = this.fileMenu.getBoundingClientRect();
    this.fileMenu.style.left = `${Math.max(0, Math.min(x, innerWidth - width))}px`;
    this.fileMenu.style.top = `${Math.max(0, Math.min(y, innerHeight - height))}px`;
  }

  get fileMenuHidden(): boolean {
    return Boolean(this.fileMenu.hidden);
  }

  /** Whether any menu list is showing. */
  get isOpen(): boolean {
    return [...this.bar.querySelectorAll<HTMLElement>(".menu")].some((m) => !m.hidden);
  }

  contains(el: Element): boolean {
    return this.bar.contains(el);
  }

  /** More › Restart to update to x.y.z, in its own section at the end; a later version replaces it.
   * A dot on ⋮ says it is there, since nothing else does. */
  offerUpdate(version: string): void {
    const more = this.bar.querySelector<HTMLElement>(".menu-button");
    if (more) {
      more.dataset.update = "";
      more.title = strings.moreUpdate;
      more.setAttribute("aria-label", strings.moreUpdate);
    }
    const list = this.bar.querySelector(".menu");
    // biome-ignore lint/security/noSecrets: CSS attribute selector, not a credential
    const offered = list?.querySelector('[data-action="update"]');
    if (offered) offered.textContent = strings.restartToUpdate(version);
    if (!list || offered) return;
    const rule = h("div", "menu-rule");
    rule.setAttribute("role", "separator");
    const item = h("button", "menu-item", strings.restartToUpdate(version));
    item.setAttribute("role", "menuitem");
    item.dataset.action = "update";
    item.addEventListener("click", () => {
      this.close();
      this.host.backend.installUpdate().catch(() => this.host.show(strings.notices.updateFailed));
    });
    list.append(rule, item);
  }

  close(): void {
    for (const list of this.bar.querySelectorAll<HTMLElement>(".menu")) list.hidden = true;
    const buttons = this.root.querySelectorAll(".menu-button, .tab-menu");
    for (const button of buttons) {
      button.setAttribute("aria-expanded", "false");
    }
  }
}
