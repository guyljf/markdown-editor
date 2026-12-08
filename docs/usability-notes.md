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
source, using the new `run-mditor` skill (raw CDP; done via `text`/`dom`
DOM dumps only, in the mistaken belief no pixel screenshots were possible
here - corrected later the same day, see `docs/decisions.md`'s "real
screenshots via CDP" entry). Organized loosely around Nielsen's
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

---

## 2026-08-05 — first visual/design audit (real screenshots via CDP)

Corrected a wrong assumption from the prior pass (no pixel screenshots
possible here) - `Page.captureScreenshot` works fine despite the missing
OS screen-capture permissions (see `docs/decisions.md`'s "real
screenshots via CDP" entry). This pass used real PNGs of the toolbar,
both themes, both dialogs, and an open file tree with real content -
not DOM dumps.

### Confirmed findings

- **The toolbar mixes four distinct button visual languages** in one
  contiguous cluster: circular icon-only buttons (`?`, Settings gear),
  plain-text toggle buttons with a border-only active state (Files, TOC,
  GH Ext), and a segmented pill control with a filled active state
  (Split/Tabs). No single unifying "this is pressed/on" visual language
  across the toolbar - a user has to learn the active-state look
  separately for each button group. Visible in every toolbar screenshot;
  not a subtle effect.
- **The resize divider has no visual affordance.** It's a bare 6px
  hairline with no grip/dots icon and no visible hover-state change in a
  static capture - nothing signals "drag this" to a first-time user, on
  top of the earlier-logged lack of keyboard operability.
- **Editor and preview panes have different left-padding rhythm.**
  Measured from screenshots: editor content sits ~44px from its pane's
  left edge (line-number gutter + content), preview content sits ~70px
  from its pane's left edge. Modest but measurable and consistent across
  captures - a rigorous pass would reconcile these.

### Confirmed strengths (worth preserving, not just fixing)

- FileTree correctly bolds folder names and uses regular weight for
  files - a real, working visual hierarchy cue, not just indentation.
- SettingsDialog's inline hint text (e.g. *"GitHub's renderer strips
  `<u>`; pick `<ins>` for github.com compatibility"*) is genuinely good,
  specific microcopy explaining *why* a setting matters, not just what
  it does.
- Both dialogs share one consistent header/close-button/separator
  pattern; ShortcutsDialog's keycap styling and FILE/EDITING/VIEW
  grouping read cleanly.
- Typography hierarchy in the preview (H1 vs H2 size/weight step) and
  in the editor (heading-line underline decoration in the source view)
  both read correctly in both themes.

### Three false alarms, rigorously chased down and disproven (logged so they aren't re-litigated)

All three looked like real bugs on first read and turned out not to be -
each is now a Gotcha in the skill so the next pass doesn't re-derive them:

1. **"Settings/Shortcuts dialogs ignore dark mode"** - two screenshots
   showed a white dialog over a dark toolbar. Root cause: I'd mutated
   `localStorage.settings.theme` via `eval` from *outside* React without
   a `reload()`, so the dialog rendered React's stale in-memory `theme`
   while the toolbar's CSS class (set imperatively) reflected a
   different value. A clean, controlled repro (explicit `theme: 'dark'`
   + `reload` + `getComputedStyle` on `.dialog`) showed perfect
   consistency: `rgb(13, 17, 23)` background, correct radio selection,
   correct toolbar. Not a real bug.
2. **"`Files` toggle doesn't get the active-state styling `TOC`/`GH Ext`
   get"** - `click-text Files` toggled it *off* from an unknown
   already-on persisted state, so the button legitimately had no
   `active` class. Confirmed via an explicit `fileTreeVisible: true` +
   reload + `getComputedStyle` check: identical `rgb(47, 129, 247)`
   border on both buttons. Not a real bug.
3. **A suspected localStorage-flush/data-loss bug in `quit`'s
   process-group SIGTERM** - chased with five separate controlled
   reproductions (single-key write, multi-field write, double-reload
   pattern, immediate-quit, and the exact original sequence);
   `localStorage` persisted correctly across `launch`→`quit`→`launch`
   in every one. Concluded the original anomaly was a one-off artifact
   of an earlier *manual* `pkill` cleanup (bypassing the driver's proper
   `quit` path), not a systemic issue - see `docs/decisions.md`.

### Not yet done

No rigorous WCAG contrast-ratio measurement (would need actual computed
luminance, not eyeballing) - the "contrast looks comfortable in both
themes" note above is a qualitative impression, not a certified
accessibility check. No screenshots taken of the FileTree in light mode,
of a long document scrolled mid-way, or of narrow/resized window widths
(responsive behavior untested).

---

## 2026-08-05 — follow-up: the 3 confirmed design findings fixed

Fixed all three confirmed findings from the design-audit pass above
(`app.css`, `theme.ts` in `src/renderer/editor/`).

1. **Toolbar's four active-state visual languages → one.** `button.active`
   no longer sets `border-color` - it was the border ring that made
   standalone toggles (Files/TOC/GH Ext) look different from the
   segmented Split/Tabs control, which structurally can't show a border
   (`.view-toggle button { border: none }`). Now every toggle uses the
   same soft-accent-fill + accent-text look, borderless. `.tab-strip-tab`
   and `.filetree-hidden-toggle` have their own fully self-contained
   `.active` rules at higher specificity, so they're unaffected.
2. **Resize divider now has a real affordance.** Added a small column of
   dots centered on the divider (`::after`, pure CSS, no new markup) -
   dim at rest, switching to the pane background color on hover so it
   stays visible against the divider's own accent-colored hover state.
3. **Editor/preview padding rhythm.** First attempt bumped
   `.cm-content`'s padding - wrong direction (editor's offset from its
   pane edge, ~42px, was already *larger* than preview's, ~33px;
   increasing it further widened the gap instead of closing it - caught
   this via `getBoundingClientRect` math before it shipped). Corrected
   by raising `.preview`'s left padding 32px → 40px instead. Measured
   gap: ~9px → ~0.85px.

All three verified live via `run-mditor` (`getComputedStyle`,
`getBoundingClientRect`, and real screenshots in both themes), not just
typechecked. Confirmed via screenshot in light mode too - no regression
there.

---

## 2026-08-05 — remaining backlog cleared: accessibility, GH-Ext affordance, crash recovery

Closed out everything still open from the earlier passes in one go, at
the user's request ("any reason not to fix all your findings now?").

### Fixed

- **Dead `Tooltip.tsx` — deleted**, not wired in. The discoverability gap
  it would have addressed is already covered by the native `title`
  attributes added earlier; keeping an unused, more elaborate component
  around was just dead code. (Explicit call made by the assistant, not
  asked first - flagged as reversible if wrong.)
- **TOC now marks the current heading** while scrolling
  (`aria-current="true"` + a visual left-accent marker), tracked from
  whichever pane is actually on screen (preview's scroll position in
  split mode or when the preview tab is active; the editor's line
  position in tabs+editor mode). Deliberately *not* `role="tree"`/
  `"treeitem"` - a flat, always-expanded outline has no expand/collapse
  or arrow-key roving, so a tree role without tree keyboard behavior
  would be a half-implemented pattern, worse than no role at all.
- **FileTree got real ARIA tree semantics AND matching keyboard
  navigation** - `role="tree"/"treeitem"`, `aria-expanded`,
  `aria-selected`, roving `tabIndex`, and Arrow Up/Down/Left/Right/Home/
  End all working (collapse/expand/move/jump-to-ends). This one *did*
  get the full pattern, correctly, specifically to avoid the half-baked
  trap noted above.
- **Both dialogs (Settings, Shortcuts) now trap focus properly**: Tab
  wraps at the last focusable element back to the first (and Shift+Tab
  the other way), initial focus lands on the first focusable element on
  open, and focus returns to whatever opened the dialog once it closes.
  Shared via a new `useFocusTrap` hook. Also moved `role="dialog"
  aria-modal="true"` from the backdrop onto the actual dialog panel
  (more correct placement) and added `aria-labelledby` pointing at each
  dialog's own heading.
- **Resize divider is keyboard-operable**: focusable, Arrow Left/Right
  nudge it 2% (Shift+Arrow for 10%), Home/End jump to the 15%/85%
  bounds - same bounds the mouse-drag already enforced.
- **GH Ext now has an in-content affordance.** When GH Ext is off and
  the open document actually contains GitHub-only syntax (alerts,
  footnotes, single-tilde strikethrough, or a real emoji shortcode -
  checked against the actual gemoji name list, not a bare `:word:`
  regex, to avoid false-positiving on plain text like "10:30 pm"), a
  banner appears above the preview naming which features are affected
  with a one-click "Turn on GH Ext" button. Silent otherwise - it only
  appears when there's something to say.
- **Autosave / crash recovery**, with a critical pivot mid-implementation
  - see below.

### The crash-recovery pivot (localStorage doesn't survive a kill)

Built autosave the obvious way first: debounce a draft snapshot into
`localStorage` while the buffer is dirty. Before calling it done, tested
whether it actually survives the failure mode it exists for - killed the
process abruptly mid-edit and relaunched. The draft was gone. Chased this
through five separate controlled tests (immediate-kill, 15s-wait-then-kill,
a brand-new never-used profile, and a *graceful* CDP `Browser.close`
instead of SIGTERM) - all lost the write. A parallel `fs.writeFile` to the
same profile directory survived every one of the same kill methods.

**Fixed properly, not worked around**: the draft now persists via a real
file (`draft.json` in the app's userData dir) written through a new IPC
round-trip (`window.api.saveDraft/loadDraft/clearDraft`), not
`localStorage`. Verified end-to-end: dirty the buffer → wait for the
debounced write → confirm the file exists with correct content → kill the
process abruptly → relaunch → recovery banner appears with the right
filename/timestamp → **Restore** loads the content and correctly marks it
dirty → **Discard** clears the file and the banner doesn't reappear.
Full writeup and the exact reproduction steps are in
`docs/decisions.md`'s "Crash-recovery drafts persist via a file" entry.

**This has a real implication beyond crash recovery**: every other
persisted preference (`settings.ts`'s view mode, theme, last folder,
show-hidden flag) still lives in `localStorage`, sharing the same
unverified durability. Confirmed directly, more than once, that a
settings write given a full 15 seconds to settle before an abrupt kill
still read back stale after relaunch, on a clean process slate. Lower
stakes than losing document content (a reverted UI preference is an
annoyance, not data loss), so not escalated into the same fix this
round - see `docs/decisions.md` for the "not resolved here" note. If a
user reports "MDitor keeps forgetting my view mode/theme after a
crash/force-quit," this is why, and the fix is the same file-via-IPC
pattern applied to the draft.

**Known, disclosed side effect of this investigation**: while chasing
the above, the assistant's own attempts to reset `fileTreeVisible` back
to `false` on the user's real dev-profile localStorage did not
reliably take (same underlying issue). The user's actual settings may
currently show the File Tree panel open on next `npm run dev` launch -
a one-click, self-correcting annoyance (toggling "Files" once and it
persists normally from then on, from real interactive use rather than
this automated back-and-forth), not a data-loss concern.

### Verification

All fixes typecheck clean and were verified live via `run-mditor`
(`getComputedStyle`, `getBoundingClientRect`, `aria-*` attribute reads,
synthetic keyboard events, and the full crash-recovery file-survival
test above) - not just eyeballed or typechecked. One testing-methodology
gotcha surfaced and is now documented in the skill itself: `.focus()`
and a later `dispatchEvent()` split across *separate* CDP `eval` calls
intermittently lost `document.activeElement` entirely in this
headless-launched window; folding multi-step keyboard interactions into
one `eval` with internal `await`-based delays was reliable every time
this was tried (see `SKILL.md`'s Gotchas).

---

## 2026-12-08 — after merging upstream 0.1.11: live check of the ported fixes

Merged `origin/main` (upstream 0.1.10/0.1.11) into this branch; what was
kept, replaced and dropped is in `docs/decisions.md` (2026-12-08 entry).
Checked the fixes ported onto upstream's code in the running app via
`run-mditor` (fresh profile, welcome document), plus `npm run typecheck`,
`npm run build`, and upstream's `npm run test:e2e` (5/5 pass).

### Confirmed working

- Toolbar tooltips show shortcuts in the platform's form (`New (⌘N)`, …,
  `Toggle Files panel (⌘⇧F)`).
- TOC `aria-current` follows the reading position: in Split view via the
  preview (which upstream's scroll sync drives from the editor), in Tabs
  view via the editor's cursor line.
- Divider: focusable, `role="separator"` with a label and value;
  arrows step 2%, Shift+arrows 10%, Home/End clamp to 15%/85%; grip
  visible.
- Shortcuts dialog: focus moves in, Tab/Shift+Tab wrap, Escape closes and
  returns focus to the `?` button.
- GH Ext hint appears for alerts/footnotes/emoji with GH Ext off; its
  button turns GH Ext on and the alert renders.
- Active toggles (TOC, GH Ext, Split) share one style: soft fill, accent
  text, no border ring.

### Findings (not fixed in the merge)

1. **GH Ext hint lists single-tilde strikethrough wrongly.** `ghDetect.ts`
   flags `~text~` as GitHub-only, but marked's GFM mode renders it with GH
   Ext off too (checked: `marked.parse('~one~', {gfm: true})` →
   `<del>one</del>`). Predates the merge. Fix: drop the `strikethrough`
   check from `detectGhOnlyFeatures`.
2. **No TOC item is marked at the very bottom of a document with
   footnotes.** With GH Ext on, marked-footnote appends a hidden
   `<h2 class="sr-only">Footnotes</h2>`. The preview counts it as a
   heading and the TOC doesn't, so once it reaches the top of the pane
   the current index points past the TOC's last item. Upstream's own
   preview heading lookups (`scrollToHeading`, `headingIndexAtCoords`)
   use the same `h1…h6` selector, so they share the edge case.
3. **Testing gotcha, now fixed in the driver:** upstream's crash recovery
   restored an unsaved test document from one driver session into the
   next, because the driver used the shared dev profile. `driver.mjs` now
   launches each session with a fresh `--user-data-dir`
   (`MDITOR_USER_DATA_DIR` to override). Also: in Split view, setting the
   preview's `scrollTop` directly does nothing (scroll sync puts it back),
   so scroll the editor to move both.

---

## 2026-12-08 — follow-up: GH Ext strikethrough false positive fixed

Fixes finding 1 of the entry above. `ghDetect.ts` no longer treats
single-tilde `~text~` as GitHub-only. The same wrong claim also lived in
the README's GH toggle bullet and in the welcome document's "GH Ext —
toggle to see them turn on/off" section, where `~one tilde~` never turned
off. Both now list single-tilde strikethrough under always-on GFM. (The
Settings dialog already said it correctly.)

Checked live with GH Ext off: a document with only `~one~` / `~~two~~`
shows no hint and both render as `<del>`; adding an alert brings the hint
back listing only "alerts"; the welcome document's hint lists alerts,
footnotes and emoji shortcodes, and its table renders `~one tilde~` struck
through.

---

## 2026-12-08 — follow-up: TOC highlight at the bottom of documents fixed (footnotes, short last section)

Fixes finding 2 of the 2026-12-08 merge entry. `Preview.tsx`'s
`currentHeadingIndex()` now skips headings inside
`<section class="footnotes">`, so its index lines up with the TOC again.
Upstream's other preview heading lookups are unchanged.

Checked live (GH Ext on, Tabs view, preview showing): a document with
three headings and 40 footnotes marks "Intro" at the top, "Middle" in
the middle, and "Last" at the very bottom, where the footnotes heading
is 608px above the pane's top. The old count gave index 3 there, past
the end of the 3-entry TOC, so nothing was marked.

Also fixed in the same change: the TOC marks the heading at the *top* of
the pane, so a short final section could never be marked (scrolled to
the bottom of the welcome document, it showed "Handy extras" while "Find
your way around" was on screen). Once the preview is scrolled to the
end, the last heading is now marked; a pane that doesn't scroll keeps
the top-based answer. Checked live: Split view with the editor scrolled
to the end (scroll sync leaves the preview at 1609 of 1610px, inside the
2px tolerance) and Tabs view with the preview at the end both mark "Find
your way around"; 300px / 150px above the end they go back to the
top-based heading; a short non-scrolling document marks its first
heading; the footnotes document still marks "Last" at the end.

Known limit: only the final section benefits. A short section just
before it can still be skipped (in Tabs view the welcome document goes
from "Code highlighting" straight to "Find your way around" in the last
pixels, never marking "Handy extras"). A smoother fix would move the
activation line down the pane over the last screenful of scroll.

---

## 2026-12-08 — outside changes: open document and Files panel (live e2e check)

Checked how the app follows changes made by other programs, with
throwaway tests on upstream's e2e harness (`e2e/harness.mjs`, real app,
temp folder; the tests were not kept).

### Open document — works

- Clean document, outside overwrite: editor and preview reload in about
  200 ms; stays clean; cursor kept.
- Atomic replace (write a temp file, rename it over the original, as
  editors and `git checkout` do): reloads the same way.
- Unsaved edits, then an outside change: nothing is overwritten; banner
  "a.md changed on disk." with **Reload** / **Keep my version**.
- File deleted: text kept, marked unsaved; banner "a.md was deleted or
  moved." with **Save** / **Dismiss**.

### Files panel — works

Each change showed up in about 330–370 ms (the panel's 300 ms debounce):
new file, rename, delete, a new nested folder, a new file inside an
expanded folder (which stays expanded), and removing a whole folder.
Non-Markdown files, `node_modules`, hidden folders and folders with no
Markdown in them stay out, as intended.

### Finding (deferred — decide later whether to fix)

**Renaming the open file outside the app is treated as a deletion.**
Renaming `c.md` to `c2.md` in Finder (or `mv`, or `git mv`) while it's
open: the Files panel shows `c2.md`, but the editor shows "c.md was
deleted or moved.", marks the document unsaved (title `• c.md`), and no
panel row is marked as current. **Save** writes `c.md` back, leaving two
copies of the file.

Why: `src/main/watcher.ts` (`watchDocument` → `watch(dir, …)`) watches the
document's folder but ignores events for any name other than the
document's own, so the new name never registers; the next check finds
the old name missing and reports `deleted`. A possible fix: when the file
goes missing, look in the same folder for a file that just appeared
whose content equals what main last read (`state.known`), then retarget
the document to it and tell the renderer (a new `renamed` change kind)
instead of `deleted`. Moves to another folder would still read as a
deletion, and two identical files would be ambiguous (fall back to
`deleted`). Upstream behavior, not something this branch introduced.
