#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyManagedTemplateFiles } from './devrules-lib/template-sync-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const contentByPath = new Map();
for (const relPath of [
  'rules/ui-quality-foundations.md',
  'rules/design-agent-rules.md',
  'workflows/ui-execution-contract.md',
  'workflows/ui-execution-contract/presentation-surface-contract.md',
  'templates/design-ui-audit.md',
  'templates/design-component-spec.md',
  'templates/design-component-inventory.md',
  'templates/design-read.md',
  'templates/design-page-spec.md',
  'scripts/devrules-lib/ui/analysis.mjs',
  'design-readme.md',
]) {
  contentByPath.set(relPath, await fs.readFile(path.join(root, relPath), 'utf8'));
}

const foundations = contentByPath.get('rules/ui-quality-foundations.md');
const designAgentRules = contentByPath.get('rules/design-agent-rules.md');
const workflow = contentByPath.get('workflows/ui-execution-contract.md');
const presentationContract = contentByPath.get('workflows/ui-execution-contract/presentation-surface-contract.md');
const audit = contentByPath.get('templates/design-ui-audit.md');
const componentSpec = contentByPath.get('templates/design-component-spec.md');
const inventory = contentByPath.get('templates/design-component-inventory.md');
const designRead = contentByPath.get('templates/design-read.md');
const pageSpec = contentByPath.get('templates/design-page-spec.md');
const uiAnalysis = contentByPath.get('scripts/devrules-lib/ui/analysis.mjs');
const designReadme = contentByPath.get('design-readme.md');
const taskContract = await fs.readFile(path.join(root, 'templates/devrules/ui-task-contract.schema.json'), 'utf8');

for (const layer of ['Surface', 'Pattern', 'Component', 'Semantic token', 'Primitive token']) {
  assert(foundations.includes(`**${layer}**`), `UI foundations missing ${layer} system boundary`);
}
for (const result of ['`pass`', '`partial`', '`fail`', '`not_observed`']) {
  assert(foundations.includes(result), `UI foundations missing honest evidence result ${result}`);
  assert(workflow.includes(result), `UI workflow missing honest evidence result ${result}`);
}
assert(
  foundations.includes('primitive/global -> semantic/alias -> component/control'),
  'UI foundations missing one-way token layering',
);
assert(
  foundations.includes('reuse healthy owner -> extend a meaningful variant -> compose locally'),
  'UI foundations missing evidence-based reuse ladder',
);
assert(
  foundations.includes('Automated accessibility tools are valuable but incomplete'),
  'UI foundations must bound accessibility automation claims',
);
assert(
  workflow.includes('basis') && workflow.includes('confidence'),
  'UI workflow must distinguish heuristic basis and confidence',
);
assert.match(workflow, /Treat `docs\/design-materials\/` as the first project design authority/);
assert.match(workflow, /When no project-native authority exists[\s\S]*`devrules_floor_only`/i);
assert.match(workflow, /standard sufficiency\s+gate/i);
assert.match(workflow, /Discovery is not activation|Discovering a document does not activate it/i);
assert.match(workflow, /mustPreserve[\s\S]*mustRemove[\s\S]*mustAdd[\s\S]*mustNot[\s\S]*mustChange[\s\S]*locked[\s\S]*terminology[\s\S]*productFacts/);
assert.match(workflow, /normal-speed dynamic capture/i);
assert.match(taskContract, /"feedbackLedger"/);
assert.match(taskContract, /"fullContentRangeRequired"/);
assert.match(taskContract, /"independentReviewRequired"/);
assert.match(taskContract, /"interactionContracts"/);
assert.match(taskContract, /anchored-overlay/);
assert.match(taskContract, /widthPolicy/);
assert.match(taskContract, /maxContentWidth/);
assert.match(taskContract, /attachmentPolicy/);
assert.match(taskContract, /motionModel/);
assert.match(taskContract, /reducedMotionBehavior/);
assert.match(presentationContract, /source-view-to-presentation-host/);
assert.match(presentationContract, /top, middle, and bottom trigger\s+positions/);
assert.match(presentationContract, /centered card or a bottom-sheet transition/);
assert.match(presentationContract, /content-fit or semantic-content-width/);
assert.match(presentationContract, /connector\/arrow owned by the same surface/);
assert.match(presentationContract, /final clamped rect before changing visibility/);
assert.match(workflow, /final-rect\/edge-reveal/);
assert.match(workflow, /actionable reusable-component registry/i);
assert.match(workflow, /Every reusable component must consume the shared semantic\s+standards/i);
assert.match(workflow, /cascade to its\s+consumers/i);
assert.match(workflow, /canonical[\s\S]*deprecated[\s\S]*experimental[\s\S]*exception[\s\S]*accidental/i);
assert.match(workflow, /affected-ready[\s\S]*product-complete/i);
assert.match(workflow, /standard decision\/status -> token or owner -> component\/pattern -> surface\/state -> repeatable evidence/i);
assert.match(workflow, /automated discovery can[\s\S]*Agent must assess semantic sufficiency/i);
assert.match(uiAnalysis, /design-materials-standard/);
assert.match(uiAnalysis, /documented-requires-semantic-sufficiency-review/);
assert.match(uiAnalysis, /Discovery proves presence and digest freshness only/);
assert.match(workflow, /Required Design-Materials Baseline/);
assert.match(workflow, /desktop, iOS,[\s\S]*Android,[\s\S]*Web,[\s\S]*WeChat Mini Program,[\s\S]*game UI/i);
assert.match(workflow, /Run this compliance loop autonomously/);
assert.match(workflow, /static scan, design-materials file, or screenshot alone is not completion/i);
assert.match(workflow, /### Multi-theme Presentation-Surface Contract[\s\S]*ui-execution-contract\/presentation-surface-contract\.md/);
assert.match(presentationContract, /project\/workspace preference -> selected style -> resolved theme/);
assert.match(presentationContract, /trigger -> presentation host -> visible container -> content\/state/);
assert.match(presentationContract, /visible popup, sheet, dialog, or\s+action-menu chrome/);
assert.match(presentationContract, /system host supplies positioning\/transport only/);
assert.match(presentationContract, /native platform route is an explicit capability-bound exception/);
assert.match(presentationContract, /invalidate stale overlays and recreate or dismiss them/);
assert.match(presentationContract, /leading label\/detail group and end with a\s+trailing control\/value group/);
assert.match(presentationContract, /trailing control is the layout priority/);
assert.match(presentationContract, /An autosaved surface has no redundant Save action/);
assert.match(presentationContract, /fresh render, critique the dominant visible\s+defect, repair it at the owner boundary, and rerender/);
assert.match(designAgentRules, /## Multi-theme Surface Isolation/);
assert.match(designAgentRules, /same active theme/);
assert.match(designAgentRules, /system host is positioning\/transport only/);
assert.match(designAgentRules, /Native\s+platform UI is allowed only as an explicit capability-bound exception/);
assert.match(designAgentRules, /stale overlays and dismiss or recreate them/);
assert.match(designAgentRules, /leading label\/detail group and a trailing control or\s+value group/);
assert.match(designAgentRules, /Autosave\s+does not need a\s+redundant Save action/);
assert(
  audit.includes('Retain') && audit.includes('Repair') && audit.includes('Retire'),
  'UI audit template must preserve retain/repair/retire decisions',
);
assert(
  componentSpec.includes('本地组合') && componentSpec.includes('重复用户/行为需要'),
  'component spec must require evidence before shared admission',
);
assert(inventory.includes('pattern / component / primitive'), 'component inventory must distinguish system layers');
assert(!componentSpec.includes('八项缺一不可'), 'component spec must not impose an eight-field gate');
assert(!componentSpec.includes('触摸目标 ≥ 40px'), 'component spec must not hard-code one cross-platform touch target');
assert(!inventory.includes('## Missing Base Components'), 'component inventory must not assume generic missing components');
assert(!designRead.includes('同类成熟产品参考（≥2'), 'Design Read must not invent a fixed comparator count');
assert(!pageSpec.includes('720px 阅读栏 / 1200px 工作台'), 'page spec must not impose fixed cross-product widths');
assert(
  designReadme.includes('ui-quality-foundations.md'),
  'managed design manual must route broad UI quality work to the foundation reference',
);

const classification = classifyManagedTemplateFiles(
  [...contentByPath.entries()].map(([relPath, content]) => ({ relPath, content })),
);
assert.equal(classification.policyMode, 'classified');
const classifiedByPath = new Map(classification.files.map((file) => [file.relPath, file]));
assert.deepEqual(
  {
    sourceOwnership: classifiedByPath.get('rules/ui-quality-foundations.md')?.sourceOwnership,
    moduleId: classifiedByPath.get('rules/ui-quality-foundations.md')?.moduleId,
    integrityIssue: classifiedByPath.get('rules/ui-quality-foundations.md')?.integrityIssue || '',
  },
  { sourceOwnership: 'shared', moduleId: 'core-rules', integrityIssue: '' },
);
assert.deepEqual(
  {
    sourceOwnership: classifiedByPath.get('workflows/ui-execution-contract.md')?.sourceOwnership,
    moduleId: classifiedByPath.get('workflows/ui-execution-contract.md')?.moduleId,
    integrityIssue: classifiedByPath.get('workflows/ui-execution-contract.md')?.integrityIssue || '',
  },
  { sourceOwnership: 'shared', moduleId: 'workflow-management', integrityIssue: '' },
);

console.log('ui quality contract selftest: PASS');
