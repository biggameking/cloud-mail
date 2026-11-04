// Public, host-neutral surface of the DevRules computer-use kernel. The CLI, Pi
// tools, and any other Agent adapter call only these functions.

import { runBrowserOperation, createBrowserGoalBackend, resolveBrowserExecutable, ManagedBrowser } from './browser.mjs';
import { runDesktopOperation, createDesktopGoalBackend } from './desktop.mjs';
import { runFastGoal } from './fast-goal.mjs';
import { createJevDecider, jevStatus } from './jev-client.mjs';
import { COMPUTER_USE_SCHEMA_VERSION, errorResult, fail } from './contract.mjs';

export { BROWSER_OPERATIONS, DESKTOP_OPERATIONS, GOAL_OPERATIONS, LIMITS, errorResult } from './contract.mjs';
export { runBrowserOperation, runDesktopOperation };

export async function computerUseStatus({ env = process.env, platform = process.platform } = {}) {
  const connected = await new ManagedBrowser({ env }).endpoint({ launch: false }).catch(() => null);
  let desktop = { supported: platform === 'darwin' };
  if (desktop.supported) {
    try {
      const { accessibility, screenRecording } = await runDesktopOperation('status', {}, { env, platform });
      desktop = { ...desktop, accessibility, screenRecording };
    } catch (error) {
      desktop = { ...desktop, error: errorResult(error, 'status').code };
    }
  }
  return {
    schemaVersion: COMPUTER_USE_SCHEMA_VERSION,
    status: 'ok',
    operation: 'status',
    browser: { executableFound: Boolean(resolveBrowserExecutable(env, platform)), defaultProfileRunning: Boolean(connected) },
    desktop,
    jev: await jevStatus(env),
  };
}

export async function runComputerGoal(options = {}, { env = process.env, platform = process.platform, decide, onStep } = {}) {
  const backend = options.backend === 'desktop'
    ? createDesktopGoalBackend(options, { env, platform })
    : options.backend === 'browser' || options.backend === undefined
      ? createBrowserGoalBackend(options, { env })
      : fail('invalid-argument', 'backend must be browser or desktop');
  const result = await runFastGoal({
    backend,
    decide: decide || createJevDecider({ env, model: options.model }),
    goal: options.goal,
    inputs: options.inputs,
    maxSteps: options.maxSteps,
    allowIrreversible: options.allowIrreversible === true,
    minConfidence: options.minConfidence === undefined ? undefined : Number(options.minConfidence),
    expectText: options.expectText,
    expectLocation: options.expectLocation,
    allowedHosts: options.allowedHosts || [],
    onStep,
    signal: options.signal,
  });
  return { schemaVersion: COMPUTER_USE_SCHEMA_VERSION, operation: 'goal', ...result };
}

// Compact, token-efficient rendering of a browser or desktop snapshot for Agents.
export function formatSnapshot(result) {
  const header = result.app
    ? `${result.app.name} (${result.app.bundleId}) — windows: ${result.windows.map((window) => `${window.ref} "${window.title}"`).join(', ') || 'none'}`
    : `${result.title} — ${result.url} [${result.snapshotId}; scroll ${result.viewport.scrollY}/${result.viewport.scrollHeight}]`;
  const lines = result.elements.map((element) => {
    const parts = [`[${element.ref}]`, element.role, element.name ? `"${element.name}"` : ''];
    if (element.value !== undefined && element.value !== '') parts.push(`value="${element.value}"`);
    if (element.checked !== undefined) parts.push(element.checked ? 'checked' : 'unchecked');
    if (element.expanded !== undefined) parts.push(element.expanded ? 'expanded' : 'collapsed');
    if (element.disabled) parts.push('disabled');
    if (element.focused) parts.push('focused');
    if (element.inViewport === false) parts.push('offscreen');
    if (element.options) parts.push(`options=${element.options.map((option) => option.label).join('|')}`);
    return parts.filter(Boolean).join(' ');
  });
  const text = result.text ? `\n--- visible text ---\n${result.text}` : '';
  return `${header}\n${lines.join('\n')}${result.truncated ? '\n… truncated; raise maxElements or scroll' : ''}${text}`;
}
