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
