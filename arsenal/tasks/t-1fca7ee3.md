---
id: t-1fca7ee3
title: "Tie folder read grants to open tabs, not to file watches"
label: "grant lifetime"
priority: 1
tags: [REVIEW, ARCHITECTURE, HARD]
---

Found in the 25 Dec 2026 review (main eae0d06).

Hard: a good candidate for the stronger model.

A folder's read grant starts in `read_document` (and `watch`) and ends only in `unwatch`, when the watch registry's count for the folder reaches zero (`src-tauri/src/commands.rs`). The page drives both, and the two lifetimes do not match:

- A tab closed while its document is still rendering never called `watch`, so nothing revokes the grant `read_document` made: it lasts until the app quits.
- `Scope::allow` accepts any file, not only Markdown: a dropped or command-line non-Markdown file grants its folder although the page then refuses to open it.
- Navigating inside a tab to a document in another folder revokes the first folder while the new page may still depend on it (see the task on images above the folder).
- `read_document` on any linked `.md` grants that file's folder with no tab asking for it.

Fix direction: make the grant an explicit, counted thing owned by the core. `open_tab(path) -> token` grants and returns a token, `close_tab(token)` revokes; navigation swaps the token's folder; watching is a separate concern keyed by the same token. `allow` takes only Markdown files. Property tests on the scope: after any sequence of open, navigate and close, the granted folders are exactly what the read policy gives the open tabs (today each tab's own folder; whatever the decision on images above the folder settles later).

## Acceptance gate

Gate: `test_grants_match_open_tabs` passes.

```bash
cd src-tauri && cargo test grants_match_open_tabs 2>&1 | grep -E 'test .*grants_match_open_tabs.* ok'
```

## Tests

`test_grants_match_open_tabs` in `src-tauri/src/scope.rs`: for generated sequences of open, navigate, close and failed watches, granted folders equal what the read policy gives the open tabs; a non-Markdown file grants nothing.

## Location

src-tauri/src/scope.rs, src-tauri/src/commands.rs, src/ui/shell.ts, src/ui/watch.ts
