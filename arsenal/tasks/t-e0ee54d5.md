---
id: t-e0ee54d5
title: "Update offer breaks the window's refresh"
label: "update item breaks refresh"
priority: 10
tags: [REVIEW]
---

Found in the 25 Dec 2026 review (main eae0d06).

Once `update-available` arrives, `Menus.offerUpdate` adds a menu button with `data-action="update"`. `Shell.update()` then calls `this.enabled("update")` for it, and `actions["update"]` does not exist, so `enabled` throws `TypeError: Cannot read properties of undefined (reading needsDocument)`. Everything after that loop is skipped on every refresh: `applySettings` (theme, style, zoom, wide sheet), the outline panel and `layoutSheet`. So on every self-updating build (Windows, macOS, AppImage) that is not on the latest release, zoom and theme changes stop applying and the outline stops redrawing until the user updates.

Reproduced with a probe test: `new Shell(root, fakeBackend)`, `start()`, `state.emitUpdateAvailable(...)`, then `shell.update()` throws.

Fix: do not give the update item a `data-action` that is not an `ActionId` (or make `enabled` tolerate unknown ids), and add a test that refreshes after the offer.

## Acceptance gate

Gate: `test_refresh_survives_update_offer` passes.

```bash
npx vitest run src/ui/shell.test.ts -t test_refresh_survives_update_offer --reporter=verbose | grep -E '✓.*test_refresh_survives_update_offer'
```

## Tests

`test_refresh_survives_update_offer` in `src/ui/shell.test.ts`: after `emitUpdateAvailable`, a zoom change still sets `--zoom` and `update()` does not throw.

## Location

src/ui/menus.ts, src/ui/shell.ts
