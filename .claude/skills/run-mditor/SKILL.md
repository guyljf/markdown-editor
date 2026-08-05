---
name: run-mditor
description: Build, launch, and drive the MDitor Electron desktop app (markdown editor) - for running it, starting it, taking a "screenshot" (DOM/text dump - no OS screen access in this sandbox), inspecting its UI, checking toolbar tooltips, or testing a change actually works. Use whenever asked to run/start/screenshot/test-drive MDitor or verify a fix in the running app.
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
- **No screen access in this sandbox.** The shell driving this has
  neither the macOS Accessibility permission (so `osascript`
  System-Events UI scripting fails: `"osascript is not allowed
  assistive access"`) nor Screen Recording (`screencapture` fails:
  `"could not create image from display"`), and neither can be granted
  non-interactively. There is no pixel screenshot here - `text`/`dom`
  are the substitute. If your environment *does* have those
  permissions, plain `screencapture`/`osascript` work fine alongside
  this driver; just not verified in this session.
- **`playwright-core` cannot be installed.** `npm install
  playwright-core` 401s - this project's registry is a private
  Artifactory proxy that only serves packages already vendored. That's
  why the driver talks raw CDP instead of using `_electron`.
- **Never trigger a real native dialog through this driver.** Clicking
  New/Open/Open Folder/Save (with no file yet)/Save As, or calling
  `window.api.openFile()` / `openFolder()` / `saveFileAs()` /
  `confirmDiscard()` via `eval`, pops a real native macOS dialog
  (open/save picker, or the Save/Don't Save/Cancel prompt). This driver
  cannot see or click it - there's no screen access - so the **only**
  way to clear one is `quit`, which kills the whole Electron process
  out from under it. Safe alternative for testing the save-error path:
  call `window.api.saveFile({path, content})` directly with a path
  whose directory doesn't exist - that one has no dialog, just resolves
  to `null` and shows a dismissable-later error box (see below).
- **`window.api` can't be stubbed/spied from the page.**
  `contextBridge`-exposed objects reject property reassignment from
  the renderer silently (no throw, the write just doesn't stick) -
  confirmed via `window.api.confirmDiscard = fn; window.api
  .confirmDiscard.toString()` still showing the original source. You
  cannot intercept an IPC call this way; you can only observe its
  return value or side effects.
- **`dialog.showErrorBox` still needs eventual dismissal.** Triggering
  the save-error path above (bad path → real error alert) is safe to
  *call* but leaves a real, undismissable-by-this-driver alert box
  until you `quit`. Fine to do right before `quit` anyway; don't chain
  more commands after it in the same session.
- **`npm run dev`'s `concurrently -k` cross-kills.** If you `pkill` the
  Electron process by pattern while Vite is still running under
  `concurrently`, the `-k` (kill-others) flag silently kills Vite too -
  the next Electron launch then hangs on `ERR_CONNECTION_REFUSED`
  because nothing is serving `:5173` anymore. That's why the driver
  launches Vite and Electron as two independent child processes it
  holds direct handles to, instead of shelling out to `npm run dev`.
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
