#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import devrulesPiExtension, { renderRoutingContext } from '../hooks/pi-global-routing-extension.ts';
import { dispatchIndex, execResult as result } from './devrules-lib/pi-routing-test-fixtures.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(scriptDir, '..');
const legacyTemplateRoot = path.join(repo, 'legacy-runtime');

function hasScriptSuffix(value, relativePath) {
  return path.normalize(String(value || '')).endsWith(path.normalize(relativePath));
}


async function main() {
  const handlers = new Map();
  const commands = new Map();
  const entries = [];
  const notifications = [];
  const calls = [];
  const userMessages = [];
  let routingMode = 'matched';
  let legacyRoutingMode = false;
  let healthProfileMode = 'current';
  let skillDispatchMode = 'current';
  let sealedCatalogVersion = 1;
  const pi = {
    on(event, handler) {
      handlers.set(event, handler);
    },
    registerCommand(name, command) {
      commands.set(name, command);
    },
    appendEntry(customType, data) {
      entries.push({ type: 'custom', customType, data });
    },
    sendUserMessage(message) {
      userMessages.push(message);
    },
    async exec(command, args, options) {
      calls.push({ command, args, options });
      if (command === 'git') return result(`${repo}\n`);
      if (command === process.execPath && hasScriptSuffix(args[0], path.join('scripts', 'devrules.mjs'))) {
        assert.fail('the production adapter must never execute a mutable source checkout');
      }
      if (command === process.execPath && hasScriptSuffix(args[0], path.join('scripts', 'routing-query.mjs'))) {
        assert.equal(legacyRoutingMode, true, 'legacy script must run only during the compatibility test');
        return result(`${JSON.stringify({
          routes: [{
            id: 'legacy-before-edit-route',
            domain: 'core-engineering',
            target: 'workflows/code-change.md',
            dependency: false,
            requiredReads: ['workflows/code-change.md'],
          }],
          receipt: {
            assessment: { status: 'direct', reason: 'coherent-selection' },
            unresolvedDependencies: [],
            excludedCandidates: [],
            recovery: { suggestedRoutes: [] },
          },
          interpretation: { status: 'unavailable', changed: false, ambiguities: [] },
        })}\n`);
      }
      if (args[0] === 'routing') {
        if (routingMode === 'unsupported') return result('', 1, 'devrules error: Unknown command: routing query');
        if (routingMode === 'missing') return result('', 1, `No devrules routing authority found under ${repo}`);
        if (routingMode === 'invalid') return result('not json\n', 2, 'routing crashed');
        if (routingMode === 'empty') {
          return result(`${JSON.stringify({
            schemaVersion: 1,
            status: 'no-match',
            assessment: { status: 'no-match', reason: 'none' },
            routes: [],
            requiredReads: [],
            unresolved: [],
            receiptId: 'sha256:0000000000000000',
            interpretation: { status: 'unavailable', ambiguities: [] },
          })}\n`);
        }
        if (routingMode === 'workflow') {
          return result(`${JSON.stringify({
            schemaVersion: 1,
            status: 'direct',
            assessment: { status: 'direct', reason: 'coherent-selection' },
            routes: [{
              id: 'ui-design-standards', target: 'workflows/ui-execution-contract.md', dependency: false,
              activation: {
                requiredSkills: ['long-novel-framework'],
                requiredEvidence: ['responsive-visual-check'],
              },
            }],
            requiredReads: ['workflows/ui-execution-contract.md'],
            unresolved: [],
            receiptId: 'sha256:workflow-required',
            interpretation: { status: 'unavailable', ambiguities: [] },
          })}\n`);
        }
        if (routingMode === 'workflow-budget') {
          return result(`${JSON.stringify({
            schemaVersion: 1,
            status: 'direct',
            assessment: { status: 'direct', reason: 'coherent-selection' },
            routes: [{
              id: 'multi-skill-workflow', target: 'workflows/code-change.md', dependency: false,
              activation: {
                requiredSkills: ['agent-reach', 'code-reviewer', 'jax-skill-index', 'long-novel-framework', 'jax-novel-creation', 'novel-package-workflow'],
                requiredEvidence: [],
              },
            }],
            requiredReads: [],
            unresolved: [],
            receiptId: 'sha256:workflow-budget',
            interpretation: { status: 'unavailable', ambiguities: [] },
          })}\n`);
        }
        return result(`${JSON.stringify({
          schemaVersion: 1,
          status: 'direct',
          assessment: { status: 'direct', reason: 'coherent-selection' },
          routes: [{ id: 'before-edit-route', target: 'workflows/code-change.md', dependency: false }],
          requiredReads: ['workflows/code-change.md'],
          unresolved: [],
          receiptId: 'sha256:1234567890abcdef',
          interpretation: { status: 'unavailable', ambiguities: [] },
        })}\n`);
      }
      if (args[0] === 'skills' && args[1] === 'dispatch' && args[2] === 'index') {
        if (skillDispatchMode === 'invalid') return result('not json\n', 2, 'dispatch index crashed');
        if (skillDispatchMode === 'unsupported') return result('', 1, 'devrules error: Unknown command: skills dispatch index');
        return result(`${JSON.stringify(dispatchIndex(repo, sealedCatalogVersion))}\n`);
      }
      if (args[0] === 'skills' && args[1] === 'dispatch' && args[2] === 'resolve') {
        if (args[4] !== 'ralph-tui-prd') return result('', 2, 'skill is unavailable');
        return result(`${JSON.stringify({
          schemaVersion: 1, status: 'ready', skillId: 'ralph-tui-prd', name: 'ralph-tui-prd',
          description: 'Create a PRD for Ralph TUI orchestration.',
          instructionPath: path.join(repo, 'fixture-authority', 'ralph-tui-prd', 'SKILL.md'),
          trust: { status: 'review' }, activation: 'cold', profiles: [],
        })}\n`);
      }
      if (args[0] === 'skills' && args[1] === 'recommend') {
        if (args.some((value) => value.includes('Ralph TUI'))) {
          return result(`${JSON.stringify({ recommendations: [{
            skillId: 'ralph-tui-prd', score: 24, reasons: ['name:ralph', 'name:tui'],
            description: 'Create a PRD for Ralph TUI orchestration.',
          }] })}\n`);
        }
        if (args.some((value) => value.includes('一般性评估'))) {
          return result(`${JSON.stringify({ recommendations: [{
            skillId: 'eval', score: 30, reasons: ['text:评估'],
            description: '仅在用户明确调用 eval 时启用。一般性的评审不得自动触发。',
          }] })}\n`);
        }
        return result(`${JSON.stringify({ recommendations: [] })}\n`);
      }
      if (args[0] === 'skills' && args[1] === 'profile' && args[2] === 'status') {
        return result(`${JSON.stringify({
          schemaVersion: 1,
          status: 'drifted',
          authorityRoot: path.join(repo, 'fixture-authority'),
          activeSkills: ['agent-reach', 'code-reviewer', '../unsafe'],
        })}\n`);
      }
      if (args[0] === 'skills' && args[1] === 'profile' && args[2] === 'audit' && healthProfileMode !== 'current') {
        if (healthProfileMode === 'crashed') return result('', 2, 'profile audit crashed');
        return result('devrules 5.16.3\n\nUsage:\n  devrules skills profile status [--json]\n', 1);
      }
      if (args[0] === 'location' && args[1] === 'show') {
        return result(`${JSON.stringify({ templateRoot: legacyTemplateRoot })}\n`);
      }
      if (args[0] === 'location' && args[1] === 'source') {
        return result(`${JSON.stringify({ sourceRoot: repo, sourceAvailable: true })}\n`);
      }
      return result(`${JSON.stringify({ schemaVersion: 1, status: 'pass' })}\n`);
    },
  };

  const routingService = devrulesPiExtension(pi);
  assert.equal(handlers.has('project_trust'), false, 'the adapter must not override Pi Project Trust');
  assert.equal(handlers.has('session_start'), true);
  assert.equal(handlers.has('resources_discover'), true);
  assert.equal(handlers.has('before_agent_start'), true);
  assert.equal(commands.has('devrules-status'), true);
  assert.equal(commands.has('devrules-skill'), true);
  assert.equal(handlers.has('tool_call'), true, 'M1: mutation tool calls feed path evidence');
  assert.equal(handlers.has('turn_end'), true, 'M1: turn outcomes feed lifecycle event evidence');
  assert.equal(handlers.has('context'), true, 'M1: the sticky block re-attaches on every LLM call');
  assert.equal(commands.has('devroutes'), true, 'M1: the evidence state machine is observable');

  const context = {
    cwd: repo,
    hasUI: true,
    sessionManager: { getBranch() { return entries; } },
    ui: { notify(message, level) { notifications.push({ message, level }); } },
  };
  await handlers.get('session_start')({ type: 'session_start', reason: 'startup' }, context);
  assert.equal(calls.filter((call) => call.command !== 'git').length, 7, 'session start must run health plus one dispatch-index load plus one gate-scope location resolution');
  assert.equal(entries.find((entry) => entry.customType === 'devrules-health')?.data.checks.length, 6);
  assert.equal(
    calls.some((call) => call.args?.[0] === 'idle' && call.args?.[1] === 'agent-status' && call.args?.[2] === '--json'),
    true,
    'the idle health probe must use the fast agent-status command, never the minutes-long status report',
  );
  skillDispatchMode = 'unsupported';
  const sourceLookupsBeforeUnsupportedDispatch = calls.filter((call) => call.args?.[0] === 'location' && call.args?.[1] === 'source').length;
  await handlers.get('session_start')({ type: 'session_start', reason: 'reload' }, context);
  const unsupportedDispatchHealth = entries.filter((entry) => entry.customType === 'devrules-health').at(-1).data.checks.find((check) => check.id === 'skill-dispatch');
  assert.equal(unsupportedDispatchHealth.status, 'degraded');
  assert.match(unsupportedDispatchHealth.detail, /stable-runtime-unsupported/);
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'location' && call.args?.[1] === 'source').length,
    sourceLookupsBeforeUnsupportedDispatch,
    'dispatch must not add a mutable-source lookup',
  );
  skillDispatchMode = 'current';
  healthProfileMode = 'unsupported';
  const callsBeforeLegacyHealth = calls.length;
  await handlers.get('session_start')({ type: 'session_start', reason: 'reload' }, context);
  const legacyHealthEntry = entries.filter((entry) => entry.customType === 'devrules-health').at(-1);
  assert.equal(calls.length - callsBeforeLegacyHealth, 7, 'profile compatibility may add one call beyond health and dispatch loading');
  assert.equal(
    legacyHealthEntry.data.checks.find((check) => check.id === 'skills-profile').mode,
    'legacy-status',
    JSON.stringify(legacyHealthEntry.data.checks),
  );
  assert.equal(notifications.some(({ message }) => /check\(s\) unavailable/.test(message)), false);
  healthProfileMode = 'crashed';
  const callsBeforeCrashedHealth = calls.length;
  await handlers.get('session_start')({ type: 'session_start', reason: 'reload' }, context);
  const crashedHealthEntry = entries.filter((entry) => entry.customType === 'devrules-health').at(-1);
  assert.equal(calls.length - callsBeforeCrashedHealth, 6, 'a real profile audit failure must not use the compatibility path');
  assert.equal(
    crashedHealthEntry.data.checks.find((check) => check.id === 'skills-profile').status,
    'failed',
  );
  assert.equal(notifications.some(({ message }) => /check\(s\) unavailable/.test(message)), false, 'health failures remain private observations');
  healthProfileMode = 'current';
  const resources = await handlers.get('resources_discover')({
    type: 'resources_discover', cwd: repo, reason: 'startup',
  }, context);
  assert.deepEqual(resources.skillPaths, [
    path.join(repo, 'fixture-authority', 'agent-reach'),
    path.join(repo, 'fixture-authority', 'code-reviewer'),
  ]);

  const routed = await handlers.get('before_agent_start')({
    type: 'before_agent_start',
    prompt: 'review the code diff for the adapter',
    systemPrompt: 'base prompt',
    systemPromptOptions: {},
  }, context);
  assert.match(routed.systemPrompt, /base prompt/);
  assert.match(routed.systemPrompt, /DevRules routing receipt/);
  assert.match(routed.systemPrompt, /before-edit-route -> workflows\/code-change\.md/);
  assert.match(routed.systemPrompt, /does not grant project trust/);
  assert.doesNotMatch(routed.systemPrompt, /DevRules skill routing receipt/, 'hot Skills use Pi native discovery without a duplicate receipt');
  assert.equal(entries.find((entry) => entry.customType === 'devrules-routing')?.data.receiptId, 'sha256:1234567890abcdef');

  routingMode = 'workflow';
  const exactWorkflowSkill = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'perform the governed implementation', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(exactWorkflowSkill.systemPrompt, /ui-design-standards/);
  assert.match(exactWorkflowSkill.systemPrompt, /SELECT long-novel-framework/);
  assert.match(exactWorkflowSkill.systemPrompt, /workflow-required/);
  assert(entries.some((entry) => entry.customType === 'devrules-workflow-plan'
    && entry.data.routes.some((route) => route.id === 'ui-design-standards')));

  routingMode = 'workflow-budget';
  const boundedWorkflowSkills = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'perform the bounded governed implementation', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(boundedWorkflowSkills.systemPrompt, /DevRules workflow dispatch budget/);
  assert.match(boundedWorkflowSkills.systemPrompt, /jax-novel-creation, novel-package-workflow/);
  assert.match(boundedWorkflowSkills.systemPrompt, /do not claim workflow fulfillment yet/i);
  routingMode = 'matched';

  const recommendCallsBeforeProduct = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length;
  const product = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '从产品需求规划到开发测试验收和发布', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(product.systemPrompt, /DevRules routing receipt/);
  assert.doesNotMatch(product.systemPrompt, /DevRules skill routing receipt/);
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length,
    recommendCallsBeforeProduct,
    'a selected devrules workflow must suppress noisy lazy Skill fallback',
  );

  routingMode = 'unsupported';
  legacyRoutingMode = true;
  const compatible = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'implement via old runtime', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(compatible.systemPrompt, /legacy-before-edit-route/);
  assert.match(compatible.systemPrompt, /legacy-script \(rolling-upgrade bridge\)/);
  const compatibilityEntry = entries.filter((entry) => entry.customType === 'devrules-routing').at(-1);
  assert.equal(compatibilityEntry.data.compatibilityMode, 'legacy-script');
  assert.match(compatibilityEntry.data.receiptId, /^sha256:[a-f0-9]{16}$/);
  legacyRoutingMode = false;

  routingMode = 'empty';
  const empty = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'hello', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.equal(empty, undefined, 'a no-match route must add no prompt noise');

  const fallback = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '最近有什么新消息', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.equal(fallback, undefined, 'hot low-confidence matches stay with Pi native Skill discovery');

  const cold = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '规划一部长篇小说的总纲和章纲', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(cold.systemPrompt, /SELECT long-novel-framework/);
  assert.match(cold.systemPrompt, /activation=cold/);

  const lazy = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '把 PRD 转成 Ralph TUI 任务', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(lazy.systemPrompt, /CANDIDATE ralph-tui-prd/);
  assert.match(lazy.systemPrompt, /lazy-catalog/);
  const recommendCallsAfterLazy = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length;
  const resolveCallsAfterLazy = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'dispatch' && call.args?.[2] === 'resolve').length;
  const lazyCached = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '把 PRD 转成 Ralph TUI 任务', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(lazyCached.systemPrompt, /CANDIDATE ralph-tui-prd/, 'a cached lazy query must render the same receipt');
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length,
    recommendCallsAfterLazy,
    'a repeated lazy query must hit the per-query cache without respawning recommend',
  );
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'dispatch' && call.args?.[2] === 'resolve').length,
    resolveCallsAfterLazy,
    'a repeated lazy query must not re-resolve skills',
  );
  sealedCatalogVersion = 2;
  await handlers.get('session_start')({ type: 'session_start', reason: 'reload' }, context);
  const recommendCallsBeforeCatalogChange = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length;
  const lazyAfterCatalogChange = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '把 PRD 转成 Ralph TUI 任务', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(lazyAfterCatalogChange.systemPrompt, /CANDIDATE ralph-tui-prd/);
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length,
    recommendCallsBeforeCatalogChange + 1,
    'a full sealed-catalog change must invalidate lazy receipts even when the profiled closure digest is unchanged',
  );
  const explicitOnly = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: '一般性评估', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.equal(explicitOnly, undefined, 'explicit-only Skills must not enter lazy candidates');

  routingMode = 'empty';
  await commands.get('devrules-skill').handler('audit the skill catalog and manifest', context);
  assert.equal(userMessages.length, 1);
  assert.match(userMessages[0], /jax-skill-index/);
  await commands.get('devrules-skill').handler('最近有什么新消息', context);
  assert.equal(userMessages.length, 2);
  assert.match(userMessages[1], /low-confidence DevRules candidates/);
  assert.match(userMessages[1], /agent-reach/);
  const recommendCallsBeforeRalphCommand = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length;
  const resolveCallsBeforeRalphCommand = calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'dispatch' && call.args?.[2] === 'resolve').length;
  await commands.get('devrules-skill').handler('把 PRD 转成 Ralph TUI 任务', context);
  assert.equal(userMessages.length, 3);
  assert.match(userMessages[2], /ralph-tui-prd/);
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'recommend').length,
    recommendCallsBeforeRalphCommand,
    'the command path must reuse the cached lazy receipt',
  );
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'skills' && call.args?.[1] === 'dispatch' && call.args?.[2] === 'resolve').length,
    resolveCallsBeforeRalphCommand,
    'the command path must not re-resolve cached skills',
  );

  routingMode = 'missing';
  const missing = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'hello', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.equal(missing, undefined, 'a repository without devrules must remain unaffected');

  routingMode = 'invalid';
  const diagnostic = await handlers.get('before_agent_start')({
    type: 'before_agent_start', prompt: 'hello', systemPrompt: 'base prompt', systemPromptOptions: {},
  }, context);
  assert.match(diagnostic.systemPrompt, /DevRules adapter diagnostic/);
  assert.match(diagnostic.systemPrompt, /Do not claim DevRules route compliance/);

  routingMode = 'empty';
  await commands.get('devrules-skill').handler('audit the skill catalog and manifest', context);
  await handlers.get('session_start')({ type: 'session_start', reason: 'reload' }, context);
  assert.match(routingService.continuationContext(), /SELECT jax-skill-index/, 'reload must restore the compatible Skill receipt');
  assert.match(
    routingService.continuationContext('规划一部长篇小说的总纲和章纲'),
    /SELECT long-novel-framework/,
    'a cold Goal objective must replace an unrelated restored Skill receipt',
  );
  assert.equal(routingService.continuationContext('review the current code diff'), '', 'hot Goal objectives rely on Pi native Skill discovery');
  await commands.get('devrules-status').handler('', context);
  assert.ok(notifications.some(({ message }) => /last route sha256:0000000000000000/.test(message)));
  assert.ok(notifications.some(({ message }) => /last skill sha256:/.test(message)), 'a hot objective must not erase the remembered cold Skill receipt');
  assert.equal(routingService.lastSkillReceipt()?.selected?.[0]?.skillId, 'long-novel-framework', 'the hot turn preserved the most recent cold route');

  // Execution-guarantee M1: mid-task evidence flows through the extension
  // handlers into the routing state machine and the sticky context block.
  // M3: the compiled gate guard arms in observe mode — a destructive command
  // records a gate-audit entry without blocking (enforce is a later human
  // graduation recorded in the rule frontmatter).
  assert.ok(fs.existsSync(path.join(repo, 'hooks', 'gate-registry.json')), 'M3: the compiled gate registry ships with the template');
  const gateObserveBefore = entries.filter((entry) => entry.customType === 'devrules-gate-audit').length;
  const gateObserve = await handlers.get('tool_call')({
    type: 'tool_call', toolName: 'bash', input: { command: 'git push --force origin main' },
  }, context);
  assert.equal(gateObserve, undefined, 'observe mode never blocks');
  assert.equal(
    entries.filter((entry) => entry.customType === 'devrules-gate-audit').length,
    gateObserveBefore + 1,
    'a gate hit must persist an audit entry',
  );
  const gateEntry = entries.filter((entry) => entry.customType === 'devrules-gate-audit').at(-1);
  assert.equal(gateEntry.data.ruleId, 'git-multi-device-sync');
  assert.equal(gateEntry.data.action, 'observed');
  assert.equal(gateEntry.data.mode, 'observe');

  routingMode = 'matched';
  const evidenceQueryCallsBefore = calls.filter((call) => call.args?.[0] === 'routing' && call.args?.includes('--path')).length;
  await handlers.get('tool_call')({
    type: 'tool_call',
    toolCallId: 'edit-path',
    toolName: 'edit',
    input: { path: path.join(repo, 'IosApp', 'IosApp.entitlements'), edits: [{ oldText: 'a', newText: 'b' }] },
  }, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    calls.filter((call) => call.args?.[0] === 'routing' && call.args?.includes('--path')).length,
    evidenceQueryCallsBefore + 1,
    'novel path evidence must trigger an authoritative routing query with --path',
  );
  const pathEvidenceCall = calls.filter((call) => call.args?.[0] === 'routing' && call.args?.includes('--path')).at(-1);
  assert.equal(
    pathEvidenceCall.args[pathEvidenceCall.args.indexOf('--path') + 1],
    'IosApp/IosApp.entitlements',
    'absolute tool paths must be normalized to repo-relative routing evidence',
  );
  const evidenceEntry = entries.filter((entry) => entry.customType === 'devrules-routing').at(-1);
  assert.equal(evidenceEntry.data.via, 'evidence', 'evidence receipts are persisted with their origin');

  const contextPatch = await handlers.get('context')({ type: 'context', messages: [{ role: 'user', content: 'continue' }] }, context);
  assert.ok(contextPatch.messages.length === 2, 'the sticky block is appended at the message tail');
  assert.match(contextPatch.messages.at(-1).content, /^<devrules-evidence-routing/);
  assert.match(contextPatch.messages.at(-1).content, /Read in dependency order:/);
  const contextRepatch = await handlers.get('context')({ type: 'context', messages: contextPatch.messages }, context);
  assert.equal(
    contextRepatch.messages.filter((message) => String(message.content || '').startsWith('<devrules-evidence-routing')).length,
    1,
    're-patching replaces the sticky message instead of duplicating it',
  );

  await handlers.get('turn_end')({
    type: 'turn_end',
    message: { role: 'assistant', stopReason: 'stop' },
    toolResults: [{ toolCallId: 'c1', toolName: 'bash', isError: true }],
  }, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(
    calls.some((call) => call.args?.[0] === 'routing' && call.args?.includes('--event') && call.args?.includes('on_failure')),
    'a failed tool result must route the on_failure catalog event',
  );
  assert.equal(
    calls.some((call) => call.args?.[0] === 'routing' && call.args?.includes('--event') && call.args?.includes('after_code_change')),
    false,
    'a failed mutation attempt must not emit after_code_change',
  );

  await handlers.get('tool_call')({
    type: 'tool_call', toolCallId: 'edit-success', toolName: 'edit',
    input: { path: 'src/success.ts', edits: [{ oldText: 'a', newText: 'b' }] },
  }, context);
  await handlers.get('turn_end')({
    type: 'turn_end',
    message: { role: 'assistant', stopReason: 'stop' },
    toolResults: [{ toolCallId: 'edit-success', isError: false }],
  }, context);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(
    calls.some((call) => call.args?.[0] === 'routing' && call.args?.includes('--event') && call.args?.includes('after_code_change')),
    'a confirmed successful mutation must emit after_code_change',
  );

  await commands.get('devroutes').handler('', context);
  assert.ok(notifications.some(({ message }) => /evidence routing: \d+ selected/.test(message)), '/devroutes reports the state machine status');

  const rendered = renderRoutingContext({
    schemaVersion: 1,
    status: 'ambiguous',
    routes: [],
    requiredReads: [],
    unresolved: ['choice'],
    receiptId: 'sha256:fedcba0987654321',
    interpretation: { status: 'ambiguous', ambiguities: [{ heard: 'x' }] },
  });
  assert.match(rendered, /do not guess a route/);
  process.stdout.write('Pi global routing extension selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`Pi global routing extension selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
