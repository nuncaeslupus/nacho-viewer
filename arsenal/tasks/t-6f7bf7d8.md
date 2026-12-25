---
id: t-6f7bf7d8
title: "Blocked local images: show a notice with a grant-folder button"
label: "images above the folder"
priority: 5
tags: [REVIEW, RETHINK, DECIDED]
---

Found in the 25 Dec 2026 review (main eae0d06).

**Decided by the owner (25 Dec 2026): option 3.** Keep the rule; when a local image is blocked for being outside the document's folder, show a notice with a button that opens a folder picker and grants the chosen folder. Record it as a decision in `status/specification.md` and mention the rule in `docs/guide.md`.

A document may read images, SVGs and linked Markdown only under its own folder (`Scope::allow` grants the parent folder's tree). So `docs/guide/page.md` with `![](../images/x.png)` shows a broken image when opened directly, a common layout in repositories. When the same page is reached by a link from a document higher up, the image loads at first and stops after the first live reload, because the upper folder's grant ends when the tab moves on. The guide does not mention the limit.

Options:
1. Grant the project root: the nearest ancestor holding `.git` (or another marker), never the home folder or a filesystem root. Most useful, widest grant.
2. Grant up to N levels above the document (2, say), with the same broad-folder guard.
3. Keep the rule, show a notice on blocked local images ("outside this document's folder") with a button that opens a folder picker to grant it.
4. Keep the rule and only document it.

The dialog runs in the core, as Open does, so only a folder the user picked is granted; the broad-folder guard (home, filesystem root) still applies. The grant lasts as long as the tab's own folder grant.

## Acceptance gate

Gate: `test_blocked_local_image_offers_folder_grant` passes.

```bash
npx vitest run src/ui/shell.test.ts -t test_blocked_local_image_offers_folder_grant --reporter=verbose | grep -E '✓.*test_blocked_local_image_offers_folder_grant'
```

## Tests

`test_blocked_local_image_offers_folder_grant` in `src/ui/shell.test.ts`: a document with an image above its folder shows the notice; after the grant the image loads. `test_granted_folder_is_readable_and_broad_folders_refused` in `src-tauri/src/scope.rs`.

## Location

src-tauri/src/scope.rs, src-tauri/src/commands.rs, src/render/enhance/images.ts, src/ui/shell.ts, docs/guide.md, status/specification.md
