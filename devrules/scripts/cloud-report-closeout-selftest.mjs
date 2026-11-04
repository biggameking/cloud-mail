#!/usr/bin/env node
// Read-only instruction-contract regression. Does not simulate an Agent,
// authenticate GitHub evidence, invoke a device or change acceptance state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const files = {
  entry: 'always-readme.md',
  workflow: 'workflows/cloud-github-development.md',
  template: 'templates/devrules/cloud-phase-report.md',
};

function section(text, heading) {
  const start = text.indexOf(`${heading}\n`);
  if (start < 0) return '';
  const end = text.indexOf('\n## ', start + heading.length + 1);
  return text.slice(start, end < 0 ? undefined : end).replace(/\s+/gu, ' ');
}

function inspect(documents) {
  const e = section(documents.entry, '### Cloud-development reports');
  const w = section(documents.workflow, '## Cloud closeout decision');
  const h = section(documents.workflow, '## Phase 8 — Required user handoff');
  const t = section(documents.template, '## User-facing report');
  const checks = [
    ['shared-entry', /current-round change.*actual GitHub persistence.*next action and owner.*closeout state/u.test(e)],
    ['fresh-receipt', /real repository and PR.*verified link.*latest submitted revision.*Draft\/merged/u.test(e)],
    ['unchanged-or-partial', /nothing new was committed.*only some artifacts were saved.*write failed/u.test(e)],
    ['template-routed', /templates\/devrules\/cloud-phase-report\.md/u.test(h)],
    ['compact-versus-technical', /complete technical receipt.*existing Delivery Packet report.*not as the default user-facing answer/u.test(h)],
    ['four-user-facts', ['本轮做了什么：', 'GitHub：', '下一步：', '收尾：'].every((x) => t.includes(x))],
    ['explicit-three-dispositions', ['云端未收尾', '云端已收尾，交本地', '本次约定范围全部完成'].every((x) => t.includes(x))],
    ['original-task-resumed', /return to the original task.*rules PR is not evidence/u.test(w)],
    ['cloud-work-first', /Finish all authorized work.*current cloud environment.*Do not relabel an available test or unfinished source change as local/u.test(w)],
    ['required-artifacts-durable', /Commit every required deliverable.*independently verify.*current head and changed paths/u.test(w)],
    ['failed-publication-not-closeout', /Required artifacts are unsaved, PR missing, or remote readback is stale\/failed.*Cloud delivery incomplete/u.test(w)],
    ['local-tool-check', /discover the actual tool once.*read-only preflight if available/u.test(w)],
    ['runnable-local-intake', /one canonical intake entry.*first command\/procedure.*expected evidence.*repair\/rollback/u.test(w)],
    ['no-acceptance-escalation', /Keep `local-validation-required` and Draft.*Cloud closeout does not close the GitHub PR, mark readiness, merge/u.test(w)],
    ['no-empty-continuation-loop', /On a later “continue”.*unchanged local-only prerequisites.*do not reopen completed source work/u.test(w)],
    ['same-state-owner', /does not add a third acceptance gate, a new lifecycle, or fields\/statuses to Delivery Packet schema v2/u.test(w)],
    ['no-background-promise', /no background work is promised/u.test(w)],
    ['no-private-log-upload', /Keep secrets and raw private logs out/u.test(w)],
    ['existing-pr-first-preserved', documents.workflow.includes('A cloud write is PR-first by default:') && documents.workflow.includes('If PR creation or readback fails, stop additional feature writes')],
    ['scope-completion-not-acceptance', /The cloud portion of this workflow is complete/.test(documents.workflow) && /no authorized cloud\n  implementation/.test(documents.workflow)],
  ];
  return checks.map(([id, pass]) => ({ id, pass }));
}

function main() {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--repo'), 'use [--repo <root>]');
  const root = path.resolve(args[1] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const documents = Object.fromEntries(Object.entries(files).map(([key, relative]) => [key, fs.readFileSync(path.join(root, relative), 'utf8')]));
  const checks = inspect(documents);
  // These deletions must invalidate the contract. They are mutation controls,
  // not evidence of actual model behavior or authenticated remote delivery.
  const mutations = [
    ['entry', '### Cloud-development reports', 'shared-entry'],
    ['template', '本轮做了什么：', 'four-user-facts'],
    ['template', 'GitHub：', 'four-user-facts'],
    ['template', '收尾：', 'four-user-facts'],
    ['workflow', '## Cloud closeout decision', 'cloud-work-first'],
    ['workflow', 'Commit every required deliverable', 'required-artifacts-durable'],
    ['workflow', 'Keep `local-validation-required` and Draft', 'no-acceptance-escalation'],
    ['workflow', 'return to the original task', 'original-task-resumed'],
  ];
  const mutationResults = mutations.map(([field, needle, id], index) => {
    const altered = { ...documents, [field]: documents[field].replace(needle, 'REMOVED-IN-TEST') };
    return { id: `mutation-${index + 1}`, pass: !inspect(altered).find((check) => check.id === id).pass };
  });
  const results = [...checks, ...mutationResults];
  console.log(JSON.stringify({
    schemaVersion: 1, status: results.every((x) => x.pass) ? 'pass' : 'fail',
    claim: 'static-instruction-contract-and-mutation-checks-only',
    checkedFiles: Object.values(files), checks: results.length,
    passed: results.filter((x) => x.pass).length, failed: results.filter((x) => !x.pass).length,
    results,
    notProven: ['Agent compliance in a live host', 'GitHub persistence', 'local acceptance', 'merge or rollout'],
  }, null, 2));
  process.exitCode = results.every((x) => x.pass) ? 0 : 1;
}

try { main(); } catch {
  console.error(JSON.stringify({ status: 'error', reason: 'invalid arguments or unavailable contract source' }));
  process.exitCode = 2;
}
