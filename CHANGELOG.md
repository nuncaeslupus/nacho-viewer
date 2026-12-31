# Changelog

Notable changes per release. The full list is on
[GitHub Releases](https://github.com/nuncaeslupus/nacho-viewer/releases).

## 0.1.13 — 2026-12-31

- Snap: remote images load when "Load remote images" is on.
- Security: dependency update for RUSTSEC-2026-0724 (zbus).

## 0.1.12 — 2026-12-25

- The window keeps refreshing (zoom, theme, outline) after an update is offered.
- Images outside the document's folder: the app offers to open their folder.
- Recent files stay in the list while their folder is away, such as on an unplugged drive.
- One unreadable setting no longer resets the settings file, and a stuck PDF export stops with an error instead of waiting forever.
- Security: stricter clean-up of documents, SVG images and diagrams; the window can't navigate away from the app; the app can read only the folders of open tabs.
- Custom CSS that targets a document's own HTML classes no longer matches.
- Internal: Tauri 2.13.

## 0.1.11 — 2026-12-21

- Ctrl+T, Ctrl+N and the + button open the start page with the recent files in a new tab, instead of the Open dialog.
- Recent files show their folder, so files with the same name can be told apart.

## 0.1.10 — 2026-12-18

- Snap: files opened from the file manager open in a new window again while the Snap Store reviews the D-Bus name this needs.

## 0.1.9 — 2026-12-15

- Ctrl+Shift+Tab switches to the previous tab on Linux.
- Images over http fall back correctly, a newer config file is kept instead of overwritten, and PDF previews use their own cache folder.
- Internal: Biome security rules enforced and a fuzz test for the Markdown renderer and sanitiser.
- Zoom in shows as Ctrl++ and answers to Ctrl++, Ctrl+= and the keypad +.
- Ctrl+digit and Ctrl+letter shortcuts also work on AZERTY and non-Latin keyboard layouts.
- Snap: opening a file from the file manager while the app runs opens it as a tab in that window instead of a new window.

## 0.1.8 — 2026-11-25

- Show in File Manager works in the Snap and Flatpak builds.
- Notice text is no longer clipped.

## 0.1.7 — 2026-11-24

- Settings › Language lists System first, then Latin-script languages A–Z, then the rest.

## 0.1.6 — 2026-11-24

- The interface and the user guide come in Catalan.

## 0.1.5 — 2026-11-24

- Settings › Language is a dropdown. The outline button shows a side-panel icon.
- Remote images over `http` (including `srcset`) load over `https` when remote images are on.
- A settings file from a newer version keeps the settings this version knows, and is backed up
  before this version saves over it.
- Leftover print previews are cleared at startup.

## 0.1.4 — 2026-11-23

- The interface comes in 14 languages: English, Spanish, German, French, Italian, Portuguese,
  Chinese, Japanese, Hindi, Bengali, Indonesian, Korean, Turkish and Vietnamese. It follows the
  system language by default, and Settings › Language changes it. The user guide is translated
  too.
- Security: dependency updates for RUSTSEC-2026-0594 (cookie) and RUSTSEC-2026-0592 (url).
- A `SECURITY.md` explains how to report a vulnerability privately.

## 0.1.3 — 2026-11-23

- Security: remote images are off by default. Read access is narrower: broad folders such as
  home or a drive root are no longer granted recursively, recent files grant no folder, and
  closing a folder's last tab revokes access. SVG `style` is sanitised.
- macOS: Finder's Open and Open With reach the app.
- Windows: relative and wiki links resolve on drive and UNC paths.
- Export asks before overwriting `name.pdf` when `.pdf` was added after the dialog.
- Live reload notices changes that keep the file's modification time. A render that times out
  fails cleanly.

## 0.1.2 — 2026-11-04

- Flatpak: files handed over by the desktop open by their real path, so images and links
  resolve. Print preview works from the cache.

## 0.1.1 — 2026-11-04

- Flatpak build for Flathub, with metainfo and desktop file.
- Publisher name fixed in the installers.
- Store listings: Snap, winget.

## 0.1.0 — 2026-11-03

- First public release: tabs, GitHub-flavoured Markdown, Mermaid diagrams, KaTeX math, Find,
  Print, Export to PDF, five document styles, light and dark themes.
