#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DELIVERY_SCHEMA_VERSION, DELIVERY_ROOT, SOURCE_MODES, CHANGE_ID, COMMIT,
  clean, readJson, validateDeliveryManifestFile,
} from './devrules-lib/delivery/manifest-contract.mjs';
import { gitValue, validateChangedPathCoverage, validateSourceIdentity } from './devrules-lib/delivery/source-identity.mjs';
import { prepareDeliveryBundle, writeDeliveryFile } from './devrules-lib/delivery/bundle-files.mjs';
import { auditEnforcementTruth } from './devrules-lib/enforcement-truth.mjs';
import { evaluateSubtraction, gitDiffNameStatus } from './governance-subtraction-check.mjs';

export { DELIVERY_SCHEMA_VERSION, SUPPORTED_DELIVERY_SCHEMA_VERSIONS, DELIVERY_ROOT, DELIVERY_STATUSES, ACCEPTANCE_STATUSES, VALIDATION_RESULTS, LOCAL_ACCEPTANCE_STATUSES, SOURCE_MODES, CHANGE_TYPES, PROHIBITED_CHANGED_PATH_PREFIXES, validateDeliveryManifest, validateDeliveryManifestFile, pathClaimCovers } from './devrules-lib/delivery/manifest-contract.mjs';
export { gitChangedPaths, validateChangedPathCoverage, validateSourceIdentity } from './devrules-lib/delivery/source-identity.mjs';

export function discoverDeliveryManifests(root = process.cwd()) {
  const directory = path.join(path.resolve(root), ...DELIVERY_ROOT.split('/'));
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .map((entry) => path.join(directory, entry.name, 'manifest.json')).filter(fs.existsSync).sort();
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) { positional.push(item); continue; }
    const delimiter = item.indexOf('=');
    const key = item.slice(2, delimiter < 0 ? undefined : delimiter);
    let value;
    if (delimiter >= 0) value = item.slice(delimiter + 1);
    else if (argv[index + 1] !== undefined && !argv[index + 1].startsWith('--')) value = argv[++index];
    else value = true;
    if (key === 'json' || key === 'require-exact-identity') {
      if (value === 'true') value = true;
      else if (value === 'false') value = false;
      else if (value !== true) throw new Error(`--${key} requires true or false`);
    }
    flags[key] = value;
  }
  return { positional, flags };
}

function initBundle(root, flags) {
  const changeId = clean(flags['change-id']);
  const title = clean(flags.title);
  if (!CHANGE_ID.test(changeId)) throw new Error('--change-id must use lowercase letters, numbers, dots, underscores, or hyphens');
  if (!title) throw new Error('--title is required');
  const mode = clean(flags['source-mode']) || 'cloud';
  if (!SOURCE_MODES.includes(mode)) throw new Error(`--source-mode must be one of ${SOURCE_MODES.join(', ')}`);
  const baseRef = clean(flags['base-ref']) || 'main';
  const baseCommit = clean(flags['base-commit']) || gitValue(root, ['rev-parse', baseRef]);
  if (!COMMIT.test(baseCommit)) throw new Error('--base-ref must resolve to a commit, or provide --base-commit <sha> explicitly');
  const headRef = clean(flags['head-ref']) || gitValue(root, ['branch', '--show-current']) || 'feature-branch';
  const directory = path.join(root, ...DELIVERY_ROOT.split('/'), changeId);
  const manifestPath = path.join(directory, 'manifest.json');
  const reportPath = path.join(directory, 'report.md');
  const date = new Date().toISOString().slice(0, 10);
  const relative = path.relative(root, manifestPath).replaceAll('\\', '/');
  const reportRelative = path.relative(root, reportPath).replaceAll('\\', '/');
  const headCommit = clean(flags['head-commit']);
  if (headCommit && !COMMIT.test(headCommit)) throw new Error('--head-commit must be an exact commit id');
  const manifest = {
    schemaVersion: DELIVERY_SCHEMA_VERSION, changeId, title,
    objective: 'Replace this objective with the observable user and system outcome.',
    changeType: 'feature', status: 'draft',
    source: {
      mode,
      baseRef,
      baseCommit,
      headRef,
      ...(headCommit ? { headCommit, acceptanceOnlyPaths: [relative, reportRelative] } : {}),
      environment: mode === 'cloud' ? 'cloud or connector execution environment' : 'local development environment',
    },
    requirementLineage: {
      origin: {
        kind: 'direct-user-request',
        request: 'Replace with a faithful, self-contained, privacy-safe restatement of the initial need.',
        whyNow: 'Replace with the observed gap, failure, follow-up, or opportunity that makes this change necessary.',
        sourceRefs: [],
      },
      desiredOutcome: 'Replace with the observable outcome derived from the initial need.',
      constraints: ['Replace with at least one material constraint or authority boundary.'],
      materialAssumptions: [],
      nonGoals: [],
      decisions: [
        {
          id: 'DEC-INTAKE-1',
          stage: 'intake',
          question: 'What problem and outcome does the initial request establish?',
          decision: 'Replace with the requirement framing used by this change.',
          rationale: 'Replace with reviewable evidence and rationale.',
          alternativesRejected: [],
          evidenceRefs: [],
        },
        {
          id: 'DEC-HANDOFF-1',
          stage: 'handoff',
          question: 'How will the final PR and local acceptance prove the requested outcome?',
          decision: 'Replace with the selected implementation and acceptance boundary.',
          rationale: 'Replace with reviewable evidence and rationale.',
          alternativesRejected: [],
          evidenceRefs: [],
        },
      ],
      requirements: [
        {
          id: 'REQ-1',
          statement: 'Replace with one retained requirement from the initial need.',
          disposition: 'implemented',
          decisionIds: ['DEC-INTAKE-1', 'DEC-HANDOFF-1'],
          changedPaths: ['path/to/changed-file'],
          acceptanceCriterionIds: ['AC-1'],
          validationIds: ['VAL-LOCAL-1'],
        },
      ],
    },
    scope: { summary: 'Replace with the exact intended change.', included: ['Describe included implementation.'], excluded: [], changedPaths: ['path/to/changed-file'] },
    acceptanceCriteria: [{ id: 'AC-1', description: 'Replace with one observable criterion.', verification: 'Run VAL-LOCAL-1.', status: 'deferred', validationIds: ['VAL-LOCAL-1'], evidenceRefs: [] }],
    validation: { executed: [], deferred: [{ id: 'VAL-LOCAL-1', reason: 'Authoritative local environment unavailable.', localCommand: 'replace-with-local-verification-command', expected: 'The command exits zero and produces the expected behavior.', blocking: true, owner: 'local-acceptance' }] },
    localAcceptance: { status: 'pending', prerequisites: ['Read requirementLineage and restate the initial need before running commands.'], commands: [`node scripts/self-iteration-delivery.mjs validate --manifest ${relative}`], successCriteria: ['The final diff satisfies every mapped requirement and all blocking validations pass.'], mergeProcedure: ['Update this packet to locally-accepted, commit it, then merge the exact tested head.'], postMergeChecks: ['Read back the merged commit and rerun the smallest authoritative smoke check.'], evidenceRefs: [] },
    risks: [], limitations: ['Cloud-prepared branches may require local validation before merge.'],
    rollback: { strategy: 'Revert the feature commit or restore the pre-merge branch head.', commands: ['git revert <merge-or-feature-commit>'] },
    artifacts: [], report: 'report.md', createdAt: date, updatedAt: date,
    experience: {
      outcome: 'none',
      reason: 'Replace with why this change produced no reusable lesson, or set outcome to "produced" and reference real lessons from memory/lessons.md.',
      lessons: [],
    },
  };
  prepareDeliveryBundle(root, directory, ['manifest.json', 'report.md']);
  writeDeliveryFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  writeDeliveryFile(reportPath, `# Change Delivery Report\n\n## Requirement and Decision Lineage\n\n- \`DEC-INTAKE-1\`\n- \`DEC-HANDOFF-1\`\n- \`REQ-1\`\n\nReplace with the initial request, why now, desired outcome, constraints, assumptions, non-goals, decisions, rejected alternatives, and requirement mappings. Record reviewable rationale, not a raw private transcript or hidden chain of thought.\n\n## Objective\n\nReplace with the user-visible objective.\n\n## Scope\n\nDescribe included and excluded work.\n\n## Implementation Details\n\nDescribe architecture and ownership boundaries.\n\n## Acceptance Criteria\n\n- \`AC-1\`\n\n## Validation Executed\n\nNone yet.\n\n## Validation Deferred\n\n- \`VAL-LOCAL-1\`\n\n## Local Acceptance Procedure\n\nRead the lineage, restate the initial need, verify requirement fidelity, then run the manifest commands and record evidence.\n\n## Risks and Limitations\n\nDescribe risks and environment gaps.\n\n## Experience\n\nState the manifest's "experience" outcome explicitly: either the reusable lessons this change produced (each verifiable in \`memory/lessons.md\`) or a substantive reason why it produced none. "None" is a legitimate answer; a manufactured lesson is not.\n\n## Rollback\n\nUse the manifest rollback procedure.\n\n## Merge and Post-merge\n\nMerge only the exact tested head and run the recorded checks.\n`);
  return { directory, manifestPath, reportPath };
}

// Advisory governance counters for the reviewed delta. They never change the
// packet verdict; they make net rule/workflow growth and new or changed
// documents that declare hard/gate without compiled enforcement visible in
// every PR validation instead of only when someone runs the tools by hand.
export function governanceDelta(root, baseRef) {
  if (!fs.existsSync(path.join(root, 'rules')) || !fs.existsSync(path.join(root, 'workflows'))) return null;
  try {
    const subtraction = evaluateSubtraction(gitDiffNameStatus(root, baseRef, 'HEAD'));
    const truth = auditEnforcementTruth({ root });
    const touched = new Set([...subtraction.added, ...subtraction.modified]);
    return {
      advisory: true,
      baseRef,
      netAdd: subtraction.netAdd,
      added: subtraction.added,
      removed: subtraction.removed,
      enforcementGaps: truth.summary.gaps,
      changedDocsWithoutCompiledEnforcement: truth.documents
        .filter((doc) => touched.has(doc.path) && doc.finding !== 'consistent')
        .map((doc) => ({ path: doc.path, declared: doc.declared, compiledStatus: doc.compiledStatus })),
    };
  } catch (error) {
    return { advisory: true, baseRef, error: error instanceof Error ? error.message : String(error) };
  }
}

function humanGovernance(governance) {
  if (governance.error) return [`NOTE governance counters unavailable: ${governance.error}`];
  const sign = governance.netAdd > 0 ? '+' : '';
  const lines = [`NOTE governance (advisory, ${governance.baseRef}...HEAD): rules/workflows net ${sign}${governance.netAdd} (added ${governance.added.length}, removed ${governance.removed.length}); declared-vs-compiled gaps ${governance.enforcementGaps}`];
  for (const doc of governance.changedDocsWithoutCompiledEnforcement) {
    lines.push(`  NOTE ${doc.path} declares ${doc.declared} but is ${doc.compiledStatus}`);
  }
  if (governance.netAdd > 0) {
    lines.push('  NOTE net governance growth: retire or merge an existing owner, or record the reason (governance-subtraction-check --allow-net-add).');
  }
  return lines;
}

function human(payload) {
  if (payload.command === 'init') return `Created delivery bundle:\n- ${payload.manifestPath}\n- ${payload.reportPath}`;
  const lines = [];
  if (payload.error) lines.push(`  ERROR ${payload.error}`);
  for (const result of payload.results) {
    lines.push(`${result.ok ? 'PASS' : 'FAIL'} ${path.relative(payload.root, result.path)}`);
    for (const item of result.errors) lines.push(`  ERROR ${item.field}: ${item.message}`);
    for (const item of result.warnings) lines.push(`  WARN  ${item.field}: ${item.message}`);
  }
  if (payload.coverage) {
    lines.push(`${payload.coverage.ok ? 'PASS' : 'FAIL'} changed-path coverage (${payload.coverage.baseRef}...HEAD)`);
    for (const item of payload.coverage.missing || []) lines.push(`  ERROR unclaimed changed path: ${item}`);
    for (const item of payload.coverage.prohibited || []) lines.push(`  ERROR prohibited hosted-automation path: ${item}`);
    if (payload.coverage.error) lines.push(`  ERROR coverage check failed: ${payload.coverage.error}`);
  }
  if (payload.identity) {
    lines.push(`${payload.identity.ok ? 'PASS' : 'FAIL'} exact source identity`);
    for (const item of payload.identity.errors || []) lines.push(`  ERROR ${item.field}: ${item.message}`);
  }
  if (payload.governance) lines.push(...humanGovernance(payload.governance));
  lines.push(payload.ok ? 'Delivery packet validation: PASS' : 'Delivery packet validation: FAIL');
  return lines.join('\n');
}

function validateBundle(root, flags) {
  const command = 'validate';
  if (flags['require-exact-identity'] === true && !flags['base-ref']) {
    throw new Error('--require-exact-identity requires --base-ref <authoritative-base-ref>');
  }
  const manifests = flags.manifest ? [path.resolve(root, String(flags.manifest))] : discoverDeliveryManifests(root);
  if (!manifests.length) {
    const payload = { command, root, ok: false, results: [], coverage: null, error: 'no delivery manifest found' };
    return payload;
  }
  const results = manifests.map(validateDeliveryManifestFile);
  let coverage = null;
  let identity = null;
  if (flags['base-ref']) {
    try { coverage = validateChangedPathCoverage(root, String(flags['base-ref']), results); }
    catch (error) { coverage = { ok: false, baseRef: String(flags['base-ref']), missing: [], prohibited: [], error: error instanceof Error ? error.message : String(error) }; }
    if (results.length === 1) {
      identity = validateSourceIdentity(root, String(flags['base-ref']), results[0], {
        headRef: flags['head-ref'] === true ? '' : flags['head-ref'],
        requireExactIdentity: flags['require-exact-identity'] === true,
      });
    }
  }
  return {
    command,
    root,
    ok: results.every((result) => result.ok) && (!coverage || coverage.ok) && (!identity || identity.ok),
    results,
    coverage,
    identity,
    governance: flags['base-ref'] ? governanceDelta(root, String(flags['base-ref'])) : null,
  };
}

export function runCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0] || 'validate';
  const root = path.resolve(clean(flags.root) || cwd);
  if (!['init', 'validate'].includes(command)) throw new Error('usage: self-iteration-delivery.mjs <init|validate|verify-pr> [options]');
  const payload = command === 'init' ? { command, root, ...initBundle(root, flags), ok: true } : validateBundle(root, flags);
  process.stdout.write(`${flags.json ? JSON.stringify(payload, null, 2) : human(payload)}\n`);
  return payload;
}

export async function runGithubReadbackCli(argv = process.argv.slice(2), cwd = process.cwd()) {
  const { flags } = parseArgs(argv);
  for (const flag of ['manifest', 'base-ref', 'head-ref', 'repository', 'pr']) {
    if (typeof flags[flag] !== 'string' || !flags[flag]) throw new Error(`verify-pr requires --${flag}`);
  }
  if (!/^[1-9]\d*$/.test(flags.pr)) throw new Error('--pr requires the actual numeric PR number, not a branch or compare URL');
  const root = path.resolve(clean(flags.root) || cwd);
  const local = validateBundle(root, { ...flags, 'require-exact-identity': true });
  let remote = null;
  if (local.ok) {
    const { collectGithubDeliverySnapshot, verifyGithubPullRequest } = await import('./devrules-lib/delivery/github-readback.mjs');
    const manifest = readJson(local.results[0].path).value;
    const snapshot = collectGithubDeliverySnapshot(root, local.identity.expectedBase, local.identity.submittedHead);
    remote = await verifyGithubPullRequest(snapshot, { repository: flags.repository,
      headRepository: flags['head-repository'], number: Number(flags.pr),
      baseRef: manifest.source.baseRef, headRef: manifest.source.headRef });
    // Remote I/O may outlast another local writer. Never bind its new bytes to this observation.
    collectGithubDeliverySnapshot(root, snapshot.base, snapshot.head);
  }
  const payload = { ...local, command: 'verify-pr', ok: local.ok && remote?.ok === true, remote };
  process.stdout.write(`${flags.json ? JSON.stringify(payload, null, 2) : `${human(local)}\nGitHub PR readback: ${payload.ok ? 'PASS' : 'FAIL'}` }\n`);
  return payload;
}

const direct = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) {
  try { if (!(process.argv[2] === 'verify-pr' ? await runGithubReadbackCli() : runCli()).ok) process.exitCode = 1; }
  catch (error) { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; }
}
