#!/usr/bin/env node
// REPL driver for MDitor (Electron desktop app). Talks to the running
// renderer over the Chrome DevTools Protocol (CDP) using Node's built-in
// `fetch` and `WebSocket` (Node 22+) — no external packages.
//
// Why not Playwright/`_electron`? This project's npm registry is a
// private Artifactory proxy that 401s on packages not already in
// node_modules (`playwright-core` included) - it can't be installed
// on demand. CDP needs nothing but Electron's own
// `--remote-debugging-port` flag, which is already free.
//
// Why not screenshots / OS-level clicking? On macOS this driver's
// controlling shell typically lacks the Accessibity and Screen Recording
// TCC permissions (osascript System Events UI scripting and
// `screencapture` both fail with permission errors, and they can't be
// granted non-interactively). So this driver never touches the screen —
// every "observe" is a DOM read (`text`/`dom`) and every "interact" is a
// DOM `.click()` via `Runtime.evaluate`, never OS-level coordinates.
// If your environment *does* have those permissions, `screencapture` and
// `osascript` work fine alongside this driver — just not verified here.
//
// Commands are read from stdin, one per line, and run strictly in order
// (queued) even if they arrive all at once via a pipe - see "queue" below.
// Wrap in tmux for a true interactive back-and-forth session if you have
// it; a plain pipe (`printf '...' | node driver.mjs`) works too and is
// what this skill was verified with.
//
// !! Never `click`/`click-text` your way into New/Open/Open Folder/Save
// (without a path)/Save As, and never call window.api.openFile /
// openFolder / saveFileAs / confirmDiscard directly. Each of those shows
// a REAL native OS dialog (open/save picker, or the Save/Don't
// Save/Cancel prompt). This driver cannot see or dismiss native dialogs
// (no screen, no accessibility) - the only way to clear one is `quit`,
// which kills the whole Electron process out from under it. See
// SKILL.md Gotchas for what IS safe to test around these paths.

import { spawn } from 'node:child_process';
import * as readline from 'node:readline';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

const APP_DIR = path.resolve(import.meta.dirname, '../../..');
const VITE_PORT = 5173;
const CDP_PORT = 9222;
const SHOT_DIR = process.env.SCREENSHOT_DIR || '/tmp/mditor-shots';

let viteProc = null;
let electronProc = null;
let ws = null;
let nextId = 1;
const pending = new Map();

function log(...args) {
  console.log(...args);
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: APP_DIR, stdio: 'inherit' });
    p.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`)),
    );
  });
}

async function connectCdp() {
  const list = await (await fetch(`http://localhost:${CDP_PORT}/json/list`)).json();
  const target = list.find((t) => t.type === 'page');
  if (!target) throw new Error('no page target on CDP endpoint - is the window loaded?');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const data = JSON.parse(ev.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(JSON.stringify(data.error)));
      else resolve(data.result);
    }
  });
}

function cdpSend(method, params = {}) {
  if (!ws) throw new Error('not connected - run "launch" first');
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await cdpSend('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ?? JSON.stringify(result.exceptionDetails),
    );
  }
  return result.result;
}

const COMMANDS = {
  async launch() {
    if (electronProc) return log('already launched - "quit" first to relaunch');

    log('building main + preload...');
    await run('npx', ['tsc', '-p', 'tsconfig.main.json']);
    await run('npm', ['run', 'build:preload']);

    log('starting vite dev server...');
    // detached: true so each gets its own process group - `.bin/vite` and
    // `.bin/electron` are themselves wrapper scripts that spawn the real
    // binary as a CHILD of the child. Killing just the direct handle
    // leaves that grandchild (the actual Electron.app process!) running as
    // an orphan - confirmed by `ps aux` after a naive `.kill()`. `quit`
    // below kills the whole group via the negative PID instead.
    viteProc = spawn(path.join(APP_DIR, 'node_modules/.bin/vite'), [], {
      cwd: APP_DIR,
      stdio: 'ignore',
      detached: true,
    });
    if (!(await waitForHttp(`http://localhost:${VITE_PORT}/`))) {
      throw new Error('vite dev server never came up on :5173');
    }
    log('vite ready.');

    // A fresh profile per launch (like e2e/harness.mjs), unless
    // MDITOR_USER_DATA_DIR names one. The shared dev profile would carry
    // settings and crash-recovery copies of unsaved test documents from one
    // session into the next, and into the user's own `npm run dev`.
    const userDataDir =
      process.env.MDITOR_USER_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'mditor-driver-'));
    log('starting electron (--remote-debugging-port=' + CDP_PORT + ', profile ' + userDataDir + ')...');
    electronProc = spawn(
      path.join(APP_DIR, 'node_modules/.bin/electron'),
      [`--remote-debugging-port=${CDP_PORT}`, 'dist-main/main/main.js', `--user-data-dir=${userDataDir}`],
      {
        cwd: APP_DIR,
        stdio: 'ignore',
        detached: true,
        env: { ...process.env, NODE_ENV: 'development' },
      },
    );
    if (!(await waitForHttp(`http://localhost:${CDP_PORT}/json/list`))) {
      throw new Error('electron CDP endpoint never came up');
    }
    await connectCdp();

    // Electron has no clean "page finished rendering" signal over CDP - the
    // page target exists as soon as navigation starts, well before React
    // has mounted anything. Poll for the toolbar (always present once
    // App.tsx renders) instead of trusting the CDP endpoint being up.
    let bodyLen = 0;
    for (let i = 0; i < 30; i++) {
      bodyLen = (await evaluate('document.querySelector(".toolbar") ? document.body.innerHTML.length : 0')).value;
      if (bodyLen > 0) break;
      await new Promise((r) => setTimeout(r, 300));
    }

    const title = await evaluate('document.title');
    log('launched. title =', JSON.stringify(title.value), '| body chars =', bodyLen);
    if (bodyLen === 0) {
      log('WARNING: .toolbar never appeared after ~9s - app did not mount. Check electron.log.');
    }
  },

  async eval(expr) {
    const r = await evaluate(expr);
    log(JSON.stringify(r, null, 1));
  },

  async text(sel) {
    const expr = sel
      ? `document.querySelector(${JSON.stringify(sel)})?.innerText ?? '(NOT FOUND)'`
      : 'document.body.innerText';
    log((await evaluate(expr)).value);
  },

  async dom(sel) {
    const expr = `(document.querySelector(${JSON.stringify(sel || 'body')})?.outerHTML ?? '(NOT FOUND)').slice(0, 4000)`;
    log((await evaluate(expr)).value);
  },

  async ss(name) {
    // Real pixel screenshot via CDP's own compositor output
    // (Page.captureScreenshot) - NOT the OS screen. This works even
    // though this sandbox has neither Accessibility nor Screen-Recording
    // permission (macOS `screencapture`/`osascript` fail here) because
    // it never touches the OS display buffer - it's the same mechanism
    // headless browser testing uses. Corrects an earlier wrong assumption
    // in this skill that no screenshots were possible at all here.
    await cdpSend('Page.enable');
    const shot = await cdpSend('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const file = path.join(SHOT_DIR, (name || `ss-${nextId}`) + '.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    log('screenshot:', file);
  },

  async 'click-text'(text) {
    const expr = `(() => {
      const els = [...document.querySelectorAll('button, a, [role="button"]')];
      const el = els.find(e => e.textContent?.trim() === ${JSON.stringify(text)})
              ?? els.find(e => e.textContent?.includes(${JSON.stringify(text)}));
      if (!el) return 'NOT_FOUND';
      el.click();
      return 'OK: ' + el.tagName;
    })()`;
    log((await evaluate(expr)).value);
  },

  async click(sel) {
    const expr = `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return 'NOT_FOUND';
      el.click();
      return 'OK';
    })()`;
    log((await evaluate(expr)).value);
  },

  async titles(sel) {
    // Convenience for tooltip/discoverability checks: dump text+title for
    // every element matching sel (default: all toolbar buttons).
    const expr = `JSON.stringify([...document.querySelectorAll(${JSON.stringify(sel || '.toolbar button')})]
      .map(b => ({ text: b.textContent.trim().slice(0, 24), title: b.title })))`;
    log((await evaluate(expr)).value);
  },

  async key(k) {
    // Dispatches a synthetic keydown+keyup with the given `key` value on
    // document. Works for global `window.addEventListener('keydown', ...)`
    // listeners (e.g. this app's "?" shortcuts-dialog opener) since those
    // read plain DOM KeyboardEvents, not React's synthetic event system.
    // Won't reach CodeMirror's own keymaps (those need real Input-domain
    // events) - fine for menu/dialog shortcuts, not for editor keybindings.
    const expr = `(() => {
      const opts = { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true };
      document.dispatchEvent(new KeyboardEvent('keydown', opts));
      document.dispatchEvent(new KeyboardEvent('keyup', opts));
      return 'dispatched';
    })()`;
    log((await evaluate(expr)).value);
  },

  async reload() {
    await evaluate('location.reload()');
    await new Promise((r) => setTimeout(r, 1000));
    await connectCdp(); // reload invalidates the old execution context
    log('reloaded.');
  },

  async quit() {
    if (!electronProc && !viteProc && !ws) return; // already stopped - avoid double "stopped."
    try {
      ws?.close();
    } catch {
      // already closed
    }
    ws = null;
    // Kill the whole process group (negative PID), not just the direct
    // child - see the `detached: true` comment in `launch`. Falls back to
    // a plain .kill() if the group signal fails for some reason.
    for (const proc of [electronProc, viteProc]) {
      if (!proc) continue;
      try {
        process.kill(-proc.pid, 'SIGTERM');
      } catch {
        try {
          proc.kill();
        } catch {
          // already dead
        }
      }
    }
    electronProc = null;
    viteProc = null;
    log('stopped.');
  },

  help() {
    log('commands:', Object.keys(COMMANDS).join(', '));
  },
};

// Queue lines so they run strictly in order even when piped in a burst
// (readline emits 'line' as fast as it parses newlines, regardless of
// whether the previous command's promise has resolved yet).
let queue = Promise.resolve();
const stdin = fs.createReadStream(null, { fd: fs.openSync('/dev/stdin', 'r') });
const rl = readline.createInterface({ input: stdin, output: process.stdout });

rl.on('line', (line) => {
  queue = queue.then(async () => {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    if (!cmd) return;
    const fn = COMMANDS[cmd];
    if (!fn) return log('unknown:', cmd, '- try: help');
    try {
      await fn(rest.join(' '));
    } catch (e) {
      log('ERROR:', e.message);
    }
  });
});

rl.on('close', () => {
  queue = queue.then(async () => {
    await COMMANDS.quit();
    process.exit(0);
  });
});

log('MDitor driver - "help" for commands, "launch" to start');
