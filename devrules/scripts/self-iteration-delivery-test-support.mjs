// Explicit delivery fixture records and isolated temporary bundles; no tests run on import.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function baseManifest() {
  return {
    schemaVersion: 2,
    changeId: 'fixture-cloud-delivery',
    title: 'Fixture cloud delivery',
    objective: 'Carry a truthful delivery packet for a cloud-prepared feature.',
    changeType: 'feature',
    status: 'local-validation-required',
    source: {
      mode: 'cloud',
      baseRef: 'main',
      baseCommit: 'abcdef1',
      headRef: 'feat/fixture',
      environment: 'isolated cloud fixture',
    },
    requirementLineage: {
      origin: {
        kind: 'direct-user-request',
        request: 'Add one fixture feature and preserve why it exists for local acceptance.',
        whyNow: 'The fixture exercises the cloud-to-local delivery contract.',
        sourceRefs: ['fixture:request'],
      },
      desiredOutcome: 'The feature, acceptance criteria, and local checks remain traceable to the request.',
      constraints: ['Keep the fixture isolated and deterministic.'],
      materialAssumptions: ['The local integration suite is unavailable in the cloud fixture.'],
      nonGoals: ['Exercise repository-wide integration.'],
      decisions: [
        {
          id: 'DEC-INTAKE',
          stage: 'intake',
          question: 'What must the fixture prove?',
          decision: 'Exercise lineage and delivery validation together.',
          rationale: 'The local Agent needs both requirement context and exact checks.',
          alternativesRejected: ['Validate only commands | it would not prove requirement traceability.'],
          evidenceRefs: ['fixture:request'],
        },
        {
          id: 'DEC-HANDOFF',
          stage: 'handoff',
          question: 'How will local acceptance consume the fixture?',
          decision: 'Map the retained requirement to the changed path, both criteria, and both validations.',
          rationale: 'Complete mappings make unexplained scope and orphan checks visible.',
          alternativesRejected: [],
          evidenceRefs: ['fixture:selftest'],
        },
      ],
      requirements: [
        {
          id: 'REQ-FIXTURE',
          statement: 'Implement and locally accept the fixture feature.',
          disposition: 'implemented',
          decisionIds: ['DEC-INTAKE', 'DEC-HANDOFF'],
          changedPaths: ['src/feature.mjs'],
          acceptanceCriterionIds: ['AC-STRUCTURE', 'AC-LOCAL'],
          validationIds: ['VAL-STRUCTURE', 'VAL-LOCAL'],
        },
      ],
    },
    scope: {
      summary: 'Exercise the delivery contract.',
      included: ['Manifest validation'],
      excluded: ['Repository-wide integration'],
      changedPaths: ['src/feature.mjs'],
    },
    acceptanceCriteria: [
      {
        id: 'AC-STRUCTURE',
        description: 'The packet schema is valid.',
        verification: 'Run VAL-STRUCTURE.',
        status: 'verified',
        validationIds: ['VAL-STRUCTURE'],
        evidenceRefs: [],
      },
      {
        id: 'AC-LOCAL',
        description: 'The local integration suite passes.',
        verification: 'Run VAL-LOCAL.',
        status: 'deferred',
        validationIds: ['VAL-LOCAL'],
        evidenceRefs: [],
      },
    ],
    validation: {
      executed: [{
        id: 'VAL-STRUCTURE',
        command: 'node scripts/self-iteration-delivery-selftest.mjs',
        environment: 'isolated node fixture',
        result: 'pass',
        evidenceRefs: ['stdout:selftest-pass'],
        notes: 'Deterministic unit coverage.',
      }],
      deferred: [{
        id: 'VAL-LOCAL',
        reason: 'The authoritative repository environment is unavailable.',
        localCommand: 'npm test',
        expected: 'The full suite exits zero.',
        blocking: true,
        owner: 'local-acceptance',
      }],
    },
    localAcceptance: {
      status: 'pending',
      prerequisites: ['Read requirementLineage and restate the initial need.'],
      commands: ['npm test'],
      successCriteria: ['The requirement remains satisfied and all tests pass.'],
      mergeProcedure: ['Update the packet to locally-accepted and merge the tested head.'],
      postMergeChecks: ['Run one smoke test after merge.'],
      evidenceRefs: [],
    },
    risks: ['Cloud validation does not replace the local suite.'],
    limitations: ['No authoritative local environment in the fixture.'],
    rollback: {
      strategy: 'Revert the fixture change.',
      commands: ['git revert <commit>'],
    },
    artifacts: [],
    report: 'report.md',
    createdAt: '2026-08-26',
    updatedAt: '2026-08-26',
  };
}

export function report(manifest) {
  const criteria = manifest.acceptanceCriteria.map((item) => `- \`${item.id}\``).join('\n');
  const validations = [
    ...manifest.validation.executed.map((item) => `- \`${item.id}\``),
    ...manifest.validation.deferred.map((item) => `- \`${item.id}\``),
  ].join('\n');
  // Lineage is required from schema v2 onward, so this is "at least 2" rather
  // than "exactly 2" — otherwise a version bump quietly emits a report that
  // omits the lineage section the validator is supposed to require.
  //
  // The `&&` guard keeps this generator able to render a deliberately broken
  // manifest, so tests can assert that the *validator* rejects it. Failing
  // closed belongs in the validator, not in a fixture builder.
  const lineage = Number(manifest.schemaVersion) >= 2 && manifest.requirementLineage
    ? `## Requirement and Decision Lineage
${manifest.requirementLineage.decisions.map((item) => `- \`${item.id}\``).join('\n')}
${manifest.requirementLineage.requirements.map((item) => `- \`${item.id}\``).join('\n')}

Fixture lineage.\n\n`
    : '';
  return `# Change Delivery Report

${lineage}## Objective
Fixture.

## Scope
Fixture.

## Implementation Details
Fixture.

## Acceptance Criteria
${criteria}

## Validation Executed
${validations}

## Validation Deferred
${validations}

## Local Acceptance Procedure
Fixture.

## Risks and Limitations
Fixture.

## Rollback
Fixture.

## Merge and Post-merge
Fixture.
`;
}

export function withBundle(callback) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-delivery-'));
  try {
    const directory = path.join(root, 'delivery', 'changes', 'fixture-cloud-delivery');
    fs.mkdirSync(directory, { recursive: true });
    const manifest = baseManifest();
    fs.writeFileSync(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(directory, 'report.md'), report(manifest));
    callback({ root, directory, manifest });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

