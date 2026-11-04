#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

function requirePhrases(text, phrases, owner) {
  for (const phrase of phrases) {
    assert.ok(
      text.toLowerCase().replace(/\s+/g, ' ').includes(phrase.toLowerCase().replace(/\s+/g, ' ')),
      `${owner} must contain: ${phrase}`,
    );
  }
}

const [
  designAgentRules,
  uiQualityFoundations,
  designHubRule,
  designIntentRule,
  uiExecutionWorkflow,
  productDesignText,
] = await Promise.all([
  read('rules/design-agent-rules.md'),
  read('rules/ui-quality-foundations.md'),
  read('rules/design-intelligence-hub.md'),
  read('rules/design-intent-compiler.md'),
  read('workflows/ui-execution-contract.md'),
  read('routing/domains/product-design.json'),
]);

const productDesign = JSON.parse(productDesignText);
const uiContractOwners = productDesign.nodes.filter((node) =>
  node.workflows?.some(
    (entry) => entry.target === 'ui-execution-contract.md' && entry.primary === true,
  ),
);
assert.equal(
  uiContractOwners.length,
  1,
  'product-design must retain exactly one primary ui-execution-contract route owner',
);

const [uiNode] = uiContractOwners;
assert.equal(
  uiNode.id,
  'ui-design-standards',
  'ui-design-standards must remain the existing automatic UI route owner',
);
assert.equal(uiNode.enforcement, 'gate', 'automatic UI route must remain a gate');
assert.equal(
  uiNode.invocation_policy,
  'default_standard',
  'automatic UI route must remain the default project UI standard',
);
assert.ok(
  uiNode.read?.some((entry) => String(entry.target).endsWith('rules/design-agent-rules.md')),
  'automatic UI route must load design-agent-rules',
);
assert.match(uiExecutionWorkflow, /^---[\s\S]*?enforcement:\s*gate\s*$/m);
assert.match(
  uiExecutionWorkflow,
  /activates automatically when prompt or edited-path evidence shows[\s\S]*user-facing surface/i,
  'workflow must remain automatically activated for user-facing changes',
);

requirePhrases(designAgentRules, [
  'Frontend Perspective & Product Abstraction Boundary — Mandatory',
  'User-visible product model',
  'Implementation model',
  'Frontend intent checkpoint',
  'target user:',
  'primary goal:',
  'P1 / P2 / P3 content and actions:',
  'internal concepts to hide, translate, or explicitly justify:',
  'Default-hidden implementation detail',
  'State and copy translation contract',
  'What happened in the user\'s language?',
  'What does it mean for the user\'s current task or data?',
  'What is the single clearest next step or recovery path?',
  'Progressive disclosure and legitimate exceptions',
  'Blocking acceptance conditions',
  'A polished architecture diagram masquerading as a consumer interface still fails this boundary.',
], 'design-agent-rules');

for (const hiddenClass of [
  'API routes',
  'database table or column names',
  'worker, queue, job, cron, scheduler, webhook, cache, retry',
  'stack traces, raw exceptions, log lines, internal error codes',
  'deployment environment, infrastructure provider, model/provider version',
  'tokens, cookies, sessions, credentials, authorization material',
  'architecture diagrams, developer diagnostics, or engineering process status',
]) {
  assert.ok(
    designAgentRules.includes(hiddenClass),
    `design-agent-rules must default-hide ${hiddenClass}`,
  );
}

assert.match(designAgentRules, /Bad:\s+POST \/api\/v1\/import returned 422; worker retry 2\/5/);
assert.match(designAgentRules, /Good:\s+This file could not be imported\. Check the date column and try again\./);
assert.match(designAgentRules, /“Technical audience” is not permission to render a database dump/i);
assert.match(designAgentRules, /failed Frontend Perspective & Product Abstraction Boundary/i);
assert.match(designAgentRules, /implementation concepts hidden or translated/i);

requirePhrases(uiQualityFoundations, [
  'Abstraction integrity',
  'Product And Implementation Model Boundary',
  'A frontend is not a diagram of the backend.',
  'Use a default-deny rule for implementation detail on ordinary product surfaces.',
  'When a state crosses the boundary, translate it through four questions:',
  'Before polishing a surface, run the natural-interface test:',
  'organize screens around user tasks, product objects, decisions, consequences, and next steps',
], 'ui-quality-foundations');

requirePhrases(designIntentRule, [
  'Frontend perspective and product abstraction',
  'Using the existing Phase 1 structures rather than a new schema or capability:',
  'organize the Surface Graph by target user, user journey, task, product object',
  'treat API, schema, storage, service, orchestration, latency, consistency',
  'preserve the question in the unresolved-decision ledger',
  'This projection adds no new Phase 1 field.',
], 'design-intent-compiler');

requirePhrases(designHubRule, [
  'Frontend Perspective & Product Abstraction Boundary in `design-agent-rules`',
  'A Hub artifact cannot override the product-abstraction boundary',
  'organize user-facing surfaces around target users, goals, journeys, product objects',
  'translate raw system states into what happened, user impact, required action and the clearest next step',
  'architecture-as-interface proposals',
  'frontend perspective and product-abstraction integrity',
], 'design-intelligence-hub');

const implementedCapabilities = [...designHubRule.matchAll(/^design\.[a-z0-9.-]+@1$/gm)].map((match) => match[0]);
assert.deepEqual(
  implementedCapabilities.slice(0, 4),
  [
    'design.hub-contract@1',
    'design.intent@1',
    'design.knowledge-retrieval@1',
    'design.direction-synthesis@1',
  ],
  'the product-abstraction change must not add a Design Hub capability',
);

assert.match(designAgentRules, /Recovery advice must follow observed causes[\s\S]*never infer that data was saved/);
assert.match(designAgentRules, /user-authorized credential-management flows follow their security\/privacy owner/);
assert.match(designAgentRules, /without forcing\s+empty labels or redundant explanations/);
assert.match(designHubRule, /Semantic Agent review additionally rejects[\s\S]*compiler does not implement a framework-independent semantic UI linter/);
process.stdout.write('ui product abstraction selftest: PASS\n');
