import { ACTIONABLE_TASK_STATES } from './constants.mjs';

export function handoffMarkdown(context) {
  const lines = [
    '# Project Lifecycle Agent Handoff',
    '',
    `- Repository: \`${context.snapshot.repository.canonicalRoot}\``,
    `- Target: \`${context.plan.target.id}\` — ${context.plan.target.title}`,
    `- Lifecycle status: \`${context.plan.status}\``,
    `- Source commit: \`${context.snapshot.source.headCommit || 'unavailable'}\``,
    `- Source fingerprint: \`${context.snapshot.source.sourceFingerprint}\``,
    `- Plan fingerprint: \`${context.plan.planFingerprint}\``,
    `- Registry fingerprint: \`${context.registry.fingerprint}\``,
    '',
    '## Mandatory entry sequence',
    '',
    '1. Read the project root instructions and nearest README owners.',
    '2. Run `node <devrules-root>/scripts/project-lifecycle-control.mjs status --repo . --json`.',
    '3. Do not infer completion from PRD, test, audit, release, or receipt file presence.',
    '4. Follow only a `runnable`, `diagnosis_required` or `repair_required` dispatch through its named specialist workflow. Diagnosis is read-only; repair starts from failed evidence and does not release dependent acceptance.',
    '5. Store specialist evidence outside `.devrules/project-lifecycle/`, then import it with `record`.',
    '6. Run `reconcile`, then `advance`; unchanged failed attempts must not be repeated.',
    '7. Never self-approve an A4 task. Submission, public release, payment, legal acceptance, identity, credential disclosure, destructive and irreversible actions require an exact current user decision.',
    '',
    '## Current tasks',
    '',
    '| Capability | State | Owner | Workflow | Authority |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const task of context.plan.tasks) {
    lines.push(`| \`${task.capabilityId}\` | \`${task.state}\` | \`${task.owner}\` | \`${task.workflow}\` | \`${task.authorityClass}\` |`);
  }
  lines.push('', '## Next executable work', '');
  const next = context.plan.tasks.filter((item) => ACTIONABLE_TASK_STATES.has(item.state));
  if (!next.length) lines.push('No ordinary task is currently runnable. Inspect blocking evidence or the protected-decision section below.');
  else {
    for (const task of next) {
      if (task.experience) {
        lines.push(`### ${task.capabilityId}`, '',
          'Read `workflows/product-experience-review.md` and `.devrules/product-experience/state.json`. Repair or independently reobserve the named user journey, then return through `experience prepare`, `observe` and `review`. Do not import a generic lifecycle pass receipt for this derived task.', '');
        continue;
      }
      lines.push(`### ${task.capabilityId}`, '', `Read \`${task.workflow}\` and produce the owner-specific receipt.`, '');
      if (task.state === 'repair_required') lines.push(`Diagnose the current failure at \`${task.receipt.artifactPath}\`, repair within existing authority, then rerun the failed check. Do not repeat an unchanged attempt.`, '');
      if (task.state === 'diagnosis_required') lines.push(`Inspect \`${task.receipt.artifactPath}\` through bounded read-only diagnosis; keep the original operation paused until its cause and authority are resolved.`, '');
    }
  }
  lines.push('## Protected decisions', '');
  const protectedTasks = context.plan.tasks.filter((item) => item.state === 'awaiting_user_decision');
  if (!protectedTasks.length) lines.push('None.');
  else {
    for (const task of protectedTasks) {
      lines.push(`- \`${task.capabilityId}\`: requires an explicit user approval bound to \`${task.decisionBindingFingerprint}\`.`);
    }
  }
  lines.push(
    '',
    '## Required commands after each material change',
    '',
    '```bash',
    'node <devrules-root>/scripts/project-lifecycle-control.mjs reconcile --repo . --apply --json',
    'node <devrules-root>/scripts/project-lifecycle-control.mjs status --repo . --json',
    'node <devrules-root>/scripts/project-lifecycle-control.mjs advance --repo . --apply --json',
    '```',
    '',
    'The lifecycle coordinator owns classification, target-gap compilation, selective invalidation and dispatch only. Existing product, audit, Apple, TestFlight, App Review, ASO, release, Git and external-authority workflows remain authoritative.',
  );
  return `${lines.join('\n')}\n`;
}
