// Help › Keyboard shortcuts: a list beside the page, not a dialog; F1 or Esc closes it.

import { strings } from "../strings";
import { actions } from "./definition";
import { h } from "./dom";

export function buildShortcuts(): HTMLElement {
  const panel = h("section", "shortcuts");
  panel.setAttribute("aria-label", strings.actions.shortcuts);
  const table = h("table");
  for (const action of Object.values(actions)) {
    const row = h("tr");
    row.dataset.action = action.id;
    const key = h("td");
    key.append(h("kbd", "", action.key));
    row.append(h("td", "", action.label), key);
    table.append(row);
  }
  panel.append(
    h("h2", "", strings.actions.shortcuts),
    table,
    h("p", "shortcuts-hint", strings.shortcutsHint),
  );
  return panel;
}
