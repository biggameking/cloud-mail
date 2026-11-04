// Managed browser control through Chrome DevTools Protocol.
// Default lane: a dedicated DevRules Chrome profile, so the user's everyday
// browser, tabs, and cookies are never enumerated or driven. An explicit
// `cdpUrl` attaches to an already-debuggable browser and then only operates
// tabs this kernel opened.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CdpConnection, cdpHttp } from './cdp-client.mjs';
import { PAGE_SCRIPTS, pageCall } from './browser-page-scripts.mjs';
import { LIMITS, boundedInteger, fail, okResult, requiredString } from './contract.mjs';

const EXECUTABLE_CANDIDATES = Object.freeze({
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
});

const KEY_DEFINITIONS = Object.freeze({
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
});
const MODIFIER_BITS = Object.freeze({ Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Cmd: 4, Command: 4, Shift: 8 });

function stateRoot(env) {
  const base = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'devrules', 'computer-use', 'browser');
}

function profileName(value) {
  const name = value || 'default';
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) fail('invalid-argument', 'profile must be lowercase letters, digits, and dashes');
  return name;
}

export function resolveBrowserExecutable(env = process.env, platform = process.platform) {
  if (env.DEVRULES_BROWSER_EXECUTABLE) return existsSync(env.DEVRULES_BROWSER_EXECUTABLE) ? env.DEVRULES_BROWSER_EXECUTABLE : null;
  return (EXECUTABLE_CANDIDATES[platform] || []).find((candidate) => existsSync(candidate)) || null;
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temporary, file);
}

async function reachable(endpoint) {
  try { return Boolean(await cdpHttp(endpoint, '/json/version', { timeoutMs: 1_500 })); } catch { return false; }
}

async function waitForDevToolsPort(userDataDir, timeoutMs) {
  const file = path.join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    const port = Number(text.split('\n')[0]);
    if (Number.isInteger(port) && port > 0) return port;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  fail('browser-launch-timeout', 'The managed browser did not expose a DevTools port in time');
}

export class ManagedBrowser {
  constructor({ env = process.env, profile, headless = false, cdpUrl = '' } = {}) {
    this.env = env;
    this.profile = profileName(profile);
    this.headless = Boolean(headless);
    this.cdpUrl = cdpUrl;
    this.dir = path.join(stateRoot(env), this.profile);
    this.sessionFile = path.join(this.dir, 'session.json');
  }

  async session() {
    return (await readJson(this.sessionFile)) || { ownedTargets: [] };
  }

  async saveSession(update) {
    const next = { ...(await this.session()), ...update };
    await writeJson(this.sessionFile, next);
    return next;
  }

  async endpoint({ launch = true } = {}) {
    if (this.cdpUrl) {
      if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\/?$/.test(this.cdpUrl)) {
        fail('invalid-argument', 'cdpUrl must be a loopback http://127.0.0.1:<port> DevTools endpoint');
      }
      if (!(await reachable(this.cdpUrl))) fail('cdp-unreachable', 'The explicit DevTools endpoint is not reachable');
      return { endpoint: this.cdpUrl, mode: 'attached' };
    }
    const session = await this.session();
    if (session.port) {
      const endpoint = `http://127.0.0.1:${session.port}`;
      if (await reachable(endpoint)) return { endpoint, mode: 'managed' };
    }
    if (!launch) return null;
    return { endpoint: await this.#launch(), mode: 'managed' };
  }

  async #launch() {
    const executable = resolveBrowserExecutable(this.env);
    if (!executable) fail('browser-not-found', 'No Chrome/Chromium/Edge executable found; set DEVRULES_BROWSER_EXECUTABLE');
    const userDataDir = path.join(this.dir, 'user-data');
    await fs.mkdir(userDataDir, { recursive: true, mode: 0o700 });
    await fs.rm(path.join(userDataDir, 'DevToolsActivePort'), { force: true });
    const args = [
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      // Never touch the login Keychain: a Safe Storage prompt would block the
      // browser process invisibly (and repeatedly) under automation.
      '--use-mock-keychain',
      '--password-store=basic',
      ...(this.headless ? ['--headless=new', '--window-size=1366,900'] : []),
      'about:blank',
    ];
    const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    const port = await waitForDevToolsPort(userDataDir, 20_000);
    await this.saveSession({ port, pid: child.pid, headless: this.headless, executable: path.basename(executable), ownedTargets: [], activeTargetId: null });
    return `http://127.0.0.1:${port}`;
  }

  async pages(endpoint, mode) {
    const targets = (await cdpHttp(endpoint, '/json/list')) || [];
    const session = await this.session();
    return targets.filter((target) => target.type === 'page'
      && (mode === 'managed' || session.ownedTargets.includes(target.id)));
  }

  async activePage({ create = true } = {}) {
    const { endpoint, mode } = await this.endpoint();
    const pages = await this.pages(endpoint, mode);
    const session = await this.session();
    let page = pages.find((entry) => entry.id === session.activeTargetId) || pages[0];
    if (!page) {
      if (!create) fail('no-page', 'No task-owned browser tab is open');
      page = await this.newTab(endpoint, 'about:blank');
    }
    if (page.id !== session.activeTargetId) await this.saveSession({ activeTargetId: page.id });
    return { endpoint, mode, page };
  }

  async newTab(endpoint, url) {
    const target = await cdpHttp(endpoint, `/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    const session = await this.session();
    await this.saveSession({ activeTargetId: target.id, ownedTargets: [...new Set([...session.ownedTargets, target.id])] });
    return target;
  }

  async connect() {
    const context = await this.activePage();
    const connection = await CdpConnection.connect(context.page.webSocketDebuggerUrl);
    return { ...context, connection };
  }
}

async function withPage(browser, action) {
  const context = await browser.connect();
  try {
    return await action(context.connection, context);
  } finally {
    context.connection.close();
  }
}

async function settle(connection, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const readyState = await connection.evaluate(pageCall(PAGE_SCRIPTS.settleFrames), { timeoutMs: 2_000 });
      if (readyState === 'complete' || readyState === 'interactive') return;
    } catch { /* execution context replaced by navigation */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function pageSummary(connection) {
  return connection.evaluate('({ url: location.href, title: document.title })');
}

async function snapshot(connection, options = {}) {
  return connection.evaluate(pageCall(PAGE_SCRIPTS.snapshotPage, {
    maxElements: boundedInteger(options.maxElements, { name: 'maxElements', min: 1, max: LIMITS.maxSnapshotElements, fallback: LIMITS.defaultSnapshotElements }),
    includeText: options.includeText === true,
    textChars: boundedInteger(options.textChars, { name: 'textChars', min: 100, max: LIMITS.maxTextChars, fallback: LIMITS.defaultTextChars }),
  }));
}

async function resolvePoint(connection, ref) {
  requiredString(ref, 'ref', 16);
  const target = await connection.evaluate(pageCall(PAGE_SCRIPTS.resolveTarget, { ref }));
  if (target.error) fail(target.error, `Element ${ref} cannot be used (${target.error}); take a new snapshot`);
  if (target.disabled) fail('disabled', `Element ${ref} is disabled`);
  if (target.occludedBy) fail('occluded', `Element ${ref} is covered by ${target.occludedBy}`, { occludedBy: target.occludedBy });
  return target;
}

async function mouseClick(connection, x, y, { button = 'left', clickCount = 1 } = {}) {
  await connection.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (let count = 1; count <= clickCount; count += 1) {
    await connection.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: count });
    await connection.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: count });
  }
}

function keyEvent(combo) {
  const parts = requiredString(combo, 'key', 64).split('+').map((part) => part.trim()).filter(Boolean);
  const keyName = parts.pop();
  let modifiers = 0;
  for (const part of parts) {
    const bit = MODIFIER_BITS[part[0].toUpperCase() + part.slice(1).toLowerCase()];
    if (!bit) fail('invalid-argument', `Unknown modifier: ${part}`);
    modifiers |= bit;
  }
  const known = KEY_DEFINITIONS[keyName];
  if (known) return { key: known.key || keyName, code: known.code, windowsVirtualKeyCode: known.keyCode, text: modifiers ? undefined : known.text, modifiers };
  if ([...keyName].length !== 1) fail('invalid-argument', `Unknown key: ${keyName}`);
  const upper = keyName.toUpperCase();
  const code = /[A-Z]/.test(upper) ? `Key${upper}` : /[0-9]/.test(keyName) ? `Digit${keyName}` : undefined;
  return { key: keyName, code, windowsVirtualKeyCode: upper.charCodeAt(0), text: modifiers & ~MODIFIER_BITS.Shift ? undefined : keyName, modifiers };
}

async function pressKey(connection, combo) {
  const event = keyEvent(combo);
  await connection.send('Input.dispatchKeyEvent', { type: event.text ? 'keyDown' : 'rawKeyDown', ...event });
  await connection.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event, text: undefined });
}

async function navigate(connection, url) {
  const parsed = new URL(requiredString(url, 'url', 4_096));
  if (!['http:', 'https:', 'about:', 'file:'].includes(parsed.protocol)) fail('invalid-argument', `Unsupported URL scheme: ${parsed.protocol}`);
  await connection.send('Page.enable');
  const loaded = connection.waitForEvent('Page.loadEventFired', LIMITS.navigationTimeoutMs);
  const result = await connection.send('Page.navigate', { url: parsed.href });
  if (result.errorText) fail('navigation-failed', `Navigation failed: ${result.errorText}`);
  await loaded;
  await settle(connection, 2_000);
}

async function afterAction(connection, options) {
  await settle(connection);
  const summary = await pageSummary(connection);
  return options.snapshot ? { ...summary, snapshot: await snapshot(connection, options) } : summary;
}

export async function waitForCondition(connection, { ms, text, url, timeoutMs }) {
  if (ms !== undefined) {
    await new Promise((resolve) => setTimeout(resolve, boundedInteger(ms, { name: 'ms', min: 0, max: 60_000, fallback: 0 })));
    return { waited: 'time' };
  }
  const limit = boundedInteger(timeoutMs, { name: 'timeoutMs', min: 100, max: 120_000, fallback: 10_000 });
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const state = await connection.evaluate('({ url: location.href, text: document.body ? document.body.innerText : "" })').catch(() => null);
    if (state && (!text || state.text.includes(text)) && (!url || state.url.includes(url))) return { waited: 'condition', url: state.url };
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  fail('wait-timeout', `Condition was not met within ${limit} ms`);
}

// Operations take plain option objects so the CLI, Pi tools, and the fast goal
// loop share one implementation.
export async function runBrowserOperation(operation, options = {}, { env = process.env } = {}) {
  const browser = new ManagedBrowser({ env, profile: options.profile, headless: options.headless, cdpUrl: options.cdpUrl });
  switch (operation) {
    case 'status': {
      const connected = await browser.endpoint({ launch: false });
      const executable = resolveBrowserExecutable(env);
      const tabs = connected ? await browser.pages(connected.endpoint, connected.mode) : [];
      return okResult(operation, {
        running: Boolean(connected), mode: connected?.mode || null, profile: browser.profile,
        executableFound: Boolean(executable), tabCount: tabs.length, profileDir: browser.dir,
      });
    }
    case 'open':
    case 'navigate': {
      if (options.newTab) {
        const { endpoint } = await browser.endpoint();
        await browser.newTab(endpoint, 'about:blank');
      }
      return withPage(browser, async (connection) => {
        await navigate(connection, options.url);
        return okResult(operation, await afterAction(connection, options));
      });
    }
    case 'snapshot':
      return withPage(browser, async (connection) => okResult(operation, await snapshot(connection, options)));
    case 'click':
      return withPage(browser, async (connection) => {
        const point = options.ref ? await resolvePoint(connection, options.ref) : {
          x: boundedInteger(options.x, { name: 'x', min: 0, max: 20_000 }),
          y: boundedInteger(options.y, { name: 'y', min: 0, max: 20_000 }),
        };
        if (point.x === undefined || point.y === undefined) fail('invalid-argument', 'click needs ref or x/y');
        await mouseClick(connection, point.x, point.y, {
          button: options.button === 'right' ? 'right' : 'left', clickCount: options.double ? 2 : 1,
        });
        return okResult(operation, await afterAction(connection, options));
      });
    case 'type':
      return withPage(browser, async (connection) => {
        const text = String(options.text ?? '');
        if (text.length > LIMITS.maxTypeChars) fail('invalid-argument', `text exceeds ${LIMITS.maxTypeChars} characters`);
        if (options.ref) {
          const point = await resolvePoint(connection, options.ref);
          await mouseClick(connection, point.x, point.y);
          const prepared = await connection.evaluate(pageCall(PAGE_SCRIPTS.prepareTyping, { ref: options.ref, clear: options.clear !== false }));
          if (prepared.error) fail(prepared.error, `Element ${options.ref} is no longer available`);
        }
        // insertText replaces the selection made by prepareTyping; an empty value deletes it.
        if (text) await connection.send('Input.insertText', { text });
        else if (options.clear !== false && options.ref) await pressKey(connection, 'Backspace');
        if (options.submit) await pressKey(connection, 'Enter');
        return okResult(operation, await afterAction(connection, options));
      });
    case 'select':
      return withPage(browser, async (connection) => {
        requiredString(options.ref, 'ref', 16);
        const result = await connection.evaluate(pageCall(PAGE_SCRIPTS.selectOption, { ref: options.ref, option: requiredString(options.option, 'option', 500) }));
        if (result.error) fail(result.error, `Cannot select "${options.option}" on ${options.ref}`, result.options ? { options: result.options } : {});
        return okResult(operation, { ...result, ...(await afterAction(connection, options)) });
      });
    case 'press':
      return withPage(browser, async (connection) => {
        await pressKey(connection, options.key);
        return okResult(operation, await afterAction(connection, options));
      });
    case 'scroll':
      return withPage(browser, async (connection) => {
        const amount = boundedInteger(options.amount, { name: 'amount', min: 1, max: 20_000, fallback: 600 });
        const deltaY = options.direction === 'up' ? -amount : amount;
        const point = options.ref ? await resolvePoint(connection, options.ref)
          : await connection.evaluate('({ x: innerWidth / 2, y: innerHeight / 2 })');
        await connection.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: point.x, y: point.y, deltaX: 0, deltaY });
        return okResult(operation, await afterAction(connection, options));
      });
    case 'screenshot':
      return withPage(browser, async (connection) => {
        const params = { format: 'png' };
        if (options.full) {
          const metrics = await connection.send('Page.getLayoutMetrics');
          const size = metrics.cssContentSize || metrics.contentSize;
          Object.assign(params, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: Math.min(size.height, 16_000), scale: 1 } });
        }
        const { data } = await connection.send('Page.captureScreenshot', params);
        const file = options.path ? path.resolve(options.path)
          : path.join(browser.dir, 'screenshots', `${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, Buffer.from(data, 'base64'));
        return okResult(operation, { path: file, ...(await pageSummary(connection)), ...(options.includeData ? { data } : {}) });
      });
    case 'text':
      return withPage(browser, async (connection) => {
        const maxChars = boundedInteger(options.maxChars, { name: 'maxChars', min: 100, max: LIMITS.maxTextChars, fallback: LIMITS.defaultTextChars * 3 });
        const text = await connection.evaluate(`String(document.body ? document.body.innerText : '').slice(0, ${maxChars})`);
        return okResult(operation, { ...(await pageSummary(connection)), text });
      });
    case 'evaluate':
      return withPage(browser, async (connection) => {
        const value = await connection.evaluate(requiredString(options.expression, 'expression', 20_000));
        const serialized = JSON.stringify(value ?? null);
        return okResult(operation, { value: serialized.length > LIMITS.maxTextChars ? `${serialized.slice(0, LIMITS.maxTextChars)}…` : value ?? null });
      });
    case 'back':
    case 'forward':
      return withPage(browser, async (connection) => {
        await connection.evaluate(`history.${operation}()`);
        await new Promise((resolve) => setTimeout(resolve, 150));
        return okResult(operation, await afterAction(connection, options));
      });
    case 'reload':
      return withPage(browser, async (connection) => {
        await connection.send('Page.enable');
        const loaded = connection.waitForEvent('Page.loadEventFired', LIMITS.navigationTimeoutMs);
        await connection.send('Page.reload', {});
        await loaded;
        return okResult(operation, await afterAction(connection, options));
      });
    case 'wait':
      return withPage(browser, async (connection) => okResult(operation, await waitForCondition(connection, options)));
    case 'tabs': {
      const { endpoint, mode } = await browser.endpoint();
      const session = await browser.session();
      const tabs = (await browser.pages(endpoint, mode)).map(({ id, url, title }) => ({ id, url, title, active: id === session.activeTargetId }));
      return okResult(operation, { mode, tabs });
    }
    case 'tab': {
      const { endpoint, mode } = await browser.endpoint();
      const id = requiredString(options.id, 'id', 128);
      if (!(await browser.pages(endpoint, mode)).some((page) => page.id === id)) fail('unknown-tab', `Tab ${id} is not a task-owned tab`);
      await cdpHttp(endpoint, `/json/activate/${id}`);
      await browser.saveSession({ activeTargetId: id });
      return okResult(operation, { active: id });
    }
    case 'close-tab': {
      const { endpoint, mode } = await browser.endpoint();
      const session = await browser.session();
      const id = options.id || session.activeTargetId;
      if (!(await browser.pages(endpoint, mode)).some((page) => page.id === id)) fail('unknown-tab', `Tab ${id} is not a task-owned tab`);
      await cdpHttp(endpoint, `/json/close/${id}`);
      await browser.saveSession({ activeTargetId: null, ownedTargets: session.ownedTargets.filter((entry) => entry !== id) });
      return okResult(operation, { closed: id });
    }
    case 'stop': {
      const connected = await browser.endpoint({ launch: false });
      if (!connected) return okResult(operation, { stopped: false, reason: 'not-running' });
      if (connected.mode === 'attached') {
        const session = await browser.session();
        for (const id of session.ownedTargets) await cdpHttp(connected.endpoint, `/json/close/${id}`).catch(() => null);
        await browser.saveSession({ ownedTargets: [], activeTargetId: null });
        return okResult(operation, { stopped: false, closedOwnedTabs: session.ownedTargets.length });
      }
      const { pid } = await browser.session();
      const version = await cdpHttp(connected.endpoint, '/json/version');
      const connection = await CdpConnection.connect(version.webSocketDebuggerUrl);
      await connection.send('Browser.close').catch(() => null);
      connection.close();
      // Report stopped only after the process has released its profile directory.
      for (const deadline = Date.now() + 10_000; pid && Date.now() < deadline;) {
        try { process.kill(pid, 0); } catch { break; }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await browser.saveSession({ port: null, pid: null, activeTargetId: null, ownedTargets: [] });
      return okResult(operation, { stopped: true });
    }
    default:
      fail('invalid-operation', `Unknown browser operation: ${operation}`);
  }
}

// Structured backend used by the fast goal loop.
export function createBrowserGoalBackend(options = {}, { env = process.env } = {}) {
  const common = { profile: options.profile, headless: options.headless, cdpUrl: options.cdpUrl };
  return {
    kind: 'browser',
    async start() {
      if (options.url) await runBrowserOperation('open', { ...common, url: options.url }, { env });
    },
    async observe() {
      const result = await runBrowserOperation('snapshot', { ...common, includeText: true, textChars: 2_000, maxElements: LIMITS.maxDecisionTargets }, { env });
      return {
        location: result.url,
        title: result.title,
        text: result.text,
        elements: result.elements.filter((element) => !element.disabled).map((element) => ({
          ref: element.ref, role: element.role, kind: element.kind, name: element.name,
          value: element.value, checked: element.checked, expanded: element.expanded, options: element.options,
        })),
      };
    },
    async act(action) {
      if (action.operation === 'CLICK') return runBrowserOperation('click', { ...common, ref: action.ref }, { env });
      if (action.operation === 'TYPE_TEXT') return runBrowserOperation('type', { ...common, ref: action.ref, text: action.text }, { env });
      if (action.operation === 'SELECT') return runBrowserOperation('select', { ...common, ref: action.ref, option: action.option }, { env });
      if (action.operation === 'PRESS_ENTER') return runBrowserOperation('press', { ...common, key: 'Enter' }, { env });
      if (action.operation === 'SCROLL_DOWN' || action.operation === 'SCROLL_UP') {
        return runBrowserOperation('scroll', { ...common, direction: action.operation === 'SCROLL_UP' ? 'up' : 'down' }, { env });
      }
      if (action.operation === 'WAIT') return runBrowserOperation('wait', { ...common, ms: 800 }, { env });
      fail('invalid-operation', `Unsupported goal action: ${action.operation}`);
    },
  };
}
