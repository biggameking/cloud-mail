#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const [rootAgents, alwaysReadme, agentEntryRule, promptManagement, modelRouting, modelBoundary, projectEntry, globalEntry] = await Promise.all([
  fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'),
  fs.readFile(path.join(root, 'always-readme.md'), 'utf8'),
  fs.readFile(path.join(root, 'rules', 'agent-entry-priority.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates', 'ai', 'prompt-management.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates', 'ai', 'model-routing.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates', 'devrules', 'model-support.md'), 'utf8'),
  fs.readFile(path.join(root, 'scripts', 'devrules-lib', 'project-entry-files.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'scripts', 'global-devrules.mjs'), 'utf8'),
]);

assert.match(rootAgents, /always-readme\.md/);
assert.match(agentEntryRule, /Shared rules flow one way/);
assert.match(agentEntryRule, /Never make devrules route back through an entry file/);
assert.match(promptManagement, /## Lean Prompt Contract/);
assert.match(promptManagement, /Give each instruction once/);
assert.match(promptManagement, /task completion,[\s\S]*evidence completeness,[\s\S]*approval correctness/);
assert.match(modelRouting, /## Capability-Gated Execution/);
assert.match(modelRouting, /portable fallback/);

for (const [name, content] of [
  ['template AGENTS entry', rootAgents],
  ['always-readme', alwaysReadme],
  ['project entry adapter', projectEntry],
  ['global entry adapter', globalEntry],
]) {
  assert.doesNotMatch(content, /reasoning\.mode|programmatic_tool_calling|allowed_callers|reasoning\.context/, `${name} must stay model-neutral`);
}

assert.match(modelBoundary, /user and host retain final control/i);
assert.match(modelBoundary, /Approved Delivery Profile/);
assert.match(modelBoundary, /gpt-5\.6-sol[\s\S]*xhigh/);
assert.match(modelBoundary, /gpt-5\.6-sol[\s\S]*medium/);
assert.match(modelBoundary, /gpt-5\.6-luna[\s\S]*max/);
assert.match(modelBoundary, /gpt-5\.6-luna[\s\S]*high/);
assert.match(modelBoundary, /Detailed delivery owns most actual coding/i);
assert.match(modelBoundary, /Luna `high` is allowed only when the task is deterministic/i);
assert.match(modelBoundary, /lower effort never reduces\s+tests, review scope, or completion evidence/i);
assert.match(modelBoundary, /technical skeleton plus the\s+minimum critical vertical slice/i);
assert.match(modelBoundary, /dependency-ordered, acceptance-backed implementation plan/i);
assert.match(modelBoundary, /fresh Sol `xhigh`[\s\S]*read-only audit/i);
assert.match(modelBoundary, /Sol `medium` owns the remediation batch/i);
assert.match(modelBoundary, /delegate only local mechanical P2\/P3 fixes\s+to Luna `high`/i);
assert.match(modelBoundary, /not spend this audit cycle on every\s+commit/i);
assert.match(modelBoundary, /Cost And Quality Observation Loop/);
assert.match(modelBoundary, /30 days or 8–12 accepted major modules/i);
assert.match(modelBoundary, /Any resulting model\/effort mapping change still requires\s+the explicit approval/i);
assert.match(modelBoundary, /cost-quality rationale/i);
assert.match(modelBoundary, /explicit user approval before changing the approved profile/i);
assert.match(modelBoundary, /direct per-task user selection outranks/i);
assert.match(modelBoundary, /product architecture decisions owned by that\s+project/);
assert.match(alwaysReadme, /Do not invent scope or approval gates/i);
assert.match(alwaysReadme, /Full access grants routine scoped execution, not new scope/i);
assert.match(modelBoundary, /## Runtime Effort Calibration/);
assert.match(modelBoundary, /Do not pause low-risk work merely because the selected\s+effort is higher/);
assert.match(modelBoundary, /Pause only a protected high-risk mutation/);
assert.match(modelBoundary, /do not\s+infer it or manufacture a mismatch warning/);
assert.match(modelBoundary, /never chooses[\s\S]*inside the product being built/i);
await assert.rejects(
  fs.access(path.join(root, 'templates', 'ai', 'model-overlays', 'openai-gpt-5.6.md')),
  /ENOENT/,
  'shared devrules must not ship a GPT-5.6 request-parameter overlay',
);

console.log('prompt governance selftest: PASS');
