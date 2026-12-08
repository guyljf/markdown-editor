# MDitor — Project Context for Claude

Cross-platform Electron markdown editor/viewer (React + CodeMirror). Solo project
(author: Shaked Zychlinski), MIT licensed, targets macOS/Windows/Linux.

## Architecture

Standard Electron three-process split:

- `src/main/` — main process. `main.ts` (windows/lifecycle, opening documents,
  quit-confirmation flow), `menu.ts` (native app menu → renderer actions via IPC),
  `ipc.ts` (save/export/dialog handlers), `watcher.ts` (on-disk changes to the
  open file), `folder.ts`/`folderWalk.ts` (Files panel listing), `recovery.ts`
  (per-window crash-recovery copies), `recent.ts` (Open Recent), `links.ts`
  (following links), `fileOpenQueue.ts` (OS "open with" routing),
  `spellcheck.ts` (native OS spellcheck wiring).
- `src/preload/preload.ts` — context-bridge API surface exposed to the renderer as
  `window.api`.
- `src/renderer/` — the UI. `App.tsx` is the top-level orchestrator (buffer state,
  dirty tracking, view mode, panel visibility). Components under
  `components/`: `Editor.tsx` (CodeMirror wrapper), `Preview.tsx` (rendered
  markdown pane, incl. Mermaid), `FilesPanel.tsx` (folder browser), `Toc.tsx`
  (heading outline panel), `Toolbar.tsx`, `StatusBar.tsx`, `Banner.tsx`,
  `SettingsDialog.tsx`, `ShortcutsDialog.tsx`. Editor extensions (lint, Vim,
  tables, focus/typewriter modes, link completion) live in `editor/`.
- `src/renderer/markdown/` — the markdown pipeline: `render.ts` (main renderer),
  plus `headings.ts`, `slug.ts`, `emoji.ts`, `frontmatter.ts`, `stats.ts`, and
  `ghDetect.ts` (GitHub-only syntax detection for the GH Ext hint).
- `src/shared/types.ts` — types shared across main/preload/renderer.

Build: Vite (renderer) + tsc (main) + esbuild (preload) → electron-builder for
packaging. See `README.md` for the full script list and keyboard shortcuts table
(keep that table in sync with `src/main/menu.ts` and `ShortcutsDialog.tsx` when
shortcuts change).

## Active initiative: usability

We're going through a deliberate usability-improvement pass on this app (started
2026-08-05). Two docs track this and should be treated as living documents, not
one-off reports:

- `docs/usability-notes.md` — running log of usability findings (dated entries,
  one pass at a time). Append new findings here; don't rewrite old entries.
- `docs/decisions.md` — dated decision records for anything non-obvious: which
  findings we acted on vs. deliberately deferred, and why. This is the durable
  "why did we do it this way" record — check it before re-litigating a past call.

When doing UI/UX work on this repo: skim `docs/decisions.md` first so you don't
propose something already considered and rejected (or already fixed).

## Conventions

- Automated checks: `npm run typecheck`, and `npm run test:e2e` (upstream's
  Playwright suite under `e2e/`; see `README.md`).
- `origin` is the author's upstream repo; `fork` is this user's fork, where
  `usability-initiative-pass` is pushed. Upstream was last merged in on
  2026-12-08 (see `docs/decisions.md`).
- Keep `README.md`'s keyboard-shortcuts table, `src/main/menu.ts`'s accelerators,
  and `ShortcutsDialog.tsx`'s displayed list all in agreement — these have drifted
  before (see `docs/usability-notes.md`, 2026-08-05 entry, on the Find/Replace
  shortcut mismatch in `welcome.md`).
- Version bumps are their own commits (see git log pattern: "Bump version to
  x.y.z") — don't fold a version bump into a feature commit.
