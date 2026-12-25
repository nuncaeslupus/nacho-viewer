// @vitest-environment jsdom
import { expect, it } from "vitest";
import { h } from "./dom";
import { dialogPanel, Modal } from "./modal";

it("test_page_behind_a_dialog_is_inert_until_it_closes", () => {
  const root = h("div", "app");
  const page = h("main", "page");
  const already = h("aside", "already");
  already.setAttribute("inert", "");
  root.append(page, already);
  document.body.append(root);

  const modal = new Modal(root, () => undefined);
  const panel = dialogPanel("print-dialog", "Print");
  const button = h("button", "go", "Go");
  panel.append(button);
  modal.show(panel, button);
  expect(page.hasAttribute("inert")).toBe(true);
  expect(modal.current?.hasAttribute("inert")).toBe(false);
  expect(document.activeElement).toBe(button);

  modal.close();
  expect(page.hasAttribute("inert")).toBe(false);
  expect(already.hasAttribute("inert")).toBe(true);
  root.remove();
});
