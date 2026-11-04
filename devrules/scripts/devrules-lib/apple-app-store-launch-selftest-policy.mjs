import assert from 'node:assert/strict';
import { validateLaunchPlanSchema } from './apple-app-store-launch-schema.mjs';

export async function testPolicyChronology({ repo, plan, auditAppleLaunchPlan }) {
  // These inputs pass the public schema; chronology remains the G0 auditor's job.
  for (const [checkedAt, validUntil, code] of [
    ['2026-07-26', '2026-08-01', 'POLICY_FUTURE'],
    ['2026-07-27', '2026-07-26', 'POLICY_VALIDITY_ORDER'],
  ]) {
    const futurePolicy = structuredClone(plan);
    futurePolicy.policySnapshot.checkedAt = checkedAt;
    futurePolicy.policySnapshot.validUntil = validUntil;
    await validateLaunchPlanSchema(futurePolicy);
    const rejected = await auditAppleLaunchPlan(futurePolicy, {
      repo, stage: 'intake', today: '2026-07-25',
    });
    assert.equal(rejected.stage.ready, false, `${code} must block readiness`);
    assert(rejected.issues.some((issue) => issue.gate === 'G0' && issue.code === code));
  }
  const sameDayPolicy = structuredClone(plan);
  sameDayPolicy.policySnapshot.validUntil = '2026-07-25';
  const sameDay = await auditAppleLaunchPlan(sameDayPolicy, { repo, stage: 'intake', today: '2026-07-25' });
  assert.equal(sameDay.gates.find((gate) => gate.id === 'G0').status, 'passed', 'Policy remains valid on its inclusive end date');
}
