#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

async function read(relativePath) {
  return fs.readFile(path.join(ROOT, relativePath), 'utf8');
}

function compact(text) {
  return text.replace(/\s+/g, ' ');
}

function matchProse(text, pattern, message) {
  assert.match(compact(text), pattern, message);
}

function classifyHumanInterruption(input) {
  const admitted = Boolean(
    input.currentCriterionDepends
      && input.concreteHumanOrProtectedAuthority
      && !input.existingAuthorityCanResolve
      && !input.agentOrSubagentCanResolve
      && input.safePreparationComplete
      && input.unaffectedWorkCompleteOrContinuing
      && input.exactResumeChange,
  );
  return admitted ? 'retained-human-boundary' : 'agent-owned';
}

function classifyDiscoveredProblem(input) {
  if (!input.objectiveEvidence) return 'outside-autonomous-repair';
  if (input.protectedSideEffect || input.materialProductDecision) {
    return 'outside-autonomous-repair';
  }
  if (input.taskOwned) return 'task-owned-repair';

  const bounded = Boolean(
    input.encounteredOnActivePath
      && input.rootCauseKnown
      && input.smallestRepairKnown
      && input.bounded
      && input.reversible
      && input.focusedOracle
      && input.nearestRegression
      && input.nonInterfering
      && input.parentAcceptancePreserved
      && !input.speculative
      && !input.broadRedesign,
  );
  if (!bounded) return 'outside-autonomous-repair';
  return input.differentStableOwner
    ? 'isolated-and-closed'
    : 'bounded-adjacent-repair';
}

async function main() {
  const [entry, goalCard, authorityRule, discoveredRule, codeChange] = await Promise.all([
    read('always-readme.md'),
    read('rules/goal-first-autonomous-continuation.md'),
    read('rules/goal-first-autonomous-continuation/blocking-authority.md'),
    read('rules/goal-first-autonomous-continuation/discovered-problem-closure.md'),
    read('workflows/code-change.md'),
  ]);

  matchProse(
    entry,
    /goal-first-autonomous-continuation\.md[\s\S]*Do not invent scope or approval gates/i,
    'always-on entry must require proof before a user interruption',
  );
  matchProse(
    entry,
    /Internal role names never create external authority or required human review/i,
    'formal internal roles must remain non-blocking without explicit proxy activation',
  );
  matchProse(
    entry,
    /repair task-owned blockers and admitted bounded\s+discovered defects[\s\S]*real protected action/i,
    'always-on entry must reject mention-only discovered-problem handling',
  );
  matchProse(
    entry,
    /Do not add speculative fallbacks, retries, abstractions or cleanup/i,
    'always-on entry must preserve the anti-scope-creep boundary',
  );

  matchProse(
    authorityRule,
    /## Human-Interruption Admission[\s\S]*If any field is absent, the interruption is rejected as Agent-owned/i,
    'goal owner must fail closed to Agent ownership when interruption evidence is incomplete',
  );
  matchProse(
    authorityRule,
    /does not require the user to say[\s\S]*operator-proxy[\s\S]*全权代理/i,
    'ordinary execution must not depend on explicit proxy wording',
  );
  matchProse(
    authorityRule,
    /Generic requests for[\s\S]*legal confirmation[\s\S]*security approval[\s\S]*user testing[\s\S]*do not pass admission/i,
    'ceremonial approval labels must not establish human authority',
  );
  matchProse(
    authorityRule,
    /Valid retained human boundaries include deliberate account login, MFA, CAPTCHA[\s\S]*purchase, movement of funds[\s\S]*binding legal attestation or signature/i,
    'real human-only and protected boundaries must remain explicit',
  );
  matchProse(
    discoveredRule,
    /## Discovered-Problem Closure[\s\S]*Bounded adjacent defect — repair automatically/i,
    'goal owner must automatically close admitted bounded adjacent defects',
  );
  matchProse(
    discoveredRule,
    /Different-owner bounded defect — isolate and close/i,
    'different-owner defects must be isolated rather than handed back to the user',
  );
  matchProse(
    discoveredRule,
    /repaired-and-verified[\s\S]*isolated-and-closed[\s\S]*retained-human\/protected-boundary/i,
    'mentioned verified defects must have one closed disposition',
  );
  assert.doesNotMatch(
    [goalCard, authorityRule, discoveredRule].join('\n'),
    /real lawyer's advice[\s\S]*may be fabricated/i,
    'internal role simulation must not fabricate external professional authority',
  );

  matchProse(
    codeChange,
    /## Discovered Defect Disposition[\s\S]*goal-first-autonomous-continuation\.md[\s\S]*single admission authority/i,
    'code-change workflow must make admitted discovered repairs automatic',
  );
  matchProse(
    codeChange,
    /different-owner defect as one bounded[\s\S]*child unit, commit, or stacked PR/i,
    'code-change workflow must isolate qualifying different-owner repairs',
  );
  matchProse(
    codeChange,
    /do not default to report-only/i,
    'failed or discovered defects must not default to report-only handling',
  );
  assert.doesNotMatch(
    codeChange,
    /If it is unrelated, report it separately instead of absorbing it into the task/i,
    'legacy report-only branch must be removed',
  );

  const interruptionFixtures = [
    {
      name: 'ceremonial legal review stays Agent-owned',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: false,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: true,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'agent-owned',
    },
    {
      name: 'Agent-operable user testing stays Agent-owned',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: false,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: true,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'agent-owned',
    },
    {
      name: 'standing authority prevents duplicate confirmation',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: true,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'agent-owned',
    },
    {
      name: 'internal security review stays Agent-owned',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: false,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: true,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'agent-owned',
    },
    {
      name: 'MFA remains a retained human boundary',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'retained-human-boundary',
    },
    {
      name: 'purchase approval remains a retained human boundary',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'retained-human-boundary',
    },
    {
      name: 'binding legal signature remains a retained human boundary',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'retained-human-boundary',
    },
    {
      name: 'destructive Production mutation remains a retained human boundary',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: true,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'retained-human-boundary',
    },
    {
      name: 'unfinished safe preparation rejects interruption',
      input: {
        currentCriterionDepends: true,
        concreteHumanOrProtectedAuthority: true,
        existingAuthorityCanResolve: false,
        agentOrSubagentCanResolve: false,
        safePreparationComplete: false,
        unaffectedWorkCompleteOrContinuing: true,
        exactResumeChange: true,
      },
      expected: 'agent-owned',
    },
  ];
  for (const fixture of interruptionFixtures) {
    assert.equal(classifyHumanInterruption(fixture.input), fixture.expected, fixture.name);
  }

  const boundedBase = {
    objectiveEvidence: true,
    taskOwned: false,
    encounteredOnActivePath: true,
    rootCauseKnown: true,
    smallestRepairKnown: true,
    bounded: true,
    reversible: true,
    focusedOracle: true,
    nearestRegression: true,
    nonInterfering: true,
    parentAcceptancePreserved: true,
    speculative: false,
    broadRedesign: false,
    protectedSideEffect: false,
    materialProductDecision: false,
    differentStableOwner: false,
  };
  const problemFixtures = [
    {
      name: 'same-contract failure is task-owned',
      input: { ...boundedBase, taskOwned: true },
      expected: 'task-owned-repair',
    },
    {
      name: 'active-path bounded defect repairs automatically',
      input: boundedBase,
      expected: 'bounded-adjacent-repair',
    },
    {
      name: 'different-owner bounded defect isolates and closes',
      input: { ...boundedBase, differentStableOwner: true },
      expected: 'isolated-and-closed',
    },
    {
      name: 'code smell without evidence is outside',
      input: { ...boundedBase, objectiveEvidence: false },
      expected: 'outside-autonomous-repair',
    },
    {
      name: 'unknown root cause is outside adjacent auto-repair',
      input: { ...boundedBase, rootCauseKnown: false },
      expected: 'outside-autonomous-repair',
    },
    {
      name: 'broad redesign is outside',
      input: { ...boundedBase, broadRedesign: true },
      expected: 'outside-autonomous-repair',
    },
    {
      name: 'protected side effect remains outside',
      input: { ...boundedBase, protectedSideEffect: true },
      expected: 'outside-autonomous-repair',
    },
    {
      name: 'material product choice remains outside',
      input: { ...boundedBase, materialProductDecision: true },
      expected: 'outside-autonomous-repair',
    },
    {
      name: 'missing non-interference proof is outside',
      input: { ...boundedBase, nonInterfering: false },
      expected: 'outside-autonomous-repair',
    },
  ];
  for (const fixture of problemFixtures) {
    assert.equal(classifyDiscoveredProblem(fixture.input), fixture.expected, fixture.name);
  }

  process.stdout.write('autonomous interruption/problem closure selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message || error}\n`);
  process.exitCode = 1;
});
