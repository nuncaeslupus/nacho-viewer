---
id: t-6f7bf7d8
title: "Decide what a document may read: images above its own folder never load"
label: "images above the folder"
priority: 5
requires: [access:human]
tags: [REVIEW, RETHINK, NEEDS-OWNER]
---

Found in the 25 Dec 2026 review (main eae0d06).

**Needs the owner's decision.**

A document may read images, SVGs and linked Markdown only under its own folder (`Scope::allow` grants the parent folder's tree). So `docs/guide/page.md` with `![](../images/x.png)` shows a broken image when opened directly, a common layout in repositories. When the same page is reached by a link from a document higher up, the image loads at first and stops after the first live reload, because the upper folder's grant ends when the tab moves on. The guide does not mention the limit.

Options:
1. Grant the project root: the nearest ancestor holding `.git` (or another marker), never the home folder or a filesystem root. Most useful, widest grant.
2. Grant up to N levels above the document (2, say), with the same broad-folder guard.
3. Keep the rule, show a notice on blocked local images ("outside this document's folder") with a button that opens a folder picker to grant it.
4. Keep the rule and only document it.

Recommended: 3, or 1 with 3 as fallback. The image notice is worth having in every case: today a blocked local image fails silently.

## Acceptance gate

Gate: `owner decision recorded` passes.

```bash
grep -Eq 'D-[0-9]+.*images above.*agreed' status/specification.md
```

## Tests

The chosen option is recorded as an agreed decision (the row holds the word `agreed`) in `status/specification.md`; the implementation task that follows carries its own tests.

## Location

src-tauri/src/scope.rs, src/render/enhance/images.ts, docs/guide.md
