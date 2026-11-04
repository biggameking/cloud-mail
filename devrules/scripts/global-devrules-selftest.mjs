#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { readProjectActivityHookHealth } from './devrules-lib/project-activity-health.mjs';
import { verifyInstalledCodexEntry, verifyInstalledCodexRuntime } from './global-devrules-codex-test-support.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const GLOBAL_SCRIPT = path.join(SCRIPT_DIR, 'global-devrules.mjs');
const MANAGED_SKILL = 'computer-use';
const DELEGATED_SKILL = 'inspect-files-efficiently';
const CURSOR_EVENTS = {
  sessionStart: { timeout: 30 },
  postToolUse: { matcher: 'Write|StrReplace|EditNotebook|Shell', timeout: 10 },
  postToolUseFailure: { matcher: 'Shell', timeout: 10 },
  beforeSubmitPrompt: { timeout: 10 },
  afterAgentResponse: { timeout: 10 },
  stop: { timeout: 10 },
};
const CLAUDE_EVENTS = {
  SessionStart: { timeout: 30 },
  UserPromptSubmit: { timeout: 10 },
  PostToolUse: { matcher: 'Write|Edit', timeout: 10 },
};

function run(args, options = {}) {
  return execFileAsync(process.execPath, [GLOBAL_SCRIPT, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    ...options,
  });
}

function managedCursorEntries(config, event) {
  return (config.hooks?.[event] || []).filter((entry) => String(entry?.command || '').includes('devrules-cursor-hook.mjs'));
}

function managedClaudeBindings(config, event) {
  const bindings = [];
  for (const group of config.hooks?.[event] || []) {
    for (const handler of group?.hooks || []) {
      const args = Array.isArray(handler?.args) ? handler.args.map(String) : [];
      if (String(handler?.command || '').includes('devrules-claude-code-hook.mjs')
        || args.some((value) => value.includes('devrules-claude-code-hook.mjs'))) {
        bindings.push({ group, handler });
      }
    }
  }
  return bindings;
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-global-'));
  const codexHome = path.join(tempRoot, 'codex-home');
  const cursorHome = path.join(tempRoot, 'cursor-home');
  const claudeHome = path.join(tempRoot, 'claude-home');
  const piHome = path.join(tempRoot, 'pi-home');
  const environment = {
    ...process.env,
    HOME: tempRoot,
    USERPROFILE: tempRoot,
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
  };
  delete environment.DEVRULES_RUNTIME_CONFIG;
  try {
    await fs.mkdir(codexHome, { recursive: true });
    await fs.mkdir(cursorHome, { recursive: true });
    await fs.mkdir(claudeHome, { recursive: true });
    await fs.mkdir(piHome, { recursive: true });

    const sentinel = '# Existing global guidance\n\nKeep this line.\n';
    await fs.writeFile(path.join(codexHome, 'AGENTS.md'), sentinel, 'utf8');
    await fs.writeFile(path.join(codexHome, 'hooks.json'), `${JSON.stringify({
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'node "legacy/devrules-native-hook.mjs"' }] }],
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node "legacy/devrules-native-hook.mjs"' }] }],
      },
    }, null, 2)}\n`, 'utf8');

    const cursorSentinel = {
      version: 1,
      hooks: {
        preToolUse: [{ command: 'node hooks/rtk-hook.mjs', matcher: 'Shell' }],
        sessionStart: [
          { command: 'node hooks/devrules-cursor-hook.mjs', timeout: 1, stale: true },
          { command: 'node hooks/devrules-cursor-hook.mjs', timeout: 2 },
        ],
      },
    };
    const cursorBefore = `${JSON.stringify(cursorSentinel, null, 2)}\n`;
    await fs.writeFile(path.join(cursorHome, 'hooks.json'), cursorBefore, 'utf8');

    const claudeSentinel = {
      theme: 'dark',
      hooks: {
        SessionStart: [{
          matcher: 'resume',
          hooks: [{ type: 'command', command: 'node', args: ['hooks/session-note.mjs'] }],
        }],
        PostToolUse: [{
          matcher: 'Bash',
          hooks: [{ type: 'command', command: 'node', args: ['hooks/bash-audit.mjs'] }],
        }],
      },
    };
    const claudeBefore = `${JSON.stringify(claudeSentinel, null, 2)}\n`;
    await fs.writeFile(path.join(claudeHome, 'settings.json'), claudeBefore, 'utf8');

    // The template installer manages only default-enabled Skills; a Skill
    // delegated to the maintained Skill bundle (inspect-files-efficiently) is not
    // installed here. An unmarked copy that already matches the canonical
    // asset is adopted with an ownership marker and left byte-identical;
    // approved-legacy digest migration is covered by global-managed-skills.
    const preexistingSkillRoot = path.join(codexHome, 'skills', MANAGED_SKILL);
    await fs.mkdir(path.join(preexistingSkillRoot, 'agents'), { recursive: true });
    for (const relPath of ['SKILL.md', path.join('agents', 'openai.yaml')]) {
      await fs.copyFile(
        path.join(TEMPLATE_ROOT, 'templates', 'global-skills', MANAGED_SKILL, relPath),
        path.join(preexistingSkillRoot, relPath),
      );
    }

    const commonArgs = [
      '--codex-home', codexHome,
      '--cursor-home', cursorHome,
      '--claude-home', claudeHome,
      '--pi-home', piHome,
      '--json',
    ];
    const dryRun = JSON.parse((await run(['install', ...commonArgs], { env: environment })).stdout);
    assert.ok(dryRun.actions.length > 0);
    assert.equal(await fs.readFile(path.join(codexHome, 'AGENTS.md'), 'utf8'), sentinel, 'dry-run must not change Codex guidance');
    assert.equal(await fs.readFile(path.join(cursorHome, 'hooks.json'), 'utf8'), cursorBefore, 'dry-run must not change Cursor hooks');
    assert.equal(await fs.readFile(path.join(claudeHome, 'settings.json'), 'utf8'), claudeBefore, 'dry-run must not change Claude Code settings');

    const applied = JSON.parse((await run(['install', ...commonArgs, '--apply'], { env: environment })).stdout);
    assert.equal(applied.status, 'pass');
    const activityHookHealth = await readProjectActivityHookHealth({
      templateRoot: TEMPLATE_ROOT,
      codexHome,
      cursorHome,
      claudeHome,
    });
    assert.equal(activityHookHealth.status, 'healthy');
    assert.equal(activityHookHealth.healthySurfaceCount, 3);
    assert.ok(
      applied.actions.some((action) => action.path === path.join(preexistingSkillRoot, '.devrules-managed.json')),
      'a matching unmanaged skill must be safely adopted with a devrules ownership marker',
    );
    assert.ok(
      !applied.actions.some((action) => action.path === path.join(preexistingSkillRoot, 'SKILL.md')),
      'adopting a matching skill must not rewrite its content',
    );
    await verifyInstalledCodexEntry({ codexHome });

    const canonicalSkillRoot = path.join(TEMPLATE_ROOT, 'templates', 'global-skills', MANAGED_SKILL);
    for (const [surface, home] of [
      ['codex', codexHome],
      ['cursor', cursorHome],
      ['claude', claudeHome],
    ]) {
      const installedSkillRoot = path.join(home, 'skills', MANAGED_SKILL);
      assert.equal(
        await fs.access(path.join(home, 'skills', DELEGATED_SKILL)).then(() => true, () => false),
        false,
        `${surface} must not receive a bundle-delegated skill from the template installer`,
      );
      assert.equal(
        await fs.readFile(path.join(installedSkillRoot, 'SKILL.md'), 'utf8'),
        await fs.readFile(path.join(canonicalSkillRoot, 'SKILL.md'), 'utf8'),
        `${surface} must install the canonical managed skill`,
      );
      assert.equal(
        await fs.readFile(path.join(installedSkillRoot, 'agents', 'openai.yaml'), 'utf8'),
        await fs.readFile(path.join(canonicalSkillRoot, 'agents', 'openai.yaml'), 'utf8'),
        `${surface} must install the canonical skill interface metadata`,
      );
      const marker = JSON.parse(await fs.readFile(path.join(installedSkillRoot, '.devrules-managed.json'), 'utf8'));
      assert.equal(marker.managedBy, 'devrules/global-managed-skills');
      assert.equal(marker.skillId, MANAGED_SKILL);
      assert.equal(marker.enabledSince, '5.80.0');
      assert.match(marker.sourceDigest, /^[a-f0-9]{64}$/);
    }

    for (const [homeKey, installed, source] of [
      ['codex', 'devrules-global-code-health-hook.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'codex-global-code-health-hook.mjs')],
      ['codex', 'project-activity-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-activity-core.mjs')],
      ['codex', 'project-portfolio-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-core.mjs')],
      ['codex', 'project-portfolio-cross-record-validation.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-cross-record-validation.mjs')],
      ['codex', 'project-portfolio-metadata.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-metadata.mjs')],
      ['codex', 'project-portfolio-records.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-records.mjs')],
      ['codex', 'project-service-account.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-service-account.mjs')],
      ['codex', 'delegated-task-intent.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'delegated-task-intent.mjs')],
      ['codex', 'codex-thread-message-guard.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'codex-thread-message-guard.mjs')],
      ['codex', 'device-maintenance-bootstrap-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'device-maintenance-bootstrap-core.mjs')],
      ['codex', 'fractal-routing-recovery.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-recovery.mjs')],
      ['codex', 'fractal-routing-support.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-support.mjs')],
      ['cursor', 'devrules-cursor-hook.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'cursor-global-routing-hook.mjs')],
      ['cursor', 'project-activity-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-activity-core.mjs')],
      ['cursor', 'project-portfolio-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-core.mjs')],
      ['cursor', 'project-portfolio-cross-record-validation.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-cross-record-validation.mjs')],
      ['cursor', 'project-portfolio-metadata.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-metadata.mjs')],
      ['cursor', 'project-portfolio-records.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-records.mjs')],
      ['cursor', 'project-service-account.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-service-account.mjs')],
      ['cursor', 'delegated-task-intent.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'delegated-task-intent.mjs')],
      ['cursor', 'cursor-routing-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'cursor-routing-core.mjs')],
      ['cursor', 'device-maintenance-bootstrap-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'device-maintenance-bootstrap-core.mjs')],
      ['cursor', 'fractal-routing-recovery.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-recovery.mjs')],
      ['cursor', 'fractal-routing-support.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-support.mjs')],
      ['claude', 'devrules-claude-code-hook.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'claude-code-global-routing-hook.mjs')],
      ['claude', 'project-activity-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-activity-core.mjs')],
      ['claude', 'project-portfolio-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-core.mjs')],
      ['claude', 'project-portfolio-cross-record-validation.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-cross-record-validation.mjs')],
      ['claude', 'project-portfolio-metadata.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-metadata.mjs')],
      ['claude', 'project-portfolio-records.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-portfolio-records.mjs')],
      ['claude', 'project-service-account.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'project-service-account.mjs')],
      ['claude', 'delegated-task-intent.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'delegated-task-intent.mjs')],
      ['claude', 'device-maintenance-bootstrap-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'device-maintenance-bootstrap-core.mjs')],
      ['claude', 'cursor-routing-core.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'cursor-routing-core.mjs')],
      ['claude', 'fractal-routing-recovery.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-recovery.mjs')],
      ['claude', 'fractal-routing-support.mjs', path.join(TEMPLATE_ROOT, 'hooks', 'fractal-routing-support.mjs')],
    ]) {
      const home = homeKey === 'codex' ? codexHome : homeKey === 'cursor' ? cursorHome : claudeHome;
      assert.equal(
        await fs.readFile(path.join(home, 'hooks', installed), 'utf8'),
        await fs.readFile(source, 'utf8'),
        `${installed} must match the canonical template asset`,
      );
    }

    await verifyInstalledCodexRuntime({ tempRoot, codexHome, environment, TEMPLATE_ROOT });

    const cursorActivityCore = path.join(cursorHome, 'hooks', 'project-activity-core.mjs');
    await fs.writeFile(cursorActivityCore, '// stale activity core fixture\n', 'utf8');
    const degradedActivityHookHealth = await readProjectActivityHookHealth({
      templateRoot: TEMPLATE_ROOT,
      codexHome,
      cursorHome,
      claudeHome,
    });
    assert.equal(degradedActivityHookHealth.status, 'degraded');
    assert.equal(
      degradedActivityHookHealth.surfaces.find((surface) => surface.surface === 'cursor')?.checks.activityCoreCurrent,
      false,
    );
    await fs.copyFile(path.join(TEMPLATE_ROOT, 'hooks', 'project-activity-core.mjs'), cursorActivityCore);

    const installedCursor = JSON.parse(await fs.readFile(path.join(cursorHome, 'hooks.json'), 'utf8'));
    assert.deepEqual(installedCursor.hooks.preToolUse, cursorSentinel.hooks.preToolUse, 'unrelated Cursor hooks must be preserved');
    for (const [event, meta] of Object.entries(CURSOR_EVENTS)) {
      const entries = managedCursorEntries(installedCursor, event);
      assert.equal(entries.length, 1, `${event} must contain exactly one devrules hook`);
      const expected = { command: `node "${path.resolve(cursorHome, 'hooks', 'devrules-cursor-hook.mjs')}"`, timeout: meta.timeout };
      if (meta.matcher) expected.matcher = meta.matcher;
      assert.deepEqual(entries[0], expected, `${event} metadata must match the installer contract`);
    }

    const installedClaude = JSON.parse(await fs.readFile(path.join(claudeHome, 'settings.json'), 'utf8'));
    assert.equal(installedClaude.theme, 'dark', 'unrelated Claude Code settings must be preserved');
    assert.deepEqual(
      installedClaude.hooks.SessionStart.find((group) => group.matcher === 'resume'),
      claudeSentinel.hooks.SessionStart[0],
      'unrelated Claude Code hook groups must be preserved',
    );
    assert.deepEqual(
      installedClaude.hooks.PostToolUse.find((group) => group.matcher === 'Bash'),
      claudeSentinel.hooks.PostToolUse[0],
      'unrelated Claude Code tool hooks must be preserved',
    );
    for (const [event, meta] of Object.entries(CLAUDE_EVENTS)) {
      const bindings = managedClaudeBindings(installedClaude, event);
      assert.equal(bindings.length, 1, `${event} must contain exactly one devrules Claude Code handler`);
      assert.equal(bindings[0].group.matcher, meta.matcher, `${event} matcher must match the installer contract`);
      assert.deepEqual(bindings[0].handler, {
        type: 'command',
        command: 'node',
        args: [path.join(claudeHome, 'hooks', 'devrules-claude-code-hook.mjs')],
        timeout: meta.timeout,
      });
    }

    const claudeHookPath = path.join(claudeHome, 'hooks', 'devrules-claude-code-hook.mjs');
    const sessionOutput = JSON.parse(execFileSync(process.execPath, [claudeHookPath], {
      input: `${JSON.stringify({
        hook_event_name: 'SessionStart',
        cwd: TEMPLATE_ROOT,
        session_id: 'selftest-session',
      })}\n`,
      encoding: 'utf8',
      env: environment,
    }));
    assert.equal(sessionOutput.hookSpecificOutput?.hookEventName, 'SessionStart');
    assert.match(sessionOutput.hookSpecificOutput?.additionalContext || '', /always-readme\.md/);

    const promptOutput = JSON.parse(execFileSync(process.execPath, [claudeHookPath], {
      input: `${JSON.stringify({
        hook_event_name: 'UserPromptSubmit',
        cwd: TEMPLATE_ROOT,
        session_id: 'selftest-session',
        prompt: '创建一个带订阅内购的新 iOS 应用',
      })}\n`,
      encoding: 'utf8',
      env: environment,
    }));
    assert.equal(promptOutput.hookSpecificOutput?.hookEventName, 'UserPromptSubmit');
    assert.match(promptOutput.hookSpecificOutput?.additionalContext || '', /revenuecat-apple-suitability-decision/);

    const repeated = JSON.parse((await run(['install', ...commonArgs, '--apply'], { env: environment })).stdout);
    assert.equal(repeated.actions.length, 0, 'global install must be idempotent');
    const passingAudit = JSON.parse((await run(['audit', ...commonArgs], { env: environment })).stdout);
    assert.equal(passingAudit.status, 'pass');

    const codexSkillPath = path.join(codexHome, 'skills', MANAGED_SKILL, 'SKILL.md');
    await fs.writeFile(codexSkillPath, '# managed drift\n', 'utf8');
    let skillDriftFailure;
    try {
      await run(['audit', '--surface', 'codex', ...commonArgs], { env: environment });
    } catch (error) {
      skillDriftFailure = error;
    }
    assert.ok(skillDriftFailure, 'managed skill drift must fail audit');
    const skillDriftAudit = JSON.parse(skillDriftFailure.stdout);
    assert.equal(
      skillDriftAudit.checks.find((check) => check.name === `codex-managed-skill-${MANAGED_SKILL}`)?.ok,
      false,
    );
    const repairedSkill = JSON.parse((await run([
      'install', '--surface', 'codex', ...commonArgs, '--apply',
    ], { env: environment })).stdout);
    assert.equal(repairedSkill.status, 'pass');
    assert.ok(repairedSkill.actions.some((action) => action.path === codexSkillPath));

    const conflictHome = path.join(tempRoot, 'conflict-codex-home');
    const conflictSkillPath = path.join(conflictHome, 'skills', MANAGED_SKILL, 'SKILL.md');
    await fs.mkdir(path.dirname(conflictSkillPath), { recursive: true });
    await fs.writeFile(conflictSkillPath, '# user-owned skill\n', 'utf8');
    let conflictFailure;
    try {
      await run([
        'install', '--surface', 'codex', '--codex-home', conflictHome,
        '--cursor-home', cursorHome, '--claude-home', claudeHome, '--apply', '--json',
      ], { env: environment });
    } catch (error) {
      conflictFailure = error;
    }
    assert.ok(conflictFailure, 'a differing unmanaged skill must not be overwritten');
    assert.match(conflictFailure.stderr, /Unmanaged skill conflicts with devrules asset/);
    assert.equal(await fs.readFile(conflictSkillPath, 'utf8'), '# user-owned skill\n');

    installedCursor.hooks.postToolUse[0].timeout = 1;
    installedCursor.hooks.postToolUse[0].matcher = 'Shell';
    await fs.writeFile(path.join(cursorHome, 'hooks.json'), `${JSON.stringify(installedCursor, null, 2)}\n`, 'utf8');
    let driftFailure;
    try {
      await run(['audit', '--surface', 'cursor', ...commonArgs], { env: environment });
    } catch (error) {
      driftFailure = error;
    }
    assert.ok(driftFailure, 'Cursor metadata drift must fail audit');
    const driftAudit = JSON.parse(driftFailure.stdout);
    assert.equal(driftAudit.checks.find((check) => check.name === 'cursor-postToolUse-hook')?.ok, false);

    const repaired = JSON.parse((await run(['install', '--surface', 'cursor', ...commonArgs, '--apply'], { env: environment })).stdout);
    assert.equal(repaired.status, 'pass');
    assert.ok(repaired.actions.some((action) => action.path === path.join(cursorHome, 'hooks.json')));

    const invalidText = '{ invalid json';
    await fs.writeFile(path.join(cursorHome, 'hooks.json'), invalidText, 'utf8');
    let invalidFailure;
    try {
      await run(['install', '--surface', 'cursor', ...commonArgs, '--apply'], { env: environment });
    } catch (error) {
      invalidFailure = error;
    }
    assert.ok(invalidFailure, 'invalid Cursor hooks JSON must stop installation');
    assert.equal(await fs.readFile(path.join(cursorHome, 'hooks.json'), 'utf8'), invalidText, 'invalid user configuration must not be overwritten');

    const claudeDrift = JSON.parse(await fs.readFile(path.join(claudeHome, 'settings.json'), 'utf8'));
    managedClaudeBindings(claudeDrift, 'PostToolUse')[0].handler.timeout = 1;
    await fs.writeFile(path.join(claudeHome, 'settings.json'), `${JSON.stringify(claudeDrift, null, 2)}\n`, 'utf8');
    let claudeDriftFailure;
    try {
      await run(['audit', '--surface', 'claude-code', ...commonArgs], { env: environment });
    } catch (error) {
      claudeDriftFailure = error;
    }
    assert.ok(claudeDriftFailure, 'Claude Code metadata drift must fail audit');
    const claudeDriftAudit = JSON.parse(claudeDriftFailure.stdout);
    assert.equal(claudeDriftAudit.checks.find((check) => check.name === 'claude-routing-posttooluse-hook')?.ok, false);

    const claudeRepaired = JSON.parse((await run([
      'install', '--surface', 'claude-code', ...commonArgs, '--apply',
    ], { env: environment })).stdout);
    assert.equal(claudeRepaired.status, 'pass');
    assert.ok(claudeRepaired.actions.some((action) => action.path === path.join(claudeHome, 'settings.json')));

    const repairedClaudeSettingsText = await fs.readFile(
      path.join(claudeHome, 'settings.json'),
      'utf8',
    );
    const invalidClaudeSchemaText = `${JSON.stringify({ hooks: [] }, null, 2)}\n`;
    await fs.writeFile(
      path.join(claudeHome, 'settings.json'),
      invalidClaudeSchemaText,
      'utf8',
    );
    let invalidClaudeSchemaFailure;
    try {
      await run([
        'install', '--surface', 'claude-code', ...commonArgs, '--apply',
      ], { env: environment });
    } catch (error) {
      invalidClaudeSchemaFailure = error;
    }
    assert.ok(invalidClaudeSchemaFailure, 'invalid Claude Code hooks container must stop installation');
    assert.equal(
      await fs.readFile(path.join(claudeHome, 'settings.json'), 'utf8'),
      invalidClaudeSchemaText,
      'invalid Claude Code hooks container must not be overwritten',
    );
    await fs.writeFile(
      path.join(claudeHome, 'settings.json'),
      repairedClaudeSettingsText,
      'utf8',
    );

    const invalidClaudeText = '{ invalid claude json';
    await fs.writeFile(path.join(claudeHome, 'settings.json'), invalidClaudeText, 'utf8');
    let invalidClaudeFailure;
    try {
      await run([
        'install', '--surface', 'claude-code', ...commonArgs, '--apply',
      ], { env: environment });
    } catch (error) {
      invalidClaudeFailure = error;
    }
    assert.ok(invalidClaudeFailure, 'invalid Claude Code settings JSON must stop installation');
    assert.equal(
      await fs.readFile(path.join(claudeHome, 'settings.json'), 'utf8'),
      invalidClaudeText,
      'invalid Claude Code settings must not be overwritten',
    );

    process.stdout.write('global devrules selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`global devrules selftest: FAIL\n${error.stack ?? error.message}\n${error.stderr || ''}${error.stdout || ''}`);
  process.exitCode = 1;
});
