---
id: t-e1cf859b
title: "One invalid value resets the whole settings file"
label: "one bad value resets settings"
priority: 10
tags: [REVIEW, BUG]
---

Found in the 25 Dec 2026 review (main eae0d06).

`config::parse` reads a current-version file with one `serde_json::from_value::<Config>`. A single value it cannot read (a hand-edited `"theme": "sepia"`, a zoom written as text) fails the whole parse, and `load` then moves the file to `config.json.bak` and returns the defaults: recent files, language, style and the remote-images choice are all lost from the app's view. A file from a newer version already gets the gentler path, field by field.

Fix: use the field-by-field merge for the current version too; move the file aside only when it is not JSON, has no version, or has an older version (as `test_config_unknown_version_falls_back_to_defaults` requires today).

## Acceptance gate

Gate: `test_one_bad_value_costs_only_that_setting` passes.

```bash
cd src-tauri && cargo test one_bad_value_costs_only_that_setting 2>&1 | grep -E 'test .*one_bad_value_costs_only_that_setting.* ok'
```

## Tests

`test_one_bad_value_costs_only_that_setting` in `src-tauri/src/config.rs`: a version 1 file with an unknown theme keeps its recent files and zoom, and is not moved aside.

## Location

src-tauri/src/config.rs
