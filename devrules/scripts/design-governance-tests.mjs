// Read-only product architecture and design activation contract checks.
import fs from 'node:fs';
import path from 'node:path';
import { templateRoot, assert } from './design-test-support.mjs';

export function runProductArchitectureContractSelftest() {
  const workflow = fs.readFileSync(path.join(templateRoot, 'workflows', 'product-architecture-review.md'), 'utf8');
  const brief = fs.readFileSync(path.join(templateRoot, 'templates', 'product-architecture-brief.md'), 'utf8');
  const workflowFlat = workflow.replace(/\s+/g, ' ');
  const briefFlat = brief.replace(/\s+/g, ' ');
  const architecture = fs.readFileSync(path.join(templateRoot, 'workflows', 'architecture-change-review.md'), 'utf8');
  const designRead = fs.readFileSync(path.join(templateRoot, 'workflows', 'design-read.md'), 'utf8');
  const hooks = JSON.parse(fs.readFileSync(path.join(templateRoot, 'hooks', 'hooks.json'), 'utf8'));

  for (const verdict of ['ready', 'ready_with_reversible_assumptions', 'blocked']) {
    assert(workflow.includes(`\`${verdict}\``), `product workflow missing verdict ${verdict}`);
    assert(brief.includes(verdict), `product brief missing verdict ${verdict}`);
  }
  for (const role of ['core', 'supporting', 'cross_cutting', 'background', 'configuration']) {
    assert(workflow.includes(`\`${role}\``), `product workflow missing capability role ${role}`);
  }
  for (const role of ['primary_destination', 'secondary_destination', 'contextual_action', 'setting', 'no_direct_surface']) {
    assert(workflow.includes(`\`${role}\``), `product workflow missing surface role ${role}`);
  }
  for (const tier of ['light', 'standard', 'full']) {
    assert(workflow.includes(`\`${tier}\``), `product workflow missing risk tier ${tier}`);
    assert(brief.includes(`\`${tier}\``), `product brief missing risk tier ${tier}`);
  }
  assert(workflow.includes('activation: conditional'), 'product workflow must be conditionally activated');
  assert(workflow.includes('decision_owner: project'), 'product decisions must remain project-owned');
  assert(brief.includes('decision_owner: project'), 'product brief must preserve project decision ownership');
  assert(workflowFlat.includes('A new product; a core-navigation change; a product data/account ownership change'), 'full review must be limited to high-risk product boundaries');
  assert(workflow.includes('Do not select `full` for routine feature work merely to obtain more paperwork'), 'routine work must not be escalated for paperwork');
  assert(workflow.includes('Missing `REQ-*`, `CAP-*`, `FLOW-*`, `SURFACE-*`, or `DEC-*` identifiers is never'), 'missing product IDs must not block implementation');
  assert(brief.includes('Their absence cannot by itself block the review'), 'brief must not turn identifiers into a gate');
  assert(workflowFlat.includes('only when the change presents a genuine, broad IA choice'), 'two IA options must require a genuine broad IA choice');
  assert(workflow.includes('mark the second-option comparison `N/A`'), 'constrained IA must support a legitimate N/A');
  assert(brief.includes('Do not invent a second option'), 'brief must not manufacture an IA alternative');
  assert(workflow.includes('For high-risk boundaries, explicitly identify'), 'high-risk dependencies must remain explicit');
  assert(briefFlat.includes('High-risk dependencies, migration, and recovery'), 'brief must retain high-risk migration and recovery evidence');
  assert(workflow.includes('owner, review date or trigger'), 'reversible assumptions must have an owner and review trigger');
  assert(workflow.includes('A blocked verdict stops only'), 'blocked product verdict must stop the affected structural boundary');
  assert(architecture.includes('product-architecture-review.md` first'), 'technical architecture must resolve the product gate first');
  assert(designRead.includes('verdict 为 `blocked` 时停止'), 'Design Read must stop on a blocked product verdict');

  const productHook = hooks.hooks.find((hook) => hook.id === 'product-architecture-gate');
  const productRoute = productHook?.workflows?.find((entry) =>
    typeof entry === 'string'
      ? entry.startsWith('product-architecture-review.md')
      : entry?.target === 'product-architecture-review.md'
  );
  assert(productRoute, 'product hook must route product-architecture-review.md');

  return 'conditional activation, risk tiers, project ownership, N/A, evidence, and consequence-based verdicts verified';
}

export function runDesignGovernanceActivationSelftest() {
  const rules = fs.readFileSync(path.join(templateRoot, 'rules', 'design-agent-rules.md'), 'utf8');
  const normalizedRules = rules.replace(/\s+/g, ' ');
  const workflowDir = path.join(templateRoot, 'workflows');
  const workflowFiles = fs.readdirSync(workflowDir)
    .filter((file) => file.startsWith('design-') && file.endsWith('.md'))
    .sort();
  const workflows = Object.fromEntries(workflowFiles.map((file) => [
    file,
    fs.readFileSync(path.join(workflowDir, file), 'utf8'),
  ]));
  const combined = [rules, ...Object.values(workflows)].join('\n');

  assert(rules.includes('## Design Tooling Activation Contract'), 'design rules must define an activation contract');
  for (const mode of ['project_native', 'devrules_managed', 'adoption_task']) {
    assert(rules.includes(`\`${mode}\``), `design rules missing activation mode ${mode}`);
  }
  assert(
    rules.includes('Do not copy this rule body into `AGENTS.md`, `CLAUDE.md`, `WARP.md`'),
    'design rules must prohibit copying rule bodies into Agent entry files',
  );
  assert(
    normalizedRules.includes('## Feedback-to-Standard Closure'),
    'design rules must turn corrective UI feedback into a standard-conformance closure',
  );
  for (const contract of [
    'Trace each affected element to one canonical project owner',
    'current value or preview',
    'When the project uses autosave, do not add a redundant Save action',
    'add the smallest repository-native guard',
    'rerender the affected state',
  ]) {
    assert(normalizedRules.includes(contract), `design rules missing feedback closure contract: ${contract}`);
  }
  for (const retired of ['design-init-new-project.md', 'design-adopt-existing-project.md', 'design-extract-style.md', 'design-apply-style.md', 'design-port-to-new-project.md']) {
    assert(!workflows[retired], `${retired} was merged into design-system-adoption.md and must not return`);
  }
  for (const mode of ['## Initialize', '## Adopt', '## Extract', '## Apply', '## Port', '## Shared contract (every mode)']) {
    assert(workflows['design-system-adoption.md']?.includes(mode), `design-system-adoption.md missing ${mode}`);
  }
  assert(
    workflows['design-system-adoption.md']?.includes('Use only when the user or repository owner explicitly chooses'),
    'managed design initialization must require explicit adoption',
  );
  assert(
    workflows['design-new-page.md']?.replace(/\s+/g, ' ').includes('Missing devrules paperwork is not itself a blocker'),
    'missing devrules paperwork must not block project-native UI work',
  );
  assert(
    workflows['design-refactor-existing-project.md']?.includes('DevRules does not impose a numeric pass threshold'),
    'UI refactor acceptance must not impose a universal numeric threshold',
  );
  assert(
    workflows['design-change.md']?.includes('Discover checks from the repository'),
    'design changes must discover project-native checks',
  );
  assert(
    workflows['design-audit.md']?.includes('Managed artifacts/commands are clearly `N/A` where not adopted'),
    'design audit must permit N/A for unadopted managed tooling',
  );

  for (const forbidden of [
    /npm run design:/,
    /npx\s+-p\s+@google\/design\.md/,
    /(?:>=|≥)\s*85/,
    /70\s*[-–]\s*84/,
    /<\s*70/,
  ]) {
    assert(!forbidden.test(combined), `design governance still contains unconditional legacy prescription: ${forbidden}`);
  }

  for (const file of ['design-system-adoption.md']) {
    const text = workflows[file] ?? '';
    assert(!/`(?:AGENTS|CLAUDE|WARP)\.md`/.test(text), `${file} must not copy design rules into Agent entry files`);
  }

  return `${workflowFiles.length} workflows verified for opt-in tooling, project-native commands, N/A, and non-numeric acceptance`;
}
