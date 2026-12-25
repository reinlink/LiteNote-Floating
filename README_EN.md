<!-- markdownlint-disable -->

[简体中文](README.md) · [English](README_EN.md)

<div align="center">

<img src="./src-tauri/icons/icon.png" width="120" alt="LiteNote-Floating icon">

# LiteNote-Floating

A floating-ball desktop to-do widget: an edge-docked ball that expands into a full to-do panel on one click<br>
Customized from [LiteNote](https://github.com/SeaZhusp/LiteNote), built with Tauri 2 + React

[Issues](https://github.com/reinlink/LiteNote-Floating/issues)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-blue?logo=react)
![Tauri v2](https://img.shields.io/badge/Tauri-v2-%2324C8D8?logo=tauri)
![Rust Edition 2021](https://img.shields.io/badge/Rust-2021-%23000000?logo=rust)

<p align="center">
  <img src="./docs/images/preview/light-ball.png" alt="Floating ball (light)">
  <img src="./docs/images/preview/dark-ball.png" alt="Floating ball (dark)"><br>
  <img src="./docs/images/preview/light-main.png" alt="Main panel (light)">
  <img src="./docs/images/preview/dark-main.png" alt="Main panel (dark)">
</p>
</div>

---

## What is this

LiteNote-Floating turns LiteNote into a floating-ball desktop to-do: the old Focus mode is replaced by a **desktop floating ball** that docks to any screen edge (four-quadrant aware, direction flips automatically when dragged to an edge, cross-monitor clamped). When a task nears its due time, cards pop out beside the ball. Clicking the ball expands the full to-do panel with a corner-origin reveal animation; closing it collapses the panel back and the ball returns **exactly to its pre-expand position**. Everything upstream offered — local SQLite, multiple lists, week calendar, WebDAV sync, tray — is kept and enhanced.

## Differences from upstream (fork highlights)

### Floating ball

- **Two-state toggle** — ball state / main panel state; the ball docks with four-quadrant edge awareness, flips its popup direction near edges while dragging, clamps to the monitor you drop on, and reveals from the corner where the ball sits
- **Auto-popup cards** — tasks nearing their due time (per-importance lead times, configurable, 0 = never pop) show cards beside the ball; clicking a card expands directly
- **Collapse-to-home** — after expanding, one click collapses back and the ball returns to its exact pre-expand screen position and direction (module-level restore anchor + ≤10px displacement check)
- **Off-screen guard** — a post-release delayed validation pulls the ball back on-screen based on the real window position (work-area bounds, so the taskbar never hides it); window size is locked (ball-only 68×68; with cards: width 240, height computed from card count) and not manually resizable
- **Hotkeys share the click path** — the global hotkey and ball clicks run the same expand orchestration (reveal animation + corner positioning + monitor clamping)

### Task hierarchy & progress

- **Child / grandchild hierarchy** — parent items show leaf-level completion progress of their subtree; completing a parent completes all descendants, completing all children completes the parent up the chain
- **Inline add** — color dot + text, Enter to submit; inherits the parent's due time and recurrence

### Interaction & look

- **Create / edit dialog** — content, note, importance, due date (+ optional time), recurrence, multiple reminder times, pin, move, delete; Esc closes with an unsaved-changes warning
- **Two themes** — dark = graphite + gold accents, light = paper + blue-violet accents; unified corner-radius system; no frosted glass or opacity overlays
- **Interaction details** — system context menu suppressed (kept inside inputs); double-click enters edit mode (single click only selects); week-calendar selection shows a 2px outline; configurable daily rollover hour (affects the calendar's "today")
- **Reminder sound** — individual reminder times fire once and clear automatically; replace `sounds/sounds.wav` in the install directory with a same-named WAV, no rebuild needed

## Feature overview (inherited and enhanced)

- **Local to-dos** — SQLite storage; four importance levels, pinning, due dates and recurrence (daily / weekly multi-day / monthly multi-date)
- **Reminders** — lead time 1–1440 minutes; non-intrusive popup (with snooze) / system notification / sound; multiple individual reminder times per task
- **Views** — active / completed views (completed grouped by collapsible weeks); week calendar with day filtering; drag to reorder and drag onto calendar days to set due dates; cross-list drag-to-move
- **Multiple lists** — switch / create / rename / delete lists; deleting a non-empty list asks for a destination
- **Sync & export** — WebDAV sync (Jianguoyun preset built in); export the current list to txt
- **Desktop experience** — borderless transparent panel, always-on-top, window lock, hide-to-tray on close, window position restore; clock + lunar date (collapsible)
- **Personalization** — custom background image, language (system / zh-CN / English), autostart, rebindable hotkeys
- **Cross-platform** — Windows and macOS

## Quick start

1. Launch and a floating ball appears on your desktop; click it (or press `Ctrl+Shift+F`) to expand the full to-do panel
2. Use **Add** at the bottom to create a task; right-click a task to open the edit dialog (color, due date, recurrence, note, reminders, move)
3. Click the list name at the top left to switch / create / rename / delete lists; the tray menu manages visibility, mode and always-on-top
4. Settings covers theme, background, reminder mode, ball popup lead times, language and hotkeys

### Default hotkeys

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Show / hide window | `Ctrl+Shift+L` | `⌘+Shift+L` |
| Ball / main panel | `Ctrl+Shift+F` | `⌘+Shift+F` |
| Always on top | `Ctrl+Shift+P` | `⌘+Shift+P` |

## Building from source

### Prerequisites

- [Node.js](https://nodejs.org/) 20.19+ or 22.12+, and [pnpm](https://pnpm.io/)
- [Rust](https://www.rust-lang.org/tools/install) stable (Tauri CLI 2 via `pnpm tauri`)
- **Windows**: Microsoft C++ Build Tools (MSVC) + Windows SDK
- **macOS**: Xcode Command Line Tools

### Steps

```bash
git clone https://github.com/reinlink/LiteNote-Floating.git
cd LiteNote-Floating

pnpm install

# Development (Tauri + hot reload)
pnpm tauri dev

# Build installers
pnpm tauri build
```

Build artifacts are written to `src-tauri/target/release/bundle/`.

> **Windows users:** some enterprise/LTSC editions of Windows 10 lack WebView2 Runtime; if the app fails to start, install [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) manually.

## Credits

This project is a customized fork of [LiteNote](https://github.com/SeaZhusp/LiteNote) by SeaZhusp. Upstream is MIT-licensed; this fork keeps the MIT license, copyright and feature details of upstream. Full upstream documentation and release downloads live in the upstream repository.

## License

This project is licensed under the [MIT License](LICENSE).
