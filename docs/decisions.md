# Decisions

Dated log of decisions that aren't obvious from the code or git history —
especially "we considered X and deliberately didn't do it" calls, which are
otherwise invisible and get re-litigated. One entry per decision. Don't edit old
entries except to mark them superseded (with a link/date to what replaced them).

Format:

```
## YYYY-MM-DD — Short title
**Context:** why this came up
**Decision:** what we're doing
**Alternatives considered:** what else, and why not
**Status:** active | superseded by <link/date>
```

---

## 2026-08-05 — Track usability work in-repo, not just in chat

**Context:** A usability review was done in a Claude Code session, but the repo
had no persistent record of it — no CLAUDE.md, no docs, no decision log. The
next session (or the next person) would start blind, and findings would exist
only in scrollback.

**Decision:** Durable, project-level facts (architecture notes, usability
findings, "why we built it this way" decisions) live in-repo as committed
markdown (`CLAUDE.md`, `docs/usability-notes.md`, this file) so they're
versioned, diffable, and visible to any tool or collaborator that opens the
repo. Session-continuity state (e.g. "we were mid-discussion on X") stays in
Claude's private cross-session memory instead — it doesn't belong in git.

**Alternatives considered:**
- Private memory only — rejected: invisible in git, lost if the memory store
  is cleared, doesn't help a human reviewer or a different tool.
- In-repo only, no private layer — viable, but loses lightweight
  session-resumption notes that aren't worth a commit on their own.

**Status:** active

---

## 2026-08-05 — Remove the broken "Show Welcome on Launch" menu item, don't fix it in place

**Context:** `docs/usability-notes.md` (2026-08-05 pass, finding 2) found the
View menu's "Show Welcome on Launch" item (`menu.ts`) sent an action
(`toggleWelcomeOnLaunch`) that `App.tsx` never handled — a silent no-op — and
it wasn't even rendered as a checkbox, so it couldn't show current state
regardless. A working equivalent already exists in `SettingsDialog.tsx`
("Show welcome doc on startup").

**Decision:** Deleted the menu item (and the `toggleWelcomeOnLaunch` action
from both `menu.ts`'s and `preload.ts`'s `MenuAction` type) rather than wiring
it up, since the Settings dialog checkbox already covers this and is the
richer surface (it's next to the other startup-defaults controls, with a
"applied on next launch" hint).

**Alternatives considered:**
- Wire the menu item to toggle the setting and render it as a real checkbox
  (`type: 'checkbox', checked: ...`) reflecting current state. Rejected for
  now: the app menu is built once at startup from a callback with no
  reactive link to renderer state/settings; making a menu checkbox track a
  `localStorage`-backed setting would need a new "push settings to main"
  channel and a menu-rebuild-on-change path — real infrastructure for a
  setting that already has a working control elsewhere. Worth reconsidering
  if more startup-only settings want a menu presence later.

**Status:** superseded by the 2026-12-08 upstream-merge entry below.
Upstream built exactly the "push settings to main + rebuild the menu"
channel this entry ruled too heavy (`MenuTogglesSet`), and "Show Welcome
on Launch" is now a working checkbox in the View menu.

---

## 2026-08-05 — Drive MDitor via raw CDP, not Playwright; carve `.claude/skills/` out of `.gitignore`

**Context:** Wanted a repeatable way to launch and drive the app (not just
read its source) to verify usability fixes live, and to leave that
capability behind as a project skill (`.claude/skills/run-mditor/`) instead
of a one-off scratch script. Two obstacles: `playwright-core` can't be
installed (this project's npm registry is a private Artifactory proxy that
401s on anything not already vendored), and the sandbox driving this has
neither the macOS Accessibility nor Screen-Recording permission (no
`osascript` UI scripting, no `screencapture`) — so no OS-level clicking or
pixel screenshots either. Separately, `.gitignore` had a blanket `.claude/`
line, which would have made any project skill invisible to git — local to
one machine only, never reaching a clone or a teammate.

**Decision:** `.claude/skills/run-mditor/driver.mjs` talks directly to
Electron's DevTools Protocol using Node's built-in `fetch`/`WebSocket` (Node
22+) — no dependency to install. All interaction is DOM-level
(`Runtime.evaluate` + `.click()`), no OS-level clicking; all observation is
`innerText`/`outerHTML` dumps, no pixel screenshots. `.gitignore` changed
from `.claude/` to `.claude/*` + `!.claude/skills/`, so skills are tracked
and committed while `.claude/settings.local.json` (and anything else
personal) stays ignored.

**Alternatives considered:**
- Install `playwright-core` for the real `_electron` driver — rejected,
  registry blocks it (see Context).
- Grant Accessibility/Screen-Recording to get real screenshots — rejected,
  can't be done non-interactively from this session; would need the user
  to grant it in System Settings themselves. Worth revisiting if a future
  session runs with those permissions already granted — `screencapture`/
  `osascript` would work fine alongside the CDP driver, just unverified
  here.
- Leave `.claude/` fully gitignored, keep the skill local-only — rejected,
  defeats the point of a "run this from a clean machine" skill.

**Status:** superseded (partially) by the 2026-08-05 "real screenshots via
CDP" entry below — the "no pixel screenshots either" and "no ... pixel
screenshots" claims above were wrong. `Page.captureScreenshot` renders
Chromium's own compositor output and never touches the OS display buffer,
so it works fine despite the missing Accessibility/Screen-Recording
permissions. Everything else in this entry (raw CDP over Playwright,
DOM-level `.click()`, the `.gitignore` carve-out) still stands.

---

## 2026-08-05 — Correction: real screenshots work fine via CDP after all

**Context:** The entry above concluded "no pixel screenshots" from the
sandbox lacking Accessibility/Screen-Recording permission, and built
`docs/usability-notes.md`'s live-driven pass entirely on `innerText`/
`outerHTML` dumps as a result. That conflated two unrelated things: macOS
OS-level screen capture (`screencapture`, `osascript` UI scripting - both
genuinely blocked, need TCC permissions this session doesn't have) versus
CDP's `Page.captureScreenshot`, which renders the page's own compositor
output and needs neither permission - it's the same mechanism headless
browser testing has always used. Tried it directly: it works, produced a
real, correct PNG of the running app on the first attempt.

**Decision:** Added an `ss [name]` command to `driver.mjs` using
`Page.captureScreenshot`, corrected `SKILL.md`'s Gotchas and description
to stop claiming screenshots are impossible, and left `text`/`dom` in
place for content/state assertions where they're more precise than
eyeballing a pixel. Native OS dialogs (open/save pickers, the
Save/Don't-Save/Cancel prompt) remain genuinely unreachable either way -
those are outside Chromium's page surface entirely, not a permissions
issue - so the "never trigger a real native dialog" gotcha stands
unchanged.

**Alternatives considered:** none - this was a bug (wrong conclusion from
under-testing an assumption), not a design tradeoff.

**Status:** active

---

## 2026-08-05 — Crash-recovery drafts persist via a file (IPC), not `localStorage`

**Context:** Implementing autosave/crash-recovery (the last item from the
usability backlog), the natural first choice was `localStorage` - it's
what every other piece of app state already uses (`settings.ts`). Built
it that way, then tried to verify it actually survives the exact failure
mode it exists for: an abrupt process kill. It didn't. Confirmed via five
separate methods: (1) a bare `localStorage.setItem()` + immediate `quit`
lost the write; (2) waiting up to 15s before killing didn't help; (3) a
brand-new, never-before-used `--user-data-dir` profile showed the same
loss, ruling out "corrupted profile from repeated testing"; (4) killing
via CDP's `Browser.close` (a graceful shutdown request, not a raw
SIGTERM) showed the same loss; (5) meanwhile a plain `fs.writeFile` to
the same `--user-data-dir` reliably survived every kill method tried.
Raw `strings` search on the LevelDB log file did show the written value
physically present on disk in some cases even when a fresh session's
`localStorage.getItem()` read back `null` - so this isn't simple data
loss, it's Chromium's DOM Storage read/commit path not reliably
surfacing recent writes across a process restart in this environment.

**Decision:** The crash-recovery draft (`{filePath, content, timestamp}`)
is persisted via three new IPC calls
(`window.api.saveDraft/loadDraft/clearDraft`) backed by a plain JSON file
at `app.getPath('userData')/draft.json`, written with `fs.writeFile` in
the main process (`ipc.ts`). Once that promise resolves, the data has
been handed to the OS via a real `write()` syscall, which survives the
process dying afterward - unlike `localStorage`'s in-process commit
queue. `Draft`'s type and the three new `IpcChannels` entries
(`DraftSave`/`DraftLoad`/`DraftClear`) live in `shared/types.ts` since
they now cross the IPC boundary; the old `localStorage`-based
`loadDraft`/`saveDraft`/`clearDraft`/`Draft` that briefly lived in
`settings.ts` were removed entirely, not left as a fallback.

**Open question this raises, not resolved here:** every *other* piece of
app state (`settings.ts`'s `Settings`, last-opened folder, show-hidden
flag) still uses `localStorage`, and by the same evidence may not
reliably survive an abrupt kill either - confirmed directly: a
`fileTreeVisible` toggle written and given 15s to settle before a kill
still read back stale after relaunch, on a genuinely clean process
slate, multiple times. Those are lower-stakes than losing unsaved
document content (a UI preference reverting is an annoyance, not data
loss), so this wasn't escalated into the same file-based fix during this
pass - flagging it here so a future session doesn't have to
re-discover it. If it matters enough later, the fix is the same
pattern: move `settings.ts`'s persistence behind IPC to a file.

**Alternatives considered:**
- Keep `localStorage`, just document the limitation - rejected, the
  entire point of a crash-recovery feature is surviving a crash; a
  crash-recovery feature that doesn't survive the crash doesn't do
  anything a normal "did you forget to save" nag couldn't already do.
- Investigate *why* Chromium's DOM Storage isn't committing reliably in
  this specific environment and fix that instead - considered, but
  underlying Chromium storage-service internals aren't something this
  app can control or patch around; a file via IPC sidesteps the question
  entirely and is the more robust choice for this kind of data anyway.

**Status:** superseded by the 2026-12-08 upstream-merge entry below. Our
`draft.json` implementation was replaced by upstream's
`src/main/recovery.ts`, which reaches the same conclusion independently
(one file per window under `userData/recovery/`, written aside and
renamed over the old copy). The `localStorage` durability finding above
still stands and still applies to `settings.ts`.

---

## 2026-12-08 — Merge upstream 0.1.11: upstream wins where both sides built the same feature

**Context:** This branch forked from `shakedzy/markdown-editor` at
`dd9f732` (2026-07-23). Upstream then shipped 0.1.10 and 0.1.11
(`af6176e`, `3f68782`, `4edfd33`): a Files panel, crash recovery,
auto-save, file watching, lint, Vim mode, e2e tests and more. Several of
these duplicate what this branch built during the 2026-08-05 usability
pass. A trial merge conflicted in 15 files (52 hunks), and both sides
had used the version numbers 0.1.10 and 0.1.11.

**Decision:** Merged `origin/main` into `usability-initiative-pass`
(rather than rebasing). Where both sides built the same feature,
upstream's version was kept and ours removed:

- Folder browser: our `FileTree.tsx` and folder IPC were removed in
  favor of upstream's `FilesPanel.tsx`, which already has full ARIA tree
  semantics with arrow/Home/End navigation, live updates, and Open
  Recent. Our `Cmd/Ctrl+Shift+E` toggle also collided with upstream's
  Export to PDF; upstream's toggle is `Cmd/Ctrl+Shift+F`.
- Crash recovery: our `draft.json` was replaced by upstream's
  `recovery.ts` (see the superseded entry above).
- The Save/Don't Save/Cancel prompt before replacing a document,
  open/save error reporting (upstream shows in-app banners instead of
  our native error boxes), and the "Show Welcome on Launch" menu item.
- Proportional split-view scroll sync, replaced by upstream's
  block-anchored `useScrollSync`.

Kept from this branch, ported onto upstream's code, because upstream has
no equivalent: shortcut hints in toolbar tooltips (now via upstream's
`shortcut()` helper, so macOS shows ⌘), dialog focus traps and
`aria-labelledby`, the TOC's `aria-current` heading, the
keyboard-operable divider and its grip, the single `button.active`
style, the preview's 40px left padding, the GH Ext hint banner, and the
removal of the unused `Tooltip.tsx`.

Dropped with no replacement: remembering the layout across launches
(TOC visible, active tab, File Tree visible, last view mode), reopening
the last folder on launch, and the File Tree's show-hidden-files toggle.
Our layout memory worked by writing the current view into
`settings.defaultView` on every toggle. Upstream now syncs settings
across windows (`onSettingsSaved`), so porting it as-is would let one
window's toggles rewrite the Settings dialog's default and spread to
every other open window. It needs its own design: keep "last layout"
apart from "default view", and decide whether it is per-window or
global.

Versions: `package.json` is 0.1.11 on both sides, so it merged cleanly.
The `v0.1.10`/`v0.1.11` tags point at upstream's commits; this branch's
own "Bump version" commits to those numbers remain in its history only.
The next version bump here should be 0.1.12 or higher.

**Alternatives considered:**
- Rebase this branch onto upstream — rejected: the branch is already
  pushed to `fork`, so a rebase rewrites published history, and most of
  its 11 commits would conflict one by one against the same rewritten
  files.
- Keep our implementations alongside or instead of upstream's —
  rejected: two folder sidebars and two recovery systems make no sense,
  and upstream's versions do more and have e2e tests.

**Status:** active
