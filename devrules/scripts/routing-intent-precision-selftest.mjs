import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchSignals } from '../hooks/fractal-routing-support.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { generateTextVariants } from './devrules-lib/generative-test-contract.mjs';
import { buildWorkflowActivationPlan, verifyWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const corpus = JSON.parse(fs.readFileSync(new URL('./routing-intent-precision-corpus.json', import.meta.url)));
const failures = [];
let observations = 0;
for (const fixture of corpus.cases) {
  for (const prompt of generateTextVariants(fixture.prompt, { seed: fixture.id, count: 7 })) {
    const result = routeFractalContext(root, { prompt, maxRoutes: 4 });
    const ids = result.routes.map(({ id }) => id);
    observations += 1;
    const missing = fixture.mustInclude.filter((id) => !ids.includes(id));
    const candidates = result.receipt.candidateRoutes.map(({ id }) => id);
    const forbidden = fixture.mustExclude.filter((id) => candidates.includes(id));
    if (missing.length || forbidden.length) failures.push({ id: fixture.id, prompt, missing, forbidden });
    // Route errors must not silently turn into irrelevant completion obligations.
    const plan = buildWorkflowActivationPlan(result.routes, { routingReceipt: result.receipt, hostProfile: workflowHostProfile('codex') });
    const gate = verifyWorkflowActivationPlan(plan, { schemaVersion: 1, planId: plan.planId, observations: [] }, { completionGateOnly: true });
    for (const id of fixture.mustExclude) {
      if (gate.missing.some(({ obligationId }) => obligationId.startsWith(`${id}:`))) failures.push({ id: fixture.id, completionRoute: id });
    }
  }
}
assert.deepEqual(failures, [], JSON.stringify(failures.slice(0, 18), null, 2));
console.log(`routing intent precision selftest: PASS (${corpus.cases.length} cases, ${observations} deterministic variants)`);

const evidenceContext = { prompt: 'Do not redesign UI.', relPaths: ['src/payment.ts'], command: 'deploy production' };
assert.deepEqual(matchSignals({ promptPatterns: ['UI'], pathPatterns: ['src/payment.ts'], commandPatterns: ['deploy production'] }, evidenceContext),
  ['path:src/payment.ts', 'command'], 'negative prose cannot suppress actual protected path/command evidence');
assert.deepEqual(matchSignals({ promptPatterns: ['^(?!.*do not).*UI'] }, evidenceContext), [],
  'affirmative projection cannot undo a route-authored prohibition');
const pathRoute = routeFractalContext(root, { prompt: '不涉及设计中枢。', relPaths: ['design-hub/knowledge-registry.json'], maxRoutes: 8 });
assert(pathRoute.routes.some(({ id }) => id === 'design-intelligence-hub'), 'actual owner mutation still activates its completion boundary');
