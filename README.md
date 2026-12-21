# Nacho Viewer

[![CI](https://github.com/nuncaeslupus/nacho-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/nuncaeslupus/nacho-viewer/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/nuncaeslupus/nacho-viewer/badge)](https://scorecard.dev/viewer/?uri=github.com/nuncaeslupus/nacho-viewer)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18047/badge)](https://www.bestpractices.dev/projects/18047)
[![Ask DeepWiki](https://img.shields.io/badge/Ask-DeepWiki-blue)](https://deepwiki.com/nuncaeslupus/nacho-viewer)
[![Context7](https://img.shields.io/badge/Context7-docs-0a7cff)](https://context7.com/nuncaeslupus/nacho-viewer)
[![Release](https://img.shields.io/github/v/release/nuncaeslupus/nacho-viewer?include_prereleases&sort=semver)](https://github.com/nuncaeslupus/nacho-viewer/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Website](https://img.shields.io/badge/website-nuncaeslupus.github.io-d9822b)](https://nuncaeslupus.github.io/nacho-viewer/)

<!-- claude-arsenal:attribution: added by claude-arsenal's /init. Delete this block to drop it (it is not put back), or set `attribution = false` in the arsenal config.toml. -->
[![Built with claude-arsenal](https://img.shields.io/badge/built%20with-claude--arsenal-d97756)](https://github.com/nuncaeslupus/claude-arsenal)
<!-- /claude-arsenal:attribution -->

<p align="center">
  <img src="https://raw.githubusercontent.com/nuncaeslupus/nacho-viewer/main/docs/hero.png" width="100%" alt="Nacho Viewer: the tortilla-chip logo and wordmark, the tagline Markdown, beautifully printed, the app open on a typeset document in light and dark, and the formats it opens: Markdown now, images and PDF next">
</p>

**Markdown, beautifully printed.** A free, open-source Markdown viewer and reader for Linux, Windows and macOS
that makes `.md` files read like a well-typeset document instead of plain text. Images and PDF
pages come next; it stays a viewer, not an editor.

<p align="center"><img src="https://raw.githubusercontent.com/nuncaeslupus/nacho-viewer/demo/demo.gif" alt="Promo video: Markdown source becomes a typeset page in Nacho Viewer, with tabs, outline, find, light and dark; then a before and after of stretching the page to fit a wide table and widening the text; installs for Linux, Windows and macOS" width="820"></p>

> Status: building v1. The specification is [`status/specification.md`](status/specification.md) and
> the task plan [`status/plan.md`](status/plan.md). `make dev` runs the app; `make lint test` is the gate.

## Planned for v1

- A paper-sheet reading view with book-quality typography, light and dark
- Everything GitHub renders (GFM, footnotes, alerts, emoji, math, Mermaid) plus extras
  (highlight, sup/sub, wiki links, abbreviations, definition lists)
- Tabs with back/forward, outline sidebar, live reload, zoom, print to PDF
- Built with [Tauri v2](https://v2.tauri.app/)

## Screenshots

<p align="center">
  <img src="https://raw.githubusercontent.com/nuncaeslupus/nacho-viewer/main/docs/screenshot-light.png" width="49%" alt="Nacho Viewer in light mode: two tabs, the toolbar, and a document with a tip, a numbered list, a table and code set on a paper sheet">
  <img src="https://raw.githubusercontent.com/nuncaeslupus/nacho-viewer/main/docs/screenshot-dark.png" width="49%" alt="The same document in dark mode">
</p>

## Install

Every release is on [GitHub Releases](https://github.com/nuncaeslupus/nacho-viewer/releases). The
AppImage, .msi/.exe and .dmg update themselves; the other channels update through their store.

### Linux

- **Releases**: the `.deb` (`sudo apt install ./Nacho*Viewer_*.deb`) or the AppImage (`chmod +x`, then run it)
- **Flathub** (coming soon): `flatpak install flathub io.github.nuncaeslupus.nacho_viewer.NachoViewer`
- **Snap**: `sudo snap install nacho-viewer`
- **apt repo**: add the key and the source once, then `sudo apt install nacho-viewer`; updates come with `apt upgrade`

  ```bash
  sudo curl -fsSLo /usr/share/keyrings/nacho-viewer.gpg https://nuncaeslupus.github.io/nacho-viewer/nacho-viewer.gpg
  echo "deb [signed-by=/usr/share/keyrings/nacho-viewer.gpg] https://nuncaeslupus.github.io/nacho-viewer/ ./" | sudo tee /etc/apt/sources.list.d/nacho-viewer.list
  sudo apt update && sudo apt install nacho-viewer
  ```

### Windows

- **Releases**: the `.msi` or `.exe` installer
- **winget** (coming soon): `winget install nuncaeslupus.NachoViewer`

The app is not code-signed yet, so SmartScreen may warn on first run: click **More info → Run anyway**.

### macOS

- **Releases**: the `.dmg`; drag Nacho Viewer to Applications
- **Homebrew**: `brew install --cask nuncaeslupus/tap/nacho-viewer`

The app is not notarized, so macOS blocks the first launch. Open **System Settings › Privacy &
Security** and click **Open Anyway**, or run `xattr -dr com.apple.quarantine "/Applications/Nacho Viewer.app"`.

## Code signing

The Windows and macOS builds are not code-signed yet. Installers are built only by this
repository's release workflow, from tagged sources, and releases after v0.1.8 carry build
provenance attestations you can check with `gh attestation verify <file> --repo nuncaeslupus/nacho-viewer`.

**Privacy:** this program does not transfer any information to other networked systems unless the user asks it to. The one exception is the update check, which asks GitHub Releases whether a newer version exists.

## Why this, not X

| If you want | Pick | Why |
| --- | --- | --- |
| Read `.md` files as a typeset document, then print or export to PDF | **Nacho Viewer** | A read-only viewer with a paper-sheet view, GFM, math, Mermaid, tabs, outline and live reload; no editing UI to get in the way |
| To write and edit Markdown | [Typora](https://typora.io/), [Obsidian](https://obsidian.md/) or [VS Code](https://code.visualstudio.com/) | They are editors; Nacho Viewer deliberately is not |
| A knowledge base of linked notes | [Obsidian](https://obsidian.md/) | Vaults, plugins and graph tools are outside this viewer's scope |
| A quick look inside a code editor | VS Code's built-in preview | Already installed for many people; Nacho Viewer is a separate, lighter window just for reading |
| Rendering in a browser or on GitHub | A browser or GitHub itself | Fine for one-off reads; Nacho Viewer adds a desktop app with tabs and live reload for local files |

## Related projects

- [ai-chat-exporter](https://github.com/nuncaeslupus/ai-chat-exporter) — exports ChatGPT, Claude and Gemini conversations to Markdown and more; open them here.
- [research-buddy](https://github.com/nuncaeslupus/research-buddy) — versioned Markdown research documents built into a single-file HTML site.
- [image-to-svg](https://github.com/nuncaeslupus/image-to-svg) — raster-to-SVG converter that runs in the browser; nothing is uploaded.

## License

[MIT](LICENSE)

More tools by the same author: [github.com/nuncaeslupus](https://github.com/nuncaeslupus).
