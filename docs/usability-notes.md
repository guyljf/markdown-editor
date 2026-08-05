# Usability notes

Running log of usability findings, one dated entry per pass. Append new entries;
don't edit or delete old ones (strike through if superseded, with a note on what
changed it). Pair with `docs/decisions.md` for what we actually decided to do
about a finding.

---

## 2026-08-05 — initial code-grounded pass

First usability review of MDitor, done by reading the renderer source directly
(no live user testing yet — see "Not yet done" below). Scope: `App.tsx`,
`Toolbar.tsx`, `FileTree.tsx`, `SettingsDialog.tsx`, `ShortcutsDialog.tsx`,
`Tooltip.tsx`, `Toc.tsx`, `Editor.tsx`, `Preview.tsx`, `app.css`, `menu.ts`.

### Findings

1. **Silent save/open/read failures.** No try/catch around `fs.writeFile` /
   `fs.readFile` in `ipc.ts` (`FileSave` ~L173-179, `FileOpen` ~L122-133); no
   error surfacing in `App.tsx`'s `onSave`/`onOpen`/`openPath`. A failed save
   gives the user zero feedback — the dirty dot just stays lit. Highest-impact
   gap found: this is a data-loss risk, not polish.
2. **Broken menu item.** `menu.ts` (~L134-137) has a View-menu "Show Welcome on
   Launch" item sending `toggleWelcomeOnLaunch`; `App.tsx`'s `onMenuAction`
   switch has no case for it — silent no-op. Also not rendered as a checkbox,
   so it can't reflect current state even if wired. Duplicate control exists
   (and works) in `SettingsDialog.tsx` (~L163-170).
3. **Onboarding doc teaches a shortcut that doesn't exist.** `welcome.md`
   (~L61) tells new users Find/Replace is `Cmd/Ctrl+Alt+F`; CodeMirror's actual
   `searchKeymap` has no such binding. Real shortcuts are `F3`/`Shift+F3`
   (correctly documented in `ShortcutsDialog.tsx` ~L41-43). First-run content
   actively misleads.
4. **Inconsistent unsaved-changes UX.** Closing the window/app uses a native
   3-option dialog (Save / Don't Save / Cancel — `main.ts` ~L83-111). But
   New / Open / opening a different file from the tree uses a bare
   `window.confirm('Discard unsaved changes?')` (`App.tsx` ~L189, 198, 228) —
   only OK/Cancel, no "save first" option, no styling consistency with the
   rest of the app's dialogs.
5. **Dead `Tooltip` component + inconsistent toolbar titles.**
   `components/Tooltip.tsx` is fully built (styled in `app.css` ~L84-132) but
   never imported anywhere. Toolbar instead relies on plain `title` attrs,
   inconsistently: `Files` and the `?`/gear icons have them, `New`/`Open`/
   `Open Folder`/`Save`/`Save As`/`TOC`/`GH Ext`/`Split`/`Tabs` don't
   (`Toolbar.tsx` ~L80-153). Shortcut hints aren't surfaced where they'd help
   most.

### Other observations (lower priority, not yet triaged into decisions.md)

- FileTree has no tree ARIA semantics (`role="tree"/treeitem"`,
  `aria-expanded`) — operable but not identifiable to assistive tech.
  Everything defaults expanded (`FileTree.tsx` ~L27), so keyboard Tab order
  through a large repo is long.
- Toc never marks the "current" heading while scrolling (no `aria-current`).
- Dialogs (`SettingsDialog.tsx`, `ShortcutsDialog.tsx`) have no focus trap /
  initial focus — Tab can escape the modal into the app behind it.
- Resize divider (`App.tsx` ~L522-527) has `role="separator"` but isn't
  keyboard-operable (no `tabIndex`, no arrow-key handler).
- FileTree and Toc are both fixed-width (240px), no resize handle — only the
  editor/preview divider is draggable. Both can be open simultaneously with no
  visual cue they're independent stacked panels, which can surprise a user
  toggling both from adjacent toolbar buttons.
- `GH Ext` toggle silently changes whether alerts/footnotes/emoji shortcodes
  render, with no in-editor/in-preview affordance when a document needs it and
  it's off.
- No autosave / crash-recovery draft persistence — a force-quit or crash loses
  any unsaved buffer.
- Genuine strengths worth preserving: `welcome.md` first-run tour (beyond the
  one broken shortcut), native quit-confirmation flow (`main.ts`), mermaid
  inline error rendering (`Preview.tsx` ~L133-139), dark-mode CodeMirror theming
  (`app.css` ~L689-717), thorough mac/Windows-aware `ShortcutsDialog.tsx`.

### Not yet done

This pass was 100% code-reading, no live user testing. Still open: actually
watching someone unfamiliar with the app use it (cold start, no README), which
would likely surface different problems than a code audit can (e.g. whether the
toolbar icon set is guessable, whether split-vs-tabs is an obvious choice).

---

## 2026-08-05 — follow-up: findings 1-5 fixed

Acted on the five top findings from the same-day pass above (see
`docs/decisions.md` for the one non-obvious call made along the way).

- **Finding 1 (silent save/open/read failures) — fixed.** `ipc.ts`'s
  `FileOpen`/`FileRead`/`FileSave`/`FileSaveAs` handlers now catch write/read
  errors and show a native `dialog.showErrorBox` with the underlying message,
  returning `null` instead of leaving the renderer to fail silently. `App.tsx`'s
  `onSave` now returns whether the save actually succeeded.
- **Finding 2 (broken "Show Welcome on Launch" menu item) — fixed by removal**,
  not by wiring it up. See `docs/decisions.md`.
- **Finding 3 (wrong Find/Replace shortcut in `welcome.md`) — fixed.** Now
  reads `Cmd/Ctrl+F` to open, `F3`/`Shift+F3` for next/previous, matching
  `ShortcutsDialog.tsx`.
- **Finding 4 (inconsistent unsaved-changes UX) — fixed.** New/Open/tree-nav
  all now go through one `confirmDiscardIfDirty()` helper in `App.tsx` that
  calls a new `dialog:confirmDiscard` IPC handler — the same native
  Save/Don't Save/Cancel dialog used on window close, with "Save" actually
  invoking `onSave()` first. Replaces the three separate bare
  `window.confirm('Discard unsaved changes?')` call sites.
- **Finding 5 (dead `Tooltip` + inconsistent toolbar titles) — partially
  fixed.** Added `title` attributes to every toolbar button that was missing
  one (New/Open/Open Folder/Save/Save As/TOC/GH Ext/Split-Tabs), each stating
  its shortcut. The built-but-unused `components/Tooltip.tsx` itself was left
  alone — deciding whether to wire it in (richer hover UI) or delete it
  (dead code) needs a call on whether native `title` tooltips are good enough
  long-term; deferred, not forgotten.

### Still open from the original list

Not touched this round: FileTree/Toc ARIA semantics, dialog focus trapping,
keyboard-operable resize divider, simultaneous fixed-width side panels, `GH
Ext` having no in-content affordance, no autosave/crash recovery. And the
live-user-testing pass is still outstanding (see previous entry).

---

## 2026-08-05 — first live-driven pass (layout/menus/buttons/flows)

First pass that actually drives the running app rather than only reading
source, using the new `run-mditor` skill (raw CDP, no OS-level screen
access - see `docs/decisions.md`). Organized loosely around Nielsen's
heuristics; flows exercised safely (no native dialogs - see the skill's
Gotchas for why those are off-limits here).

### Flows verified working correctly

- **Folder browser renders real content.** Toggling "Files" on an
  already-open folder (via the persisted last-folder path) shows the
  correct nested tree (folders collapsible, files listed, correct
  indentation) - matches source expectations.
- **GH Ext toggle correctly changes rendering.** Off → 0 rendered
  `.markdown-alert` callouts (raw blockquote fallback). On → 2 rendered
  callouts with icon + "Note"/"Tip" label. Confirms the feature works as
  documented, not just as coded.
- **Both dialogs (Shortcuts, Settings) open with real content and close
  correctly on Escape.** No hangs, no dead focus traps that block Escape
  itself.
- **TOC click-to-scroll works in *both* panes**, editor and preview,
  landing within ~20px of each other for the same heading (editor via
  CodeMirror scrollTop, preview via smooth-scroll to the heading element).
- **The resize divider's drag math is correct** - simulated a
  mousedown/mousemove/mouseup drag to 75% width and the workspace grid
  columns updated exactly as expected (`50% 6px 50%` → `75% 6px 25%`).
- **Split ⇄ Tabs view-mode switching is clean** - tab strip
  appears/disappears correctly, `aria-selected` flips correctly when
  switching between Editor/Preview tabs.

### Two false alarms (methodology, not app bugs - logged so they aren't re-litigated)

- Checking `.filetree`/alert counts immediately after a click sometimes
  came back empty/stale - not a bug, just React state + an async IPC
  round-trip (folder scan) not having resolved yet before the very next
  CDP call landed. Needed a short (200-500ms) delay after any click that
  triggers an IPC call before reading DOM state.
- `document.body.innerText.includes("[!NOTE]")` was `true` even with GH
  Ext *on* and alerts properly rendered - not a rendering bug. The
  welcome doc's own prose literally says `> [!NOTE]` as an example
  inside the rendered alert body. Scoping the check to
  `.workspace-preview .markdown-alert` (element count, not raw text
  search) gave the real signal.

### One new finding from actually driving it

- **No loading indicator while a folder is being scanned.** Opening a
  folder (or auto-reopening the last one on launch) has no "scanning…"
  state anywhere in `FileTree.tsx` or `App.tsx` (confirmed absent -
  no `loading`/`isLoading` in either file). For a large directory this
  reads as visibility-of-system-status violation: the panel is just
  empty or stale-looking until the scan resolves, with nothing telling
  the user it's still working. Not yet triaged into `docs/decisions.md`.

### Housekeeping

Testing used the user's real dev-profile `localStorage` (Electron's
shared unpackaged-app profile, not the installed MDitor.app) since that's
what `npm run dev`/the driver load. Settings were restored to their
original captured values (`showWelcomeOnLaunch: false`, `defaultView:
"tabs"`, `activeTab: "preview"`, `tocVisible: true`, `fileTreeVisible:
false`) before finishing. `lastFolder` (a real project of the user's) was
only ever read, never modified.

---

## 2026-08-05 — follow-up: loading-indicator finding fixed

Fixed the "no loading indicator while a folder is being scanned" finding
from the pass above.

- Added `folderLoading` state in `App.tsx`, set around all three places
  that call `window.api.openFolder`/`reopenFolder` (explicit "Open
  Folder…", auto-reopening the last folder on launch, and the rescan
  triggered by toggling "show hidden files").
- Before any folder has ever loaded (`folder === null`), a standalone
  `Opening folder…` placeholder renders in the sidebar slot - the only
  case where nothing else exists yet to host a loading cue.
- Once a folder exists, rescans (e.g. the hidden-files toggle) show a
  small "Refreshing…" line inside the existing `FileTree` instead of
  hiding the current (still-valid) tree - avoids a jarring content flash
  for what's usually a near-instant rescan.
- Live-verified via the `run-mditor` driver: polling
  `.filetree-refreshing` at 3ms intervals right after toggling "show
  hidden files" caught it present for ~3 ticks (~9ms) then correctly
  gone, with the tree still showing the right item count (29) afterward.
  For a small/medium folder this window is genuinely brief - the fix
  matters most for large directories, which weren't specifically tested.

### A driver bug this surfaced (fixed in the skill, not the app)

Verifying this exposed a real bug in `run-mditor`'s own `quit` command:
`.bin/vite` and `.bin/electron` are themselves wrapper scripts that spawn
the real binary as a *child of the child* - killing just the direct
process handle left the actual Electron.app process running as an
orphan (confirmed via `ps aux` after a "clean" quit). Fixed by spawning
both with `detached: true` and killing the whole process group via the
negative PID. Re-verified clean after the fix - see the skill's own
Gotchas/history for detail; not an MDitor bug, a driver-tooling one.
