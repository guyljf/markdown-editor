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

**Status:** active
