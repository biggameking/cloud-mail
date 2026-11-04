#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

const [
  alwaysReadme,
  firstPrinciples,
  workflowManagement,
  accessMode,
  codeChange,
  debugRootCause,
  architectureReview,
  productArchitecture,
  productionChange,
  productionGovernance,
  credentialLeaf,
  evolutionReview,
  simulatorOwnership,
  gameDevelopment,
  designAudit,
  designAcceptance,
  initializeWorkflow,
  workspaceInitialization,
  scriptGovernance,
  templatePromotion,
] = await Promise.all([
  read('always-readme.md'),
  read('rules/first-principles-development.md'),
  read('rules/workflow-management.md'),
  read('rules/agent-access-mode-authorization.md'),
  read('workflows/code-change.md'),
  read('workflows/debug-root-cause.md'),
  read('workflows/architecture-change-review.md'),
  read('workflows/product-architecture-review.md'),
  read('workflows/production-change.md'),
  read('rules/production-change-governance.md'),
  read('workflows/developer-service-api-credential-automation.md'),
  read('workflows/devrules-evolution-review.md'),
  read('rules/ios-simulator-ownership.md'),
  read('rules/game-development.md'),
  read('templates/design-ui-audit.md'),
  read('templates/design-acceptance.md'),
  read('workflows/devrules-initialize.md'),
  read('templates/devrules/workspace-initialization.md'),
  read('rules/script-governance.md'),
  read('workflows/devrules-template-promotion.md'),
]);

assert.match(
  alwaysReadme,
  /A failed gate is evidence to repair within scope, not a reason to stop all/,
);
assert.match(alwaysReadme, /rerun failed proof, then resume the parent task/);
assert.match(alwaysReadme, /Pause only a real protected action/);
assert.match(alwaysReadme, /never weaken checks/i);
assert.match(alwaysReadme, /Preserve other tasks' bytes,\s+sessions, processes and resources/);
assert.match(alwaysReadme, /A locked desktop pauses GUI-dependent actions only/);
assert.match(alwaysReadme, /Evidence review is Agent-owned/i);
assert.match(alwaysReadme, /no default human\s+sign-off is required for evidence or advisory checkpoints/i);
assert.match(alwaysReadme, /Use available host approval directly for already-authorized routine work/i);
assert.match(alwaysReadme, /Machine-observable decisions use deterministic owners; conflicts stay explicit/i);

for (const blockerClass of [
  'in-scope and repairable',
  'transient or external-state dependent',
  'authority or decision gated',
  'unresolved after diagnosis',
]) {
  assert.match(firstPrinciples, new RegExp(blockerClass));
}
assert.match(firstPrinciples, /## Deterministic Control Boundary/);
assert.match(firstPrinciples, /## Authorization Before Formalization/);
assert.match(firstPrinciples, /## Product-First Phase Boundary/);
assert.match(firstPrinciples, /simulator\/emulator runs, or a local renderer/);
assert.match(firstPrinciples, /That pending\s+claim may gate only its own transition/);
assert.match(firstPrinciples, /Reopen the downstream attempt only when new evidence or authority changes its\s+attempt key/);
assert.match(firstPrinciples, /Do not delegate to model judgment/);
assert.match(firstPrinciples, /consequential transitions must be\s+represented as explicit evidence/i);
assert.match(firstPrinciples, /## Conflict Preservation Contract/);
assert.match(firstPrinciples, /Do not\s+average incompatible requirements/i);
assert.match(firstPrinciples, /stop only the affected decision or action/i);
assert.match(firstPrinciples, /Report terminal `blocked` only when/);
assert.match(firstPrinciples, /Repairing a task-owned prerequisite or local defect is part of the task/s);
assert.match(firstPrinciples, /Never clear a blocker by:/);
assert.match(firstPrinciples, /## Session Continuity Contract/);
assert.match(firstPrinciples, /pause only Computer Use\/Accessibility\/foreground-window actions/);
assert.match(firstPrinciples, /## Verification Modality, Goal Continuity, And Phase Review Contract/);
assert.match(firstPrinciples, /For planning and verification at any task size/i);
assert.match(firstPrinciples, /Agent-operated CLI, API, browser, UI, Simulator\/emulator/i);
assert.match(firstPrinciples, /Do not add “ask the user to test\/check\/confirm manually” as a default/i);
assert.match(firstPrinciples, /genuinely human-only or physical-device-only property/i);
assert.match(firstPrinciples, /Mark only the protected action\s+pending/i);
assert.match(firstPrinciples, /Quality or evidence review/);
assert.match(firstPrinciples, /Advisory or preference review/);
assert.match(firstPrinciples, /Protected authority or material decision/);
assert.match(firstPrinciples, /Do not poll the user,[\s\S]*repeat the question/i);
assert.match(firstPrinciples, /User inattention is expected in unattended execution/i);

assert.match(workflowManagement, /`gate` pauses the named transition or mutation/);
assert.match(workflowManagement, /It\s+does not terminate safe diagnosis/);
assert.match(workflowManagement, /For any `blocked` or failed-gate outcome/);

assert.match(accessMode, /Permission-related blockers/);
assert.match(accessMode, /correct the invocation[\s\S]*rerun the failed action, and continue/);
assert.match(codeChange, /When required evidence fails, do not end the task at the first gate/);
assert.match(codeChange, /rerun the exact\s+failed command/);
assert.match(debugRootCause, /remediation path for failed gates and returned\s+`blocked` states/);
assert.match(debugRootCause, /return to the caller workflow and continue/);
assert.match(debugRootCause, /Caller continuity and side-branch containment/);
assert.match(debugRootCause, /must not change the\s+active Codex\/ChatGPT Desktop route/);
assert.doesNotMatch(architectureReview, /Stop when its verdict is `blocked`/);
assert.match(architectureReview, /stop only the affected structural implementation/);
assert.match(productArchitecture, /A blocked verdict stops only\s+the affected structural decision or implementation/);
assert.match(productionChange, /blocks the release transition, not the\s+diagnostic task/);
assert.match(productionGovernance, /protected Production transition remains\s+closed, but diagnosis and authorized remediation continue/);
assert.match(credentialLeaf, /A `blocked`\s+return ends only this bounded leaf attempt/);
assert.match(evolutionReview, /When changing blocker or gate behavior, audit every rule\/workflow occurrence/);
assert.match(simulatorOwnership, /A lock screen pauses only GUI\/Accessibility and foreground/);
assert.match(simulatorOwnership, /Never inject credentials or bypass\s+the lock screen/);
assert.match(gameDevelopment, /Agent-operated representative\s+play path/i);
assert.doesNotMatch(gameDevelopment, /manual play checks pass/i);
assert.match(designAudit, /每项都绑定 surface、状态与证据/);
assert.match(designAudit, /截图不能单独证明交互或可访问性/);
assert.doesNotMatch(designAudit, /人工排查仍是主力/);
assert.match(designAcceptance, /automated or\s+Agent-operated inspection path/i);
assert.doesNotMatch(designAcceptance, /automated\/manual/i);
assert.match(initializeWorkflow, /does not\s+require a human checkpoint/i);
assert.match(workspaceInitialization, /individual Agent inspection/i);
assert.match(scriptGovernance, /does not create a human checkpoint/i);
assert.match(templatePromotion, /Resolve conflicts through explicit semantic review/i);

const governed = [];
for (const directory of ['rules', 'workflows']) {
  const names = (await fs.readdir(path.join(root, directory)))
    .filter((name) => name.endsWith('.md'))
    .sort();
  for (const name of names) {
    const relativePath = path.join(directory, name);
    const content = await read(relativePath);
    if (!/^enforcement: (hard|gate)$/m.test(content)) continue;
    governed.push(relativePath);
    assert.match(content, /^ownership: /m, `${relativePath} must declare ownership`);
    assert.match(content, /^decision_owner: /m, `${relativePath} must declare a decision owner`);
    assert.doesNotMatch(
      content,
      /Stop when its verdict is `blocked`/,
      `${relativePath} must not terminate blindly on a blocked verdict`,
    );
  }
}

assert(
  governed.length >= 25,
  `expected to audit the complete hard/gate surface, found only ${governed.length} documents`,
);

console.log(`blocker resolution governance selftest: PASS (${governed.length} hard/gate documents audited)`);
