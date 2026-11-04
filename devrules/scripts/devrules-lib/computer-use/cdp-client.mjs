// Minimal Chrome DevTools Protocol client over the runtime's built-in WebSocket.
// It speaks to one page target per connection; the managed browser owns targets.

import { ComputerUseError, fail } from './contract.mjs';

export async function cdpHttp(endpoint, pathname, { method = 'GET', timeoutMs = 5_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(pathname, endpoint), { method, signal: controller.signal });
    if (!response.ok) fail('cdp-http', `DevTools HTTP ${method} ${pathname} returned ${response.status}`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch (error) {
    if (error?.name === 'AbortError') fail('cdp-timeout', `DevTools HTTP ${pathname} timed out`);
    if (error?.code) throw error;
    fail('cdp-unreachable', `DevTools endpoint is unreachable: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
  }
}

export class CdpConnection {
  static async connect(webSocketUrl, { timeoutMs = 5_000 } = {}) {
    if (typeof WebSocket !== 'function') fail('runtime-unsupported', 'Node.js 22 or newer with global WebSocket is required');
    const socket = new WebSocket(webSocketUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevTools WebSocket connection timed out')), timeoutMs);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('DevTools WebSocket connection failed')); }, { once: true });
    }).catch((error) => fail('cdp-unreachable', error.message));
    return new CdpConnection(socket);
  }

  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    socket.addEventListener('message', (event) => this.#onMessage(event.data));
    socket.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('DevTools connection closed'));
      this.pending.clear();
    });
  }

  #onMessage(raw) {
    const message = JSON.parse(String(raw));
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(Object.assign(new Error(message.error.message), { cdpCode: message.error.code }));
      else resolve(message.result);
      return;
    }
    if (message.method) for (const listener of this.listeners) listener(message);
  }

  send(method, params = {}, { timeoutMs = 30_000 } = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ComputerUseError('cdp-timeout', `DevTools ${method} timed out; the page or host may be overloaded`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  waitForEvent(method, timeoutMs) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.listeners.delete(listener); resolve(null); }, timeoutMs);
      const listener = (message) => {
        if (message.method !== method) return;
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(message.params);
      };
      this.listeners.add(listener);
    });
  }

  async evaluate(expression, { awaitPromise = true, timeoutMs = 30_000 } = {}) {
    const result = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, userGesture: true,
    }, { timeoutMs });
    if (result.exceptionDetails) {
      const description = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      fail('page-script-error', String(description || 'page script failed').split('\n')[0]);
    }
    return result.result?.value;
  }

  close() {
    try { this.socket.close(); } catch { /* already closed */ }
  }
}
