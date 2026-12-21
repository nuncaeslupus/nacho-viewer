// Keyboard routing: Esc for dialogs and menus, and the shortcuts of the actions.

import { type ActionId, actions, matchesKey } from "./definition";

export interface KeyHost {
  /** A key may scroll the page, which releases a section clicked in the outline. */
  releaseSection(): void;
  readonly modalOpen: boolean;
  closeModal(): void;
  readonly menuOpen: boolean;
  readonly shortcutsOpen: boolean;
  closeMenus(): void;
  toggleShortcuts(): void;
  enabled(id: ActionId): boolean;
  run(id: ActionId): void;
}

export function routeKey(e: KeyboardEvent, host: KeyHost): void {
  host.releaseSection();
  // The print and settings dialogs are modal: Esc closes them, other shortcuts wait.
  if (host.modalOpen) {
    if (e.key === "Escape") {
      host.closeModal();
      e.preventDefault();
    }
    return;
  }
  // Esc closes an open menu or the shortcuts list before it closes find.
  if (e.key === "Escape" && (host.menuOpen || host.shortcutsOpen)) {
    host.closeMenus();
    if (host.shortcutsOpen) host.toggleShortcuts();
    e.preventDefault();
    return;
  }
  const action = Object.values(actions).find(
    (a) => matchesKey(a.key, e) || (a.alsoKey !== undefined && matchesKey(a.alsoKey, e)),
  );
  if (action && host.enabled(action.id)) {
    e.preventDefault();
    host.run(action.id);
  }
}
