---
id: t-490dbcfe
title: "A print or export that never finishes locks Open, Print and Export"
label: "export can hang"
priority: 10
tags: [REVIEW, BUG]
---

Found in the 25 Dec 2026 review (main eae0d06).

`export::print`, `print_macos` and `print_windows` wait on `rx.recv()` with no time limit, and `export_pdf` and `preview_pdf` call them straight from an async command (only `print_document` uses `spawn_blocking`). If the platform's print operation never reports back, the command never returns: the page keeps `dialogOpen` true, so Open, Print and Export stay dead until the app restarts, and an async worker thread stays blocked. The `image:` protocol handler has the same shape: when the state is missing it drops the responder without answering.

Fix: run the waits in `spawn_blocking`, use `recv_timeout` (a generous limit, a couple of minutes for a PDF; none for the interactive print dialog), return an `io` error on timeout, and always answer the image request (503).

## Acceptance gate

Gate: `test_export_wait_times_out` passes.

```bash
cd src-tauri && cargo test export_wait_times_out 2>&1 | grep -E 'test .*export_wait_times_out.* ok'
```

## Tests

`test_export_wait_times_out` in `src-tauri/src/export.rs`: the wait helper returns an error when nothing arrives within the limit.

## Location

src-tauri/src/export.rs, src-tauri/src/commands.rs, src-tauri/src/main.rs
