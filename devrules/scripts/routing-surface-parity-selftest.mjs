#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { readProjectActivity } from '../hooks/project-activity-core.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const codexHook = path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs');
const claudeHook = path.join(templateRoot, 'hooks', 'claude-code-global-routing-hook.mjs');
const cursorHook = path.join(templateRoot, 'hooks', 'cursor-global-routing-hook.mjs');
const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-routing-surfaces-'));
const adoptedRoot = path.join(tempHome, 'adopted-repository');
const adoptedRules = path.join(adoptedRoot, 'devrules');
const activityDirectory = path.join(tempHome, 'project-activity');

function runHook(hook, payload, env = {}) {
  const result = spawnSync(process.execPath, [hook], {
    cwd: templateRoot,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: tempHome,
      USERPROFILE: tempHome,
      DEVRULES_PROJECT_ACTIVITY_DIR: activityDirectory,
      ...env,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? JSON.parse(result.stdout) : {};
}

function codexIds(output) {
  const context = output.hookSpecificOutput?.additionalContext || '';
  return {
    context,
    ids: [...context.matchAll(/(?:Matched routes: |; )?([a-z0-9-]+) ->/g)]
      .map((match) => match[1]),
  };
}

function listIds(context) {
  return [...String(context).matchAll(/^- ([a-z0-9-]+)(?:[ :(])/gm)]
    .map((match) => match[1]);
}

try {
  await fs.mkdir(path.join(adoptedRoot, '.git'), { recursive: true });
  await fs.mkdir(adoptedRules, { recursive: true });
  await fs.copyFile(
    path.join(templateRoot, 'always-readme.md'),
    path.join(adoptedRules, 'always-readme.md'),
  );
  await fs.cp(
    path.join(templateRoot, 'routing'),
    path.join(adoptedRules, 'routing'),
    { recursive: true },
  );

  const prompt = 'Configure the Supabase project migration and Edge Functions.';
  const expectedPrompt = routeFractalContext(templateRoot, {
    prompt,
    maxRoutes: 3,
  }).routes.map(({ id }) => id);
  const codex = codexIds(runHook(codexHook, {
    hook_event_name: 'UserPromptSubmit',
    cwd: templateRoot,
    prompt,
  }));
  const claude = runHook(claudeHook, {
    hook_event_name: 'UserPromptSubmit',
    cwd: templateRoot,
    prompt,
  });
  const claudeContext = claude.hookSpecificOutput?.additionalContext || '';
  assert.deepEqual(codex.ids, expectedPrompt);
  assert.deepEqual(listIds(claudeContext), expectedPrompt);
  assert.match(codex.context, /Route receipt: mode=fractal/);
  assert.match(claudeContext, /Route receipt: mode=fractal/);

  for (const fixture of [
    {
      prompt: '根据这个线上网址 https://example.com 完整复刻网页前端，保证桌面和移动端视觉一致。',
      route: 'reference-ui-reproduction',
      skill: 'ui-visual-quality',
    },
    {
      prompt: '开发一个新的 SaaS 网站和前端页面。',
      route: 'ui-design-standards',
      skill: 'ui-visual-quality',
    },
  ]) {
    const expected = routeFractalContext(templateRoot, {
      prompt: fixture.prompt,
      maxRoutes: 4,
    }).routes.map(({ id }) => id);
    const codexActivation = codexIds(runHook(codexHook, {
      hook_event_name: 'UserPromptSubmit', cwd: templateRoot, prompt: fixture.prompt,
    }));
    const claudeActivation = runHook(claudeHook, {
      hook_event_name: 'UserPromptSubmit', cwd: templateRoot, prompt: fixture.prompt,
    });
    const claudeActivationContext = claudeActivation.hookSpecificOutput?.additionalContext || '';
    assert.deepEqual(codexActivation.ids, expected);
    assert.deepEqual(listIds(claudeActivationContext), expected);
    assert(codexActivation.ids.includes(fixture.route));
    assert.match(codexActivation.context, new RegExp(`Workflow:.*skills=${fixture.skill}`));
    assert.match(claudeActivationContext, new RegExp(`required-skills=${fixture.skill}`));
  }

  const recoveryPrompt = '深入规划分形路由纠错、跨领域横向探索、回退重选、自主判断和软引导';
  const expectedRecovery = routeFractalContext(templateRoot, {
    prompt: recoveryPrompt,
    recoveryMode: 'on-anomaly',
  });
  assert.deepEqual(expectedRecovery.routes, []);
  assert(
    expectedRecovery.receipt.recovery.suggestedRoutes
      .some(({ id }) => id === 'devrules-system-change'),
  );
  const codexRecovery = codexIds(runHook(codexHook, {
    hook_event_name: 'UserPromptSubmit',
    cwd: templateRoot,
    prompt: recoveryPrompt,
  }));
  const claudeRecovery = runHook(claudeHook, {
    hook_event_name: 'UserPromptSubmit',
    cwd: templateRoot,
    prompt: recoveryPrompt,
  });
  const claudeRecoveryContext = claudeRecovery.hookSpecificOutput?.additionalContext || '';
  assert.deepEqual(codexRecovery.ids, []);
  assert.match(codexRecovery.context, /Route guidance: unresolved/);
  assert.match(codexRecovery.context, /devrules-system-change/);
  assert.match(claudeRecoveryContext, /Route guidance: unresolved/);
  assert.match(claudeRecoveryContext, /devrules-system-change/);

  const changedPath = path.join(templateRoot, 'routing', 'root.json');
  const expectedPath = routeFractalContext(templateRoot, {
    relPaths: ['routing/root.json'],
    maxRoutes: 3,
  }).routes.map(({ id }) => id);
  const claudePath = runHook(claudeHook, {
    hook_event_name: 'PostToolUse',
    cwd: templateRoot,
    tool_input: { file_path: changedPath },
  });
  const codexPath = runHook(codexHook, {
    hook_event_name: 'PostToolUse',
    cwd: templateRoot,
    tool_input: { file_path: changedPath },
  });
  const cursorPath = runHook(cursorHook, {
    hook_event_name: 'postToolUse',
    conversation_id: 'surface-parity',
    cwd: templateRoot,
    tool_name: 'Write',
    tool_input: { file_path: changedPath },
  }, {
    HOME: tempHome,
    USERPROFILE: tempHome,
    CURSOR_PROJECT_DIR: templateRoot,
  });
  const crossSurfaceActivity = readProjectActivity(templateRoot, {
    env: { DEVRULES_PROJECT_ACTIVITY_DIR: activityDirectory },
  });
  assert.equal(crossSurfaceActivity.active, true);
  assert.deepEqual(Object.keys(crossSurfaceActivity.surfaces).sort(), ['claude-code', 'codex', 'cursor']);
  assert.deepEqual(Object.keys(crossSurfaceActivity.interactionKinds).sort(), ['prompt', 'tool']);
  assert.equal(crossSurfaceActivity.recentSubstantiveInteraction, true);
  const claudePathContext = claudePath.hookSpecificOutput?.additionalContext || '';
  const codexPathContext = codexPath.hookSpecificOutput?.additionalContext || '';
  const cursorPathContext = cursorPath.additional_context || '';
  assert.deepEqual(codexIds(codexPath).ids, expectedPath);
  assert.deepEqual(listIds(claudePathContext), expectedPath);
  assert.deepEqual(listIds(cursorPathContext), expectedPath);
  assert.match(codexPathContext, /git-multi-device-sync ->/);
  assert.match(claudePathContext, /requires=git-multi-device-sync/);
  assert.match(cursorPathContext, /requires=git-multi-device-sync/);

  const codexPatchPath = runHook(codexHook, {
    hook_event_name: 'PostToolUse',
    cwd: templateRoot,
    tool_name: 'apply_patch',
    tool_input: {
      patch: '*** Begin Patch\n*** Update File: routing/root.json\n@@\n-test\n+test\n*** End Patch',
    },
  });
  assert.deepEqual(
    codexIds(codexPatchPath).ids,
    expectedPath,
    'Codex PostToolUse must route every path parsed from an apply_patch payload',
  );

  const workflowEnv = {
    HOME: tempHome,
    USERPROFILE: tempHome,
    XDG_CONFIG_HOME: path.join(tempHome, 'config'),
  };
  const implicitUiPrompt = runHook(codexHook, {
    hook_event_name: 'UserPromptSubmit',
    session_id: 'implicit-ui-path-fixture',
    cwd: templateRoot,
    prompt: '修复保存逻辑并运行最近的现有检查。',
  }, workflowEnv);
  assert.doesNotMatch(
    implicitUiPrompt.hookSpecificOutput?.additionalContext || '',
    /ui-design-standards/,
  );
  const implicitUiPath = runHook(codexHook, {
    hook_event_name: 'PostToolUse',
    session_id: 'implicit-ui-path-fixture',
    cwd: templateRoot,
    tool_input: {
      file_path: path.join(templateRoot, 'src', 'features', 'settings', 'NotificationDialog.tsx'),
    },
  }, workflowEnv);
  const implicitUiContext = implicitUiPath.hookSpecificOutput?.additionalContext || '';
  assert.match(implicitUiContext, /ui-design-standards ->/);
  assert.match(implicitUiContext, /Workflow:.*actions=compile-ui-task-contract/);
  assert.doesNotMatch(implicitUiContext, /ui-design-standards:resolve-ui-standard/,
    'path context uses the current UI task-contract actions, without obsolete resolver bookkeeping');

  const adoptedChangedPath = path.join(adoptedRules, 'routing', 'root.json');
  const adoptedExpectedPath = routeFractalContext(adoptedRules, {
    relPaths: ['routing/root.json'],
    maxRoutes: 3,
  }).routes.map(({ id }) => id);
  const parentResolvedCodexPath = runHook(codexHook, {
    hook_event_name: 'PostToolUse',
    cwd: tempHome,
    tool_name: 'Write',
    tool_input: { file_path: adoptedChangedPath },
  });
  assert.deepEqual(
    codexIds(parentResolvedCodexPath).ids,
    adoptedExpectedPath,
    'Codex must resolve a child repository from the concrete tool target when cwd is its workspace parent',
  );

  for (const fixture of [
    {
      tool_name: 'Write',
      tool_input: { file_path: path.join(adoptedRoot, '.github', 'workflows', 'ci.yml') },
    },
    {
      tool_name: 'apply_patch',
      tool_input: { patch: '*** Begin Patch\n*** Add File: adopted-repository/.github/workflows/ci.yml\n+name: CI\n*** End Patch' },
    },
    {
      tool_name: 'Bash',
      tool_input: { command: 'mkdir -p adopted-repository/.github/workflows' },
    },
  ]) {
    const blocked = runHook(codexHook, {
      hook_event_name: 'PreToolUse',
      cwd: tempHome,
      ...fixture,
    });
    assert.equal(blocked.decision, 'block', `${fixture.tool_name} must block GitHub Actions creation before execution`);
    assert.match(blocked.reason, /GitHub Actions|hosted automation/i);
  }
  const allowedGithubMetadata = runHook(codexHook, {
    hook_event_name: 'PreToolUse',
    cwd: tempHome,
    tool_name: 'Write',
    tool_input: { file_path: path.join(adoptedRoot, '.github', 'ISSUE_TEMPLATE', 'bug.md') },
  });
  assert.notEqual(allowedGithubMetadata.decision, 'block', 'non-workflow GitHub metadata must remain allowed');
  const adoptedClaudePath = runHook(claudeHook, {
    hook_event_name: 'PostToolUse',
    cwd: adoptedRoot,
    tool_input: { file_path: adoptedChangedPath },
  });
  const adoptedCursorPath = runHook(cursorHook, {
    hook_event_name: 'postToolUse',
    conversation_id: 'adopted-surface-parity',
    cwd: adoptedRoot,
    tool_name: 'Write',
    tool_input: { file_path: adoptedChangedPath },
  }, {
    HOME: tempHome,
    USERPROFILE: tempHome,
    CURSOR_PROJECT_DIR: adoptedRoot,
  });
  const adoptedClaudeContext =
    adoptedClaudePath.hookSpecificOutput?.additionalContext || '';
  const adoptedCursorContext = adoptedCursorPath.additional_context || '';
  assert.deepEqual(listIds(adoptedClaudeContext), adoptedExpectedPath);
  assert.deepEqual(listIds(adoptedCursorContext), adoptedExpectedPath);
  assert.match(adoptedClaudeContext, /requires=git-multi-device-sync/);
  assert.match(adoptedCursorContext, /requires=git-multi-device-sync/);

  const directUiPath = path.join(adoptedRoot, 'landing-page.html');
  const cursorUiPath = runHook(cursorHook, {
    hook_event_name: 'postToolUse',
    conversation_id: 'surface-ui-path',
    cwd: adoptedRoot,
    tool_name: 'Write',
    tool_input: { file_path: directUiPath },
  }, {
    HOME: tempHome,
    USERPROFILE: tempHome,
    CURSOR_PROJECT_DIR: adoptedRoot,
  });
  const cursorUiContext = cursorUiPath.additional_context || '';
  assert.match(cursorUiContext, /ui-design-standards/);
  assert.match(cursorUiContext, /landing-page/);
  assert.match(cursorUiContext, /assessment=direct/);

  console.log('routing surface parity selftest: PASS');
} finally {
  await fs.rm(tempHome, { recursive: true, force: true });
}
