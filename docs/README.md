# Name Quiz (Offline)

An offline, privacy-safe web app to learn student names with their photos. Runs from a folder on Windows 11 (Edge/Chrome) via `file://` — no server or network needed.

## Quick Start

1. Open `index.html` in Edge/Chrome (double-click).
2. Click `Build Dataset From Images Folder` and pick your folder of `.jpg/.jpeg/.png` files.
3. Start quizzing: All Names or Multiple Choice.

## Data Source

- Point the app at an images folder. Each filename (minus extension) becomes the student’s `fullName`. Duplicate names get ` (2)`, ` (3)`, etc.
- Supported image types: `.jpg`, `.jpeg`, `.png`.
- If an image fails to load, a placeholder is shown and you can use “Fix path…” to edit that one.

## Persistence

- Progress (per-student: correct, incorrect, streak, boxLevel, lastSeen) is stored in LocalStorage, keyed per dataset.
- Preferences (mode, choiceCount, hideMastered) are saved per dataset.
- Export/Import progress via JSON files for transfer across machines.

## Controls & Shortcuts

- Modes: All Names (A) / Multiple Choice (M)
- Number keys 1..9 choose options in MC
- Space: Reveal • S: Skip • R: Shuffle • Enter: Next

## Notes on Local Images

Web browsers do not expose the absolute path of a file you load via `<input type="file">`. To keep everything local while still resolving relative `photo` paths, the app indexes the selected Images Folder and serves images via blob URLs.

## Sharing

Zip the `name-quiz/` folder and share. Colleagues can unzip and double-click `index.html` to use it offline.

## Accessibility

- Keyboard navigable, visible focus, feedback announced via `aria-live`. High-contrast option included.

## Security

- Strict Content-Security-Policy blocks all network access and third-party scripts.

