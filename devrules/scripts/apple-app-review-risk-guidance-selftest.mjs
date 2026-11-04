#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await fs.readFile(
  path.join(root, 'workflows/apple-app-review-risk-audit.md'),
  'utf8',
);
const launchWorkflow = await fs.readFile(
  path.join(root, 'workflows/apple-app-store-launch.md'),
  'utf8',
);
const fullAudit = await fs.readFile(path.join(root, 'workflows/full-repository-audit.md'), 'utf8');
const productAcceptance = await fs.readFile(path.join(root, 'workflows/product-acceptance.md'), 'utf8');
const catalog = JSON.parse(await fs.readFile(
  path.join(root, 'templates/ops/apple-app-review-risk/risk-catalog.v1.json'),
  'utf8',
));

assert.match(workflow, /Required, Risk, and Advisory Findings/);
assert.match(workflow, /Only `required` findings block by default/);
assert.match(workflow, /capture the\s+numbered clause IDs from Apple's live public DOM/);
assert.match(workflow, /apple-app-review-guideline-coverage\.mjs check/);
assert.match(workflow, /need not advertise or\s+enumerate every minor feature/);
assert.match(workflow, /For a new-app submission, or after Apple has\s+requested information under Guideline 2\.1/);
assert.match(workflow, /Simulator\s+recording cannot satisfy a physical-device request/);
assert.match(workflow, /Age-rating closure expires/);
assert.match(workflow, /UGC, social-media discovery\/amplification/);
assert.match(workflow, /earlier supported OS presentations and relevant regional\s+systems/);
assert.match(workflow, /version localizations do not prove that the subscription\s+group, subscriptions, or IAP products are localized/);
assert.match(workflow, /configured nutrition label\s+must claim only features proven on the exact candidate/);
assert.match(workflow, /Guideline 4\.10 business-model\s+risk/);
assert.match(workflow, /do not infer authority\s+to withdraw it/);
assert.match(workflow, /Withdrawal and resubmission remain separate provider mutations/);
// Guidance coverage only: these assertions do not prove host stall prevention
// or authorize rebinding an executable approval record.
assert.match(workflow, /Name\s+the\s+next\s+missing\s+deliverable\s+and\s+the\s+acceptance\s+fact/);
assert.match(workflow, /A\s+device\s+becoming\s+unlocked\s+does\s+not\s+repair\s+a\s+failed\s+XCTest\s+reverse\s+channel/);
assert.match(workflow, /field-specific editability and the supported exit transition/);
assert.match(workflow, /A\s+partial\s+local\s+pass\s+must\s+not\s+close\s+the\s+whole\s+batch/);
assert.match(launchWorkflow, /Recovering A Candidate After Resume/);
assert.match(launchWorkflow, /Every later accepted product fix must be included or explicitly disposed of/);
assert.match(launchWorkflow, /Missing archive bytes require artifact recovery, not a reset of user decisions/);
assert.match(launchWorkflow, /Separate user authorization from executable approval bindings/);
assert.match(launchWorkflow, /Never hand-edit an approval status or bypass a rejecting executor/);
assert.match(launchWorkflow, /Ordinary semantic review may use an agent/);
assert.match(workflow, /Choose\s+the\s+remedy\s+before\s+creating\s+another\s+build/);
assert.match(workflow, /devrules preventive quality\s+baseline, not a universal Apple requirement/);
assert.match(workflow, /A\s+stale\s+observation\s+is\s+revalidation\s+work/);
assert.match(workflow, /Proven Resubmission Sequence/);
assert.match(workflow, /Before\s+release\s+\(Pending\s+Developer\s+Release\)/);
assert.match(workflow, /turn\s+off\s+Apple\s+silicon\s+Mac\s+and\s+Apple\s+Vision\s+Pro/);
assert.match(workflow, /hours to one working day as a planning/);
// Binding rejection contract: requirement source, fast path, human shortcut,
// budget checkpoint and commit checkpoints. Text coverage only.
assert.match(workflow, /Only\s+`apple`\s+and\s+`user`\s+blockers\s+may\s+hold\s+the\s+resubmission\s+transition/);
assert.match(workflow, /review-risk\s+catalog runs advisory on this path/);
assert.match(workflow, /ask\s+for\s+it\s+on\s+the\s+first\s+blocked\s+attempt\s+with\s+exact\s+steps/);
assert.match(workflow, /reaches twice the estimate/);
assert.match(workflow, /map\s+every\s+uploaded\s+build\s+number\s+to\s+a\s+commit/);
assert.match(workflow, /one\s+continuous\s+take\s+that\s+starts\s+at\s+app\s+launch/);
assert.match(workflow, /captions, title cards and edited-in UI are\s+not required/);
assert.match(workflow, /Subscription\s+levels\s+are\s+locked\s+while\s+the\s+subscriptions\s+sit\s+in\s+an\s+unresolved\s+submission/);
assert.match(launchWorkflow, /already scopes independent local material preparation/);
assert.match(launchWorkflow, /Do not require completed distribution proof as a prerequisite for the upload/);
assert.match(launchWorkflow, /Settle that comparison before upload or final evidence capture/);
assert.match(launchWorkflow, /Plain-Language End-To-End Intake/);
assert.match(launchWorkflow, /A bare platform-neutral request is\s+not evidence of an Apple target/);
assert.match(launchWorkflow, /it does not require an app-specific workflow copy/);
assert.match(launchWorkflow, /not seven additional\s+gates or sequential full audits/);
// Owner-contract coverage, not proof that a host performs the audit or reuses
// evidence correctly. Exact candidate/evidence validation remains executable.
assert.match(launchWorkflow, /code assurance, then\s+product acceptance, then App Review checks/);
assert.match(fullAudit, /a second request containing the words "full audit" is unnecessary/);
assert.match(fullAudit, /firstFullAuditCommit/);
assert.match(fullAudit, /lastAcceptedAuditCommit/);
assert.match(fullAudit, /push to the configured authorized remote/);
assert.match(fullAudit, /pre-audit input and post-remediation accepted commits separately/);
assert.match(fullAudit, /every still-unaccepted change/);
assert.match(fullAudit, /Neither changed SHA, file count nor receipt age/);
assert.match(fullAudit, /preserving\s+the permanent full-audit and last-accepted anchors/);
assert.doesNotMatch(fullAudit, /Reset any stale task baseline/);
assert.match(productAcceptance, /no separate acceptance request is\s+needed/);
assert.match(productAcceptance, /do not restart the complete audit\/acceptance chain/);
assert.match(productAcceptance, /never simply rewrite the old receipt to name the new candidate/);
// Fast-path owner contract; these checks do not benchmark execution or prove
// runtime cache invalidation. Provider/evidence owner gates remain unchanged.
assert.match(launchWorkflow, /Change-Aware Fast Path Across All Deliverables/);
assert.match(launchWorkflow, /One cheap change observation per work batch/);
assert.match(launchWorkflow, /absence of a map cannot prove absence of impact/);
assert.match(launchWorkflow, /Path matching alone cannot dismiss shared-state/);
assert.match(launchWorkflow, /never publish a mixed-state pass or restart unaffected work/);
assert.match(launchWorkflow, /After ambiguous write completion, read back before any retry/);
assert.match(launchWorkflow, /Historical completion and current applicability remain distinct/);
assert.match(launchWorkflow, /metadata edits alone do not rebuild it/);
const ageRatingControl = catalog.controls.find((item) => item.id === 'M09');
assert.equal(ageRatingControl?.title, '年龄分级未按当前能力问题、OS 与地区结果完成');
assert.equal(ageRatingControl?.guideline, '2.3.6');
assert.equal(ageRatingControl?.assessment, 'provider');
assert(ageRatingControl?.officialRefs.includes('age-ratings'));
assert.equal(catalog.controls.find((item) => item.id === 'M12')?.gate, 'G3');
assert.equal(catalog.controls.find((item) => item.id === 'B13')?.gate, 'G6');

console.log('apple app review risk guidance self-test passed');
