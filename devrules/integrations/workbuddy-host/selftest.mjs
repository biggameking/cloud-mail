#!/usr/bin/env node
// Offline conformance regression for the WorkBuddy host surface.
//
// This suite is the `conformance.evidence` cited by HOSTS.workbuddy in
// hooks/host-capability-profiles.mjs, so it must fail loudly if the declared
// support ever stops being true. It proves the offline contract only: host
// declaration, projection completeness, hook-configuration shape, host identity
// resolution, and idempotent ownership-scoped installation.
//
// It does NOT prove a live WorkBuddy lifecycle, account, model session, or that
// any real task became more conformant. Those are separate acceptance layers
// and cannot be substituted by a local selftest.
//
// Usage: node integrations/workbuddy-host/selftest.mjs [--json]

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { HOSTS } from '../../hooks/host-capability-profiles.mjs';
import { validateHostCapabilityRegistry } from '../../hooks/host-capability-registry.mjs';
import { DEFAULT_CONFIG } from '../../scripts/devrules-lib/repo-config.mjs';
import { buildHostProjection } from '../../scripts/devrules-lib/modules/projection.mjs';
import { compileModuleCatalog } from '../../scripts/devrules-lib/modules/catalog.mjs';
import {
  WORKBUDDY_HOOK_FILES,
  WORKBUDDY_ROUTING_EVENTS,
  WORKBUDDY_SAFEGUARD_EVENTS,
  exactWorkbuddyHook,
  projectWorkbuddyHookSettings,
} from '../../scripts/devrules-lib/global-workbuddy-hooks.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const json = process.argv.includes('--json');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

// --- 1. host declaration ----------------------------------------------------

check('host-declared-in-config-json', () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
  assert.ok(
    config.agentSurfaces.supported.includes('workbuddy'),
    'config.json agentSurfaces.supported must list workbuddy',
  );
});

check('host-declared-in-repo-config', () => {
  assert.ok(
    DEFAULT_CONFIG.agentSurfaces.supported.includes('workbuddy'),
    'the code-side copy in repo-config.mjs must not diverge from config.json',
  );
});

// --- 2. capability profile --------------------------------------------------

check('capability-profile-declares-verified-support', () => {
  const profile = HOSTS.workbuddy;
  assert.ok(profile, 'HOSTS.workbuddy must exist; without it workflow evaluate --host workbuddy throws');
  assert.equal(profile.tier, 1);
  assert.equal(profile.adapterStatus, 'integrated');
  const expected = [
    'routing.prompt',
    'routing.context-injection',
    'routing.path',
    'receipt.verification',
    'workflow.continuation',
  ];
  for (const id of expected) {
    const support = profile.support[id];
    assert.ok(support, `HOSTS.workbuddy must declare ${id}`);
    assert.equal(support.mode, 'devrules-adapter', `${id} must be an adapter, not host-native`);
    assert.ok(
      support.conformance.evidence.length > 0,
      `${id} is devrules-adapter, so conformance.evidence must be non-empty`,
    );
    assert.equal(support.conformance.status, 'pass');
  }
  for (const support of Object.values(profile.support)) {
    for (const event of support.requiredEvents) {
      assert.ok(
        profile.events.includes(event),
        `requiredEvents ${event} must be a declared host event`,
      );
    }
  }
});

check('capability-registry-validates', () => {
  const issues = validateHostCapabilityRegistry();
  assert.deepEqual(issues, [], `registry validation must be clean, got: ${JSON.stringify(issues)}`);
});

// --- 3. runtime projection completeness -------------------------------------

await checkAsync('routing-runtime-assets-project-for-workbuddy', async () => {
  const catalog = await compileModuleCatalog(ROOT);
  const plan = buildHostProjection(catalog, { host: 'workbuddy', channel: 'global-hooks' });
  assert.equal(
    plan.status,
    'pass',
    `projection must be available for workbuddy: ${(plan.issues || []).join('; ')}`,
  );
  const targets = plan.files.map((file) => file.target).sort();
  assert.ok(targets.length > 0, 'projection must emit assets');
  assert.ok(
    targets.includes('workflow-liveness-core.mjs'),
    'liveness core must project, otherwise Stop continuation cannot run',
  );
  assert.ok(
    targets.includes('safeguard-core.mjs'),
    'safeguard core must project, otherwise PreToolUse cannot be evaluated',
  );
  assert.ok(
    targets.every((target) => !target.includes('..')),
    'projected targets must stay inside the host hooks directory',
  );
});

// --- 4. hook configuration shape -------------------------------------------

const FAKE_PATHS = {
  settings: '/tmp/wb-selftest/home/settings.json',
  routingHook: `/tmp/wb-selftest/home/hooks/${WORKBUDDY_HOOK_FILES.routing}`,
  safeguardHook: `/tmp/wb-selftest/home/hooks/${WORKBUDDY_HOOK_FILES.safeguard}`,
};

check('hook-handler-uses-a-shell-string-without-args', () => {
  const settings = projectWorkbuddyHookSettings({}, FAKE_PATHS);
  for (const [event, groups] of Object.entries(settings.hooks)) {
    for (const group of groups) {
      for (const handler of group.hooks) {
        assert.equal(handler.type, 'command', `${event} handler must be a command`);
        assert.equal(handler.args, undefined, `${event} handler must not use an args array`);
        assert.equal(typeof handler.command, 'string', `${event} handler command must be a string`);
        assert.ok(
          handler.command.startsWith('node "'),
          `${event} handler must quote the hook path so spaces are safe`,
        );
      }
    }
  }
});

check('hook-timeouts-are-declared-in-seconds', () => {
  const settings = projectWorkbuddyHookSettings({}, FAKE_PATHS);
  for (const [event, groups] of Object.entries(settings.hooks)) {
    for (const group of groups) {
      for (const handler of group.hooks) {
        assert.ok(
          Number.isInteger(handler.timeout) && handler.timeout >= 1 && handler.timeout <= 600,
          `${event} timeout must be a sane second value, got ${handler.timeout}`,
        );
      }
    }
  }
});

check('safeguard-matcher-accepts-both-tool-name-families', () => {
  const matcher = WORKBUDDY_SAFEGUARD_EVENTS.PreToolUse.matcher;
  const pattern = new RegExp(matcher);
  for (const name of ['Bash', 'Read', 'Write', 'Edit', 'execute_command', 'read_file', 'write_to_file', 'replace_in_file', 'mcp__anything']) {
    assert.ok(pattern.test(name), `safeguard matcher must accept tool name ${name}`);
  }
  assert.ok(!pattern.test('TodoWrite'), 'safeguard matcher must not match unrelated tools');
});

check('every-routing-event-is-registered-exactly-once', () => {
  const settings = projectWorkbuddyHookSettings({}, FAKE_PATHS);
  for (const [event, meta] of Object.entries(WORKBUDDY_ROUTING_EVENTS)) {
    assert.ok(
      exactWorkbuddyHook(settings, event, meta, FAKE_PATHS.routingHook, WORKBUDDY_HOOK_FILES.routing),
      `routing ${event} must be registered exactly once`,
    );
  }
  for (const [event, meta] of Object.entries(WORKBUDDY_SAFEGUARD_EVENTS)) {
    assert.ok(
      exactWorkbuddyHook(settings, event, meta, FAKE_PATHS.safeguardHook, WORKBUDDY_HOOK_FILES.safeguard),
      `safeguard ${event} must be registered exactly once`,
    );
  }
});

// --- 5. idempotence and foreign-hook preservation ---------------------------

check('projection-is-idempotent-and-preserves-foreign-hooks', () => {
  const foreign = {
    SessionStart: [{ hooks: [{ type: 'command', command: 'echo user-owned', timeout: 5 }] }],
  };
  const once = projectWorkbuddyHookSettings({ hooks: foreign }, FAKE_PATHS);
  const twice = projectWorkbuddyHookSettings(once, FAKE_PATHS);
  assert.deepEqual(twice, once, 're-projecting must not duplicate managed entries');
  const preserved = once.hooks.SessionStart.some(
    (group) => (group.hooks || []).some((handler) => handler.command === 'echo user-owned'),
  );
  assert.ok(preserved, 'the user\'s own SessionStart hook must survive projection');
});

// --- 6. host identity resolution -------------------------------------------

// Mirrors the resolver in hooks/claude-code-global-routing-hook.mjs. Kept as a
// literal copy on purpose: if the runtime's convention changes, this assertion
// must be updated in the same change, which is the point of the check.
const ENTRY_PATTERN = /^(?:devrules-)?([a-z-]+?)-(?:global-)?(?:routing|safeguard)-hook\.mjs$/;

function hostFromEntry(entry) {
  const match = ENTRY_PATTERN.exec(entry);
  return match && match[1] !== 'claude' ? match[1] : 'claude-code';
}

check('installed-hook-filenames-resolve-to-the-right-host', () => {
  assert.equal(hostFromEntry(WORKBUDDY_HOOK_FILES.routing), 'workbuddy');
  assert.equal(hostFromEntry(WORKBUDDY_HOOK_FILES.safeguard), 'workbuddy');
  assert.equal(hostFromEntry('claude-code-global-routing-hook.mjs'), 'claude-code');
  assert.equal(hostFromEntry('devrules-claude-code-hook.mjs'), 'claude-code');
  // The historical installed name has no host token, so it must fall back to
  // the pre-existing behaviour rather than guessing.
  assert.equal(hostFromEntry('devrules-claude-code-hook.mjs'), 'claude-code');
});

await checkAsync('windows-safeguard-path-resolves-workbuddy-without-env', async () => {
  const { resolveHostId } = await import('../../hooks/claude-code-safeguard-adapter.mjs');
  assert.equal(resolveHostId('C:\\Users\\tester\\.workbuddy\\hooks\\devrules-workbuddy-safeguard-hook.mjs', {}), 'workbuddy');
  assert.equal(resolveHostId('/home/tester/.claude/hooks/claude-code-safeguard-hook.mjs', {}), 'claude-code');
});

await checkAsync('shared-runtime-hook-reads-env-host-identity', async () => {
  const source = fs.readFileSync(path.join(ROOT, 'hooks', 'claude-code-global-routing-hook.mjs'), 'utf8');
  assert.ok(
    /process\.env\.DEVRULES_HOST_SURFACE/.test(source),
    'the shared runtime hook must accept DEVRULES_HOST_SURFACE so the bridge can pin identity',
  );
  assert.ok(
    /resolveHostId/.test(source),
    'host identity must be resolved, not hardcoded',
  );
  const { resolveHostId } = await import('../../hooks/claude-code-safeguard-adapter.mjs');
  assert.equal(resolveHostId('claude-code-safeguard-hook.mjs', { DEVRULES_HOST_SURFACE: 'workbuddy' }), 'workbuddy');
  assert.equal(resolveHostId('claude-code-safeguard-hook.mjs', { DEVRULES_HOST: 'workbuddy' }), 'workbuddy');
});

await checkAsync('shared-hooks-stay-functional-when-pinned-to-workbuddy', async () => {
  const { spawnSync } = await import('node:child_process');
  const hook = path.join(ROOT, 'hooks', 'claude-code-safeguard-hook.mjs');
  const env = { ...process.env, DEVRULES_HOST_SURFACE: 'workbuddy' };
  const run = (payload) => {
    const out = spawnSync(process.execPath, [hook], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env,
    });
    const text = String(out.stdout || '').trim();
    try {
      return JSON.parse(text).hookSpecificOutput?.permissionDecision || '(none)';
    } catch {
      return `(non-JSON: ${text.slice(0, 60)})`;
    }
  };
  const base = { session_id: 'wb-selftest', cwd: ROOT, hook_event_name: 'PreToolUse' };
  assert.equal(
    run({ ...base, tool_name: 'Bash', tool_input: { command: 'ls -la' } }),
    '(none)',
    'a benign command must not be blocked while pinned to workbuddy',
  );
});

// --- report -----------------------------------------------------------------

const failed = results.filter((result) => !result.ok);
if (json) {
  process.stdout.write(`${JSON.stringify({
    suite: 'integrations/workbuddy-host/selftest.mjs',
    status: failed.length ? 'fail' : 'pass',
    total: results.length,
    passed: results.length - failed.length,
    checks: results,
    boundary: 'Offline host contract only. Live WorkBuddy lifecycle, account, and model sessions are separate acceptance layers.',
  }, null, 2)}\n`);
} else {
  for (const result of results) {
    process.stdout.write(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}${result.ok ? '' : `\n      ${result.detail}`}\n`);
  }
  process.stdout.write(`\nworkbuddy host selftest: ${failed.length ? 'FAIL' : 'PASS'} (${results.length - failed.length}/${results.length})\n`);
}
process.exitCode = failed.length ? 1 : 0;
