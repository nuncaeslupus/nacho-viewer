---
id: t-cdafde7b
title: "Parse inlined SVG style declarations instead of splitting strings"
label: "SVG style parsing"
priority: 10
tags: [REVIEW, HARDENING]
---

Found in the 25 Dec 2026 review (main eae0d06).

`safeStyle` in `src/render/enhance/svg.ts` filters an inlined SVG's `style` attribute by splitting on `;` and `:` and matching property names. A CSS parser reads some inputs differently from that split, so the filter and the browser can disagree. Details are with the owner, not in this issue.

Fix: read the declarations through the CSS object model (set the text on a detached element's `style`, then remove the properties by name, or keep an allowlist of properties), and clip an inlined SVG to its own box as a second lock.

## Acceptance gate

Gate: `test_svg_style_is_filtered_as_parsed` passes.

```bash
npx vitest run src/render/enhance/svg.test.ts -t test_svg_style_is_filtered_as_parsed --reporter=verbose | grep -E '✓.*test_svg_style_is_filtered_as_parsed'
```

## Tests

`test_svg_style_is_filtered_as_parsed` in `src/render/enhance/svg.test.ts`: declarations are judged by what the CSS parser yields, with inputs supplied by the owner.

## Location

src/render/enhance/svg.ts
