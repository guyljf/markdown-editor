---
name: run-mditor
description: Build, launch, and drive the MDitor Electron desktop app (markdown editor) - for running it, starting it, taking a real pixel screenshot (via CDP, works even with no OS screen-capture permission), inspecting its UI, checking toolbar tooltips, or testing a change actually works. Use whenever asked to run/start/screenshot/test-drive MDitor, verify a fix in the running app, or audit its visual design.
---

MDitor is an Electron + React + CodeMirror desktop markdown editor
(see `CLAUDE.md` at repo root for architecture). It's driven here over
the Chrome DevTools Protocol (CDP) via
`.claude/skills/run-mditor/driver.mjs` - a dependency-free Node script,
**not** Playwright. All paths below are relative to the repo root.

## Prerequisites

Node 22+ (for built-in `fetch`/`WebSocket`) and the project's own
`node_modules` already installed (`npm install`). Nothing else - no
`apt-get`, no browser download. Verified against Node v24.11.1.

## Build

Not a separate step - `driver.mjs`'s `launch` command runs it for you
(`tsc -p tsconfig.main.json` + `npm run build:preload`) every time, so
main/preload are never stale. If you want to do it by hand instead:

```bash
npx tsc -p tsconfig.main.json && npm run build:preload
```

## Run (agent path)

```bash
printf 'launch\ntext\ntitles\nquit\n' | node .claude/skills/run-mditor/driver.mjs
```

That's the exact command this skill was verified with. Commands are
read from stdin, one per line, and always run in strict order (queued
internally) even when piped in a single burst - no tmux required. Use
tmux + `send-keys`/`capture-pane` instead if you want a true back-and-forth
session and have tmux installed (not verified in this environment - it
wasn't installed).

### Commands

| command | what it does |
|---|---|
| `launch` | build main/preload, start Vite + Electron (with CDP on :9222), connect, wait for the toolbar to actually mount |
| `ss [name]` | real PNG screenshot via `Page.captureScreenshot` → `$SCREENSHOT_DIR/<name>.png` (default dir `/tmp/mditor-shots`) |
| `text [css-sel]` | print `innerText` of a selector (default: `document.body`) |
| `dom [css-sel]` | print `outerHTML` of a selector, truncated to 4000 chars |
| `titles [css-sel]` | print `{text, title}` for every match (default: `.toolbar button`) - the tooltip/discoverability check |
| `click <css-sel>` | `.click()` via DOM, not OS coordinates |
| `click-text <text>` | click the first button/link/`[role=button]` whose text matches |
| `key <key>` | dispatch a synthetic `keydown`+`keyup` for `document`-level listeners (won't reach CodeMirror's own keymaps) |
| `eval <js>` | `Runtime.evaluate` the expression, print the JSON result |
| `reload` | `location.reload()` and reconnect (reload invalidates the CDP execution context) |
| `quit` | kill Electron + Vite, close the socket |
| `help` | list commands |

Example - confirm the welcome doc's Find/Replace line and every toolbar
tooltip in one pass:

```bash
printf 'launch\ntext .workspace-preview\ntitles\nquit\n' | node .claude/skills/run-mditor/driver.mjs
```

## Run (human path)

```bash
npm run dev
```

Opens a real window; useless for an agent (nothing to pipe output
into). Ctrl-C to quit.

## Gotchas

- **`quit` kills a process group, not just the direct child - this
  matters.** `node_modules/.bin/vite` and `.bin/electron` are themselves
  wrapper scripts that spawn the real binary as a child *of that child*.
  An earlier version of this driver called `.kill()` on the direct
  handle only, printed "stopped.", and left the actual Electron.app
  process running as an orphan - confirmed via `ps aux` after a
  "clean" quit. Fixed by spawning both with `detached: true` and killing
  the whole group via `process.kill(-pid, 'SIGTERM')`. If you ever
  modify `launch`/`quit`, re-verify with `ps aux | grep -E
  "vite|dist-main/main/main.js"` after a `quit` - a silent "stopped."
  is not proof nothing is still running.
- **No *OS-level* screen access in this sandbox - but real screenshots
  still work.** The shell driving this has neither the macOS
  Accessibility permission (`osascript` System-Events UI scripting
  fails: `"osascript is not allowed assistive access"`) nor Screen
  Recording (`screencapture` fails: `"could not create image from
  display"`), and neither can be granted non-interactively. An earlier
  version of this skill wrongly concluded from that there were *no*
  screenshots available at all and used `text`/`dom` DOM dumps as a
  substitute. That was wrong: CDP's `Page.captureScreenshot` (the `ss`
  command) renders Chromium's own compositor output directly - the same
  mechanism headless browser testing uses - and never touches the OS
  display buffer, so it's completely unaffected by the missing
  permissions. Use `ss` for anything visual (layout, spacing, color,
  contrast); `text`/`dom` remain useful for content/state assertions
  where reading the DOM is more precise than eyeballing a pixel.
- **Each `launch` gets a fresh, empty profile** (a temp
  `--user-data-dir`), so every session starts from default settings, the
  welcome document, and no recovery copies. Set `MDITOR_USER_DATA_DIR` to
  reuse a profile across sessions on purpose. Before the 2026-12-08
  upstream merge the driver used the shared dev profile; with upstream's
  crash recovery that leaked unsaved test documents into the next session
  (and into the user's own `npm run dev`).
- **`playwright-core` installs now** (it is an upstream devDependency for
  `npm run test:e2e`). It used to 401 on the old npm registry, which is why
  this driver talks raw CDP instead of `_electron`; the driver still works
  and needs no dependencies.
- **Never trigger a real native dialog through this driver.** Clicking
  New/Open/Open Folder/Save (with no file yet)/Save As, or calling
  `window.api.openFile()` / `openFolder()` / `saveFileAs()` /
  `confirmDiscard()` via `eval`, pops a real native macOS dialog
  (open/save picker, or the Save/Don't Save/Cancel prompt). Unlike the
  app's own window, native OS dialogs are *not* part of Chromium's page
  surface, so neither `ss` nor `eval`/DOM queries can see or click them -
  the **only** way to clear one is `quit`, which kills the whole
  Electron process out from under it. Save and open failures no longer
  use native error boxes (since the 2026-12-08 upstream merge): main
  throws, and the renderer shows an in-app banner (`.banner`), which
  `ss`/`text` can see. `window.api.saveFile` only accepts the path of
  the window's own document and rejects anything else without a dialog.
- **`window.api` can't be stubbed/spied from the page.**
  `contextBridge`-exposed objects reject property reassignment from
  the renderer silently (no throw, the write just doesn't stick) -
  confirmed via `window.api.confirmDiscard = fn; window.api
  .confirmDiscard.toString()` still showing the original source. You
  cannot intercept an IPC call this way; you can only observe its
  return value or side effects.
- **`npm run dev`'s `concurrently -k` cross-kills.** If you `pkill` the
  Electron process by pattern while Vite is still running under
  `concurrently`, the `-k` (kill-others) flag silently kills Vite too -
  the next Electron launch then hangs on `ERR_CONNECTION_REFUSED`
  because nothing is serving `:5173` anymore. That's why the driver
  launches Vite and Electron as two independent child processes it
  holds direct handles to, instead of shelling out to `npm run dev`.
- **`click-text`/`click` toggle state - don't assume the "off" starting
  point.** Within one profile, settings such as GH Ext on by default and
  the default view persist via `localStorage` (panel visibility no longer
  does since the 2026-12-08 upstream merge). Each `launch` starts from a
  fresh profile unless `MDITOR_USER_DATA_DIR` is set. Toggling one with `click-text` when you
  don't actually know its current value can leave it in either state -
  chased two "real bugs" (an inactive-looking `Files` toggle, an
  inconsistent theme) through several rounds before realizing both were
  just this: the click landed on the opposite transition than assumed.
  When a check depends on precise state, set it explicitly via `eval`
  (`localStorage` read-modify-write + `reload`) instead of toggling blind,
  and confirm with `getComputedStyle`/`className` - not just a screenshot
  read at a glance.
- **`.focus()` + `dispatchEvent()` across *separate* `eval` calls is
  unreliable in this headless-launched window - fold multi-step keyboard
  interactions into ONE `eval`.** Splitting `el.focus()` into one command
  and a later `dispatchEvent(new KeyboardEvent(...))` into another
  (even with `eval sleep` commands between them) intermittently lost
  `document.activeElement` entirely between calls - `document.body`
  became the active element, unrelated DOM state looked like it had
  reset. Same sequence folded into a single `eval` with internal
  `await new Promise(r => setTimeout(r, ms))` delays between steps
  was reliable every time. Chased what looked like a real keyboard-nav
  bug through several rounds before landing on this - not a bug, a
  round-trip artifact (this window never gets real OS-level foreground
  focus, launched as it is). Also: this driver's commands are read
  **one per line** - a multi-line JS body in a heredoc gets split into
  several bogus commands. Write the whole `eval` expression on one line
  (semicolons instead of newlines).
- **The CDP page target exists before React has mounted anything.**
  Electron has no "page finished rendering" signal over CDP - connecting
  right after the endpoint comes up can see a body with 0-100 chars
  (still loading). `launch` polls for `document.querySelector('.toolbar')`
  (up to ~9s) before reporting ready; don't skip that if you rewrite this.
- **Testing the *production* build doesn't work by just running
  Electron directly.** `main.ts`'s `isDev` is `NODE_ENV ===
  'development' || !app.isPackaged` - and `app.isPackaged` is `false`
  for *any* unpackaged run (`electron dist-main/main/main.js`,
  regardless of `NODE_ENV`). It will always load the Vite dev server at
  `:5173`, never the built `dist-renderer/` files. To actually exercise
  the built output, run `npm run pack` (electron-builder `--dir`) and
  launch the resulting app bundle instead - not exercised by this
  driver.

## Troubleshooting

- **`launched. title = "" | body chars = 0` with a WARNING**: the
  toolbar never mounted in ~9s. Check that Vite came up first (`vite
  ready.` should print before `starting electron`) - if Electron's CDP
  endpoint answers but the page is blank, Vite likely died mid-launch
  (see the `concurrently -k` gotcha above) or a real JS error is
  breaking the render - use `eval` against
  `document.body.innerHTML.length` and check for console errors via
  `Runtime.consoleAPICalled` if you extend the driver.
- **`ERROR: not connected - run "launch" first`**: ran a command before
  `launch` completed, or after `quit`. Piped-batch mode queues commands
  in order, so this usually means `launch` itself threw - scroll up for
  its error.
- **Port already in use / `launch` hangs on "starting vite"**: a
  previous driver session didn't get a clean `quit` (e.g. you killed
  the whole pipe with Ctrl-C). `pkill -f "node_modules/.bin/vite"` and
  `pkill -f "dist-main/main/main.js"` before relaunching.
