#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The lifecycle workflow and its phase-profile companion form one owner family.
const workflow = [
  await fs.readFile(path.join(root, 'workflows', 'product-development-lifecycle.md'), 'utf8'),
  await fs.readFile(path.join(root, 'workflows', 'product-lifecycle-phase-profiles.md'), 'utf8'),
].join('\n');
const fullRepositoryAudit = await fs.readFile(
  path.join(root, 'workflows', 'full-repository-audit.md'),
  'utf8',
);
const continuation = await fs.readFile(
  path.join(root, 'workflows', 'error-continue.md'),
  'utf8',
);
const codexTaskTransition = await fs.readFile(
  path.join(root, 'workflows', 'codex-task-transition.md'),
  'utf8',
);
const productArchitecture = await fs.readFile(
  path.join(root, 'workflows', 'product-architecture-review.md'),
  'utf8',
);
const productArchitectureBrief = await fs.readFile(
  path.join(root, 'templates', 'product-architecture-brief.md'),
  'utf8',
);
const alwaysReadme = await fs.readFile(path.join(root, 'always-readme.md'), 'utf8');
const outcomeEvidenceGovernance = await fs.readFile(
  path.join(root, 'rules', 'outcome-evidence-governance.md'),
  'utf8',
);
const productRouting = JSON.parse(
  await fs.readFile(path.join(root, 'routing', 'domains', 'product-design.json'), 'utf8'),
);
const rootRouting = JSON.parse(
  await fs.readFile(path.join(root, 'routing', 'root.json'), 'utf8'),
);

assert.match(workflow, /^---\n/);
assert.match(workflow, /ownership:\s*shared/);
assert.match(workflow, /activation:\s*conditional/);
assert.match(workflow, /enforcement:\s*gate/);
assert.match(workflow, /maturity:\s*validated/);
assert.match(workflow, /evidence_basis:\s*retrospective:long-horizon-cross-phase-delivery-2026-08-02/);
assert.match(workflow, /A phase is an acceptance boundary, not an automatic conversation boundary/i);
assert.match(workflow, /continue developing or iterating until the complete product is launch-ready/i);
assert.match(workflow, /broad enough to span\s+multiple context windows or sessions/i);
assert.match(workflow, /A PRD, roadmap,\s+phase name, acceptance checklist/i);
assert.match(workflow, /original task that establishes the complete-product outcome is the\s+initiative anchor/i);
assert.match(workflow, /authorized cross-phase initiative/i);
assert.match(workflow, /labels below are useful vocabulary, not a required\s+state machine/i);
assert.match(workflow, /cross_phase[\s\S]*uncertain/);
assert.match(workflow, /Discovery, definition, de-risking[\s\S]*do not use them as the default task boundaries/i);
assert.match(workflow, /Project-native profile[\s\S]*Specialist devrules profile[\s\S]*Generic 5\+1 fallback/i);
assert.match(workflow, /Resolve Product Family And Surface Shape/);
assert.match(workflow, /\$plan-game-production[\s\S]*Desktop product[\s\S]*Native mobile product[\s\S]*Web product[\s\S]*WeChat Mini Program[\s\S]*Multi-platform product/i);
assert.match(workflow, /\$plan-game-production[\s\S]*\$run-game-production[\s\S]*\$develop-game[\s\S]*\$integrate-game-production-tools/i);
assert.match(workflow, /Map generic product concerns[\s\S]*do not create a parallel P0-P5 state ledger/i);
assert.match(workflow, /user-approved delivery class[\s\S]*model-support\.md/i);
assert.match(workflow, /Cost-Aware Module Delivery And Audit Gate/);
const modelSupport = await fs.readFile(path.join(root, 'templates/devrules/model-support.md'), 'utf8');
assert.match(workflow, /model-support\.md` is the sole owner/);
assert.doesNotMatch(workflow, /Sol `(?:medium|xhigh)`|Luna `(?:high|max)`/);
assert.match(modelSupport, /Luna owns that work/);
assert.match(modelSupport, /Deterministic mechanical delivery[\s\S]*bounded, reversible/);
assert.match(modelSupport, /Minimal foundation and core slice[\s\S]*technical skeleton/);
assert.match(workflow, /major module[\s\S]*not one file,[\s\S]*every commit/i);
assert.match(workflow, /independent reviewer performs a read-only audit/i);
assert.match(workflow, /remediation owner controls triage and final acceptance/i);
assert.match(workflow, /delegate only\s+explicitly local, mechanical P2\/P3 repairs under the canonical profile/i);
assert.match(workflow, /Accept the module[\s\S]*release-blocking findings are resolved/i);
assert.match(workflow, /Creating\s+or dispatching a task requires current user authorization and host support/i);
assert.match(workflow, /Do not relabel the\s+implementer's self-review as independent acceptance/i);
assert.match(modelSupport, /30 days or 8–12 accepted major modules/i);
assert.match(workflow, /never a silent model or effort change/i);
assert.match(fullRepositoryAudit, /local remediation request does not authorize\s+commit, push or release/i);
assert.match(fullRepositoryAudit, /No network or push permission is\s+required/i);
assert.match(fullRepositoryAudit, /In this launch lane, record pre-audit input[\s\S]*push accepted fixes, verify remote inclusion/i);
assert.match(fullRepositoryAudit, /uncommitted local\s+review[\s\S]*without advancing a commit anchor/i);
assert.match(fullRepositoryAudit, /Local acceptance never\s+advances a launch anchor/i);
assert.match(workflow, /Delivery class and observed model\/effort evidence/i);
assert.match(workflow, /Major-module economics[\s\S]*audit yield[\s\S]*reopened\/escaped defects/i);
assert.match(workflow, /Web-A = 0-1[\s\S]*Web-B = 2[\s\S]*Web-C = 3-4[\s\S]*Web-D = 5[\s\S]*Web-E = 6/);
assert.match(workflow, /P0 - Audit And Execution Plan/);
assert.match(workflow, /P1 - Product Foundation And Experience Framework/);
assert.match(workflow, /P2 - Core Functionality And Minimum Viable Loop/);
assert.match(workflow, /P3 - Business Expansion And External Integrations/);
assert.match(workflow, /P4 - System Hardening And Release Readiness/);
assert.match(workflow, /P5 - Release, Operate, And Learn/);
assert.match(workflow, /### Apple Beta Entry Boundary/);
assert.match(workflow, /planned core capability\/module matrix is complete/);
assert.match(workflow, /prototype, demo, placeholder, or mostly mocked journey is insufficient/);
assert.match(workflow, /Beta Entry Candidate[\s\S]*not a formal release candidate/i);
assert.match(workflow, /default Apple\s+lifecycle waits for audit\/freeze and a formal candidate before store creative/i);
assert.match(workflow, /Compact Phase Goal Card/);
assert.match(workflow, /error-continue\.md/);
assert.match(workflow, /Initiative anchor[\s\S]*Phase goal[\s\S]*Work plan/i);
assert.match(workflow, /refine it as evidence changes[\s\S]*traceable to the\s+initiative anchor/i);
assert.match(workflow, /Ask the user or project owner[\s\S]*materially different\s+product outcome/i);
assert.match(workflow, /core-source coherence gate[\s\S]*before dependent planning or implementation/i);
assert.match(workflow, /Do not ask the user merely because documents disagree/i);
assert.match(workflow, /No unresolved core-source conflict controls the first implementation phase/i);
assert.match(productArchitecture, /## Core-source coherence gate/);
assert.match(productArchitecture, /Evidence-resolvable defect[\s\S]*Material product choice/i);
assert.match(
  productArchitectureBrief,
  /## 4\. Core-source coherence and material conflicts[\s\S]*Source updates/i,
);
assert.match(workflow, /continue in the same task[\s\S]*compact or refresh in place[\s\S]*same-phase recovery handoff/i);
assert.match(workflow, /Product Or Feature-Module Acceptance Matrix/);
assert.match(workflow, /For a small phase, a concise list of observable acceptance evidence is enough/i);
assert.match(workflow, /## User-Visible Phase And Candidate Delta/);
assert.match(workflow, /what changed for the user, operator, or product behavior/i);
assert.match(workflow, /tests, receipts, audit documents[\s\S]*did \*\*not\*\* change the product/i);
assert.match(workflow, /If no product behavior changed, say so plainly/i);
assert.match(workflow, /phase\s+number, elapsed time, file count, commit count, test count[\s\S]*cannot substitute for this delta/i);
assert.match(workflow, /outcome-evidence-governance\.md/i);
assert.match(workflow, /candidate observations[\s\S]*observation\s+method capable of reaching[\s\S]*counterevidence/i);
assert.match(workflow, /Continuation intent:[\s\S]*Task span:[\s\S]*Same-phase context strategy:[\s\S]*Lifecycle transition:/i);
assert.match(workflow, /Only when reliable progression requires a fresh task[\s\S]*task creation is authorized and supported[\s\S]*complete the current\s+task/i);
assert.match(workflow, /phase-exit reconciliation[\s\S]*before completing the native Goal or ending\s+the turn/i);
assert.match(workflow, /empty ready\s+queue or completed phase Goal never proves the Initiative complete/i);
assert.match(workflow, /devrules lifecycle handoff dispatch[\s\S]*confirm[\s\S]*enter/i);
assert.match(workflow, /Read-Only Development Flow Overview/i);
assert.match(workflow, /devrules lifecycle overview --repo <repo> --json/i);
assert.match(workflow, /does not create a Topic[\s\S]*second source of truth/i);
assert.match(workflow, /Private Recovery Evidence Loop/i);
assert.match(workflow, /lifecycle observation start[\s\S]*lifecycle observation finish/i);
assert.match(workflow, /hashed repository identity[\s\S]*never[\s\S]*raw conversation text/i);
assert.match(workflow, /version difference is evidence[\s\S]*not proof of causation/i);
assert.match(workflow, /must be derived from[\s\S]*real observations[\s\S]*do not add a visualization layer/i);
assert.match(workflow, /semantic `hostAction`[\s\S]*unchanged repeat[\s\S]*no second host action/i);
assert.match(workflow, /not another lifecycle[\s\S]*goal layer[\s\S]*private `0600` lifecycle/i);
assert.match(workflow, /surface policy plus user authority[\s\S]*Technical\s+presence alone must not set `hostCapabilities\.createTask` to true/i);
assert.match(workflow, /If task creation or handoff is unavailable[\s\S]*Do not claim a successor exists[\s\S]*revalidate before continuing/i);
assert.match(workflow, /normal convergence point for a newer devrules release or host\s+contract/i);
assert.match(workflow, /Render the user-visible phase and candidate delta/i);
assert.match(
  workflow,
  /full-repository audit still performs its\s+complete architecture review[\s\S]*not to serve as the first architecture-design pass/i,
);
assert.doesNotMatch(workflow, /(?:React|Vue|Angular|Next\.js|Flutter)\s+(?:is|required|must|default)/i);
assert.match(
  fullRepositoryAudit,
  /For the first full audit, execute all five gates, classify 100% of the in-scope\s+inventory/i,
);
assert.match(fullRepositoryAudit, /Neither changed SHA, file count nor receipt age[\s\S]*reason to rerun the full suite or all five gates/i);
assert.match(fullRepositoryAudit, /Advance `lastAcceptedAuditCommit` only after the delta passes[\s\S]*retain the previous accepted anchor/i);
assert.match(
  fullRepositoryAudit,
  /Repair every\s+release-blocking or accepted finding[\s\S]*Front-loading architecture[\s\S]*never exempts architecture from the full audit/i,
);

assert.match(alwaysReadme, /product-development-lifecycle\.md/);
assert.match(alwaysReadme, /keeps bounded work here/i);
assert.match(alwaysReadme, /revalidate accepted phases in-session or hand\s+off when continuity needs it/i);
assert.match(
  alwaysReadme,
  /Core product-source conflict[\s\S]*product-architecture-review\.md[\s\S]*project-truth-continuity\.md/i,
);
assert.match(alwaysReadme, /outcome-evidence-governance\.md/i);
assert.match(outcomeEvidenceGovernance, /evidence-only delta[\s\S]*cannot complete a phase/i);
assert.match(outcomeEvidenceGovernance, /producer[\s\S]*evaluator[\s\S]*gate/i);
assert.match(outcomeEvidenceGovernance, /appropriate modality[\s\S]*counterevidence reconciliation/i);
assert.match(outcomeEvidenceGovernance, /evidence directory is a candidate input store/i);

assert.match(continuation, /same-phase continuation[\s\S]*next-phase lifecycle handoff[\s\S]*same-phase recovery handoff/i);
assert.match(continuation, /Lifecycle Context/);
assert.match(continuation, /Repository State/);
assert.match(continuation, /Authoritative Sources/);
assert.match(continuation, /Phase exit criteria and their exact evidence/i);
assert.match(continuation, /Ready-To-Use Continuation Prompt/);
assert.match(continuation, /Choose Same-Phase Recovery Or Lifecycle Dispatch/);
assert.match(continuation, /Continue same task[\s\S]*Compact in place[\s\S]*Same-phase recovery handoff[\s\S]*Next-phase lifecycle handoff/i);
assert.match(continuation, /Confirm the host-returned task identifier and goal/i);
assert.match(continuation, /Do not ask the user to copy, paste, or\s+recreate a task/i);
assert.match(continuation, /surface policy plus user authority allow it now[\s\S]*mere presence is not authorization/i);
assert.match(continuation, /For same-phase recovery, do not create a new task merely because the host can/i);
assert.match(continuation, /If next-phase task\s+creation is unavailable[\s\S]*without beginning\s+the successor phase/i);
assert.match(continuation, /devrules location audit --json/);
assert.match(codexTaskTransition, /VALID_ENVELOPE[\s\S]*EXACT_PROJECT_RESOLVED[\s\S]*CREATE_REQUESTED_ONCE[\s\S]*READY_WITH_REAL_THREAD_ID[\s\S]*NAVIGATED_AND_ENTERED[\s\S]*COMPACT_PAYLOAD_SENT_ONCE/);
assert.match(codexTaskTransition, /list_projects[\s\S]*create_thread[\s\S]*clientThreadId[\s\S]*real `threadId`[\s\S]*codex_app__navigate_to_codex_page/);
assert.match(codexTaskTransition, /never duplicate creation[\s\S]*do not run the next phase in the source task/i);

const lifecycleRoute = productRouting.nodes.find(({ id }) => id === 'product-development-lifecycle');
assert(lifecycleRoute, 'product-development-lifecycle route must exist');
assert.equal(lifecycleRoute.impactScope, 'cross-domain');
assert.equal(lifecycleRoute.enforcement, 'gate');
assert.equal(
  lifecycleRoute.workflows.find(({ primary }) => primary)?.target,
  'product-development-lifecycle.md',
);
assert.equal(
  lifecycleRoute.workflows.find(({ target }) => target === 'error-continue.md')?.activation,
  'conditional',
);
assert.equal(
  lifecycleRoute.read.find(({ target }) => target === 'devrules/templates/devrules/model-support.md')?.activation,
  'always',
);
assert.equal(
  lifecycleRoute.read.find(({ target }) => target === 'devrules/rules/outcome-evidence-governance.md')?.activation,
  'always',
);
const productDomain = rootRouting.domains.find(({ id }) => id === 'product-design');
assert(productDomain, 'product-design root domain must exist');
assert.match(productDomain.signals.promptPatterns.join('\n'), /从零到一/);
assert.match(productDomain.signals.promptPatterns.join('\n'), /multi\[- \]session/);
assert.match(productDomain.signals.promptPatterns.join('\n'), /微调/);
const longHorizonDomain = rootRouting.domains.find(({ id }) => id === 'long-horizon-coordination');
assert(longHorizonDomain, 'long-horizon-coordination root domain must exist');
assert.match(longHorizonDomain.signals.promptPatterns.join('\n'), /codex_delegation/);
const delegationRoute = JSON.parse(
  await fs.readFile(path.join(root, 'routing', 'domains', 'long-horizon-coordination.json'), 'utf8'),
).nodes.find(({ id }) => id === 'codex-task-transition');
assert(delegationRoute, 'codex-task-transition route must exist');
assert.equal(delegationRoute.activation, 'explicit');
assert.equal(delegationRoute.enforcement, 'gate');
assert.equal(delegationRoute.side_effects, 'external');
assert.deepEqual(delegationRoute.requires, []);
assert.equal(delegationRoute.workflows.find(({ primary }) => primary)?.target, 'codex-task-transition.md');

const routeCases = [
  {
    prompt: '基于 docs/execution-plan/ 目录下的详细规划，以及 PRD 的产品需求，对比当前实际开发进度，自行设立目标、持续开发迭代直至整个产品完整可上线水准。需要先基于 docs/design-materials 目录下的设计文件建立整个项目的 UI 标准与工作流，所有 UI 统一继承该标准。过程中做好阶段性的 git commit 和 push，直至产品达到可上线的商用水准。',
    include: ['product-development-lifecycle', 'ui-design-standards'],
    exclude: ['repeatable-task-automation'],
  },
  {
    prompt: 'Continue iterating on this SaaS from the current PRD and repository until the complete product is production-ready and commercial-grade.',
    include: ['product-development-lifecycle'],
    exclude: [],
  },
  {
    prompt: '基于 PRD 和现有代码为整个产品建立开发阶段，按阶段从零到一持续开发到完整可上线水准。',
    include: ['product-development-lifecycle'],
    exclude: ['repeatable-task-automation'],
  },
  {
    prompt: 'Plan and build this full product end-to-end across foundation, MVP, integrations, release readiness, launch, and phase handoffs.',
    include: ['product-development-lifecycle'],
    exclude: [],
  },
  {
    prompt: '当前产品基础框架阶段已经验收，请生成阶段交接并在新任务继续下一个核心功能阶段。',
    include: [],
    exclude: ['product-development-lifecycle', 'long-horizon-goal-continuity'],
  },
  {
    prompt: '现有网站要按基础框架、核心闭环、业务集成和上线准备几个大阶段推进，每个阶段结束后新开任务。',
    include: [],
    exclude: ['product-development-lifecycle', 'long-horizon-goal-continuity'],
  },
  {
    prompt: 'Take this SaaS from the current repository all the way to launch, split the roadmap into major development phases, and hand each phase to a fresh task.',
    include: ['product-development-lifecycle'],
    exclude: [],
  },
  {
    prompt: '根据实际开发证据微调这个产品的阶段目标，但保持核心需求不变；如果 Agent 失向或死循环，就在当前阶段恢复方向，验收后交接新任务。',
    include: ['product-development-lifecycle'],
    exclude: [],
  },
  {
    prompt: 'Recalibrate the product phase goal from current evidence without changing product intent, recover within the current phase, then hand accepted state to a fresh task.',
    include: ['product-development-lifecycle'],
    exclude: [],
  },
  {
    prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>The user explicitly authorized creating a new macro-phase task and starting implementation.</input></codex_delegation>',
    include: ['codex-task-transition'],
    exclude: ['long-horizon-goal-continuity', 'product-development-lifecycle'],
  },
  {
    prompt: 'PRD、Execution Plan 和视觉风格规范存在冲突，还有一些需求并不合理；先从整个产品视角解决，再继续依赖它们的开发。',
    include: ['product-architecture-gate'],
    exclude: [],
  },
  {
    prompt: 'The product requirements, execution plan, and visual specification contradict each other. Resolve the source conflict before dependent implementation continues.',
    include: ['product-architecture-gate'],
    exclude: [],
  },
  {
    prompt: 'Fix a small button bug in this web app.',
    include: ['before-edit-route'],
    exclude: ['product-development-lifecycle'],
  },
  {
    prompt: '持续修改这个按钮，直至交互可用。',
    include: ['before-edit-route'],
    exclude: ['product-development-lifecycle'],
  },
  {
    prompt: 'Implement this Figma screen pixel-perfectly in the production app and compare a fresh screenshot.',
    include: ['reference-ui-reproduction'],
    exclude: ['product-development-lifecycle'],
  },
  {
    prompt: 'Add an end-to-end test for the existing checkout flow.',
    include: ['before-edit-route'],
    exclude: ['product-development-lifecycle'],
  },
  {
    prompt: 'Implement one bounded module from the existing PRD in the current task, run its focused acceptance, and do not split or continue across sessions.',
    include: ['before-edit-route'],
    exclude: ['product-development-lifecycle', 'long-horizon-goal-continuity'],
  },
  {
    prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>The user explicitly authorized creating a new macro-phase task and starting implementation.</input></codex_delegation>',
    include: ['codex-task-transition'],
    exclude: ['long-horizon-goal-continuity', 'product-development-lifecycle'],
  },
];

for (const fixture of routeCases) {
  const ids = routeFractalContext(root, {
    prompt: fixture.prompt,
    maxRoutes: 6,
  }).routes.map(({ id }) => id);
  for (const expected of fixture.include) {
    assert(ids.includes(expected), `${fixture.prompt} must include ${expected}; got ${ids.join(', ')}`);
  }
  for (const excluded of fixture.exclude) {
    assert(!ids.includes(excluded), `${fixture.prompt} must exclude ${excluded}; got ${ids.join(', ')}`);
  }
}

console.log('product development lifecycle selftest: PASS');

// G13: the always-read lifecycle file stays lean; phase profiles are a
// conditional companion read only when a phase profile is resolved or run.
const lifecycleOnly = await fs.readFile(path.join(root, 'workflows', 'product-development-lifecycle.md'), 'utf8');
assert.doesNotMatch(lifecycleOnly, /^## Generic 5\+1 Development Profile$/m);
assert.match(lifecycleOnly, /## Phase Profiles[\s\S]*product-lifecycle-phase-profiles\.md/);
assert.ok(Buffer.byteLength(lifecycleOnly) < 40_000, 'always-read lifecycle workflow must stay under 40 KB');
const phaseProfileRead = lifecycleRoute.read.find(({ target }) => target === 'devrules/workflows/product-lifecycle-phase-profiles.md');
assert.equal(phaseProfileRead?.activation, 'conditional');
