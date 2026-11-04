import { stableRef } from './retrospective-privacy.mjs';

export function shellCommand(command, args) {
  return { command, args };
}

export function finding({
  id,
  severity,
  summary,
  automatable,
  remediation,
  evidence = [],
}) {
  return {
    id,
    severity,
    summary,
    automatable,
    remediation,
    evidence,
  };
}

export function findingPriority(value) {
  return value.severity === 'error' ? 0 : value.severity === 'warning' ? 1 : 2;
}

function layer(status, evidence, findingIds = []) {
  return { status, evidence, findingIds };
}

function recoveryLayer(inventory) {
  if (inventory.entrypoints.length === 0) {
    return layer('not-applicable', {
      reason: 'no automation entrypoint detected',
      inspectedScriptCount: inventory.recovery.inspectedScriptCount,
    });
  }
  if (inventory.recovery.effectfulScriptCount === 0) {
    return layer('unknown', {
      reason: 'entrypoints exist, but no project-owned effectful script body was available for static recovery inspection',
      inspectedScriptCount: inventory.recovery.inspectedScriptCount,
      opaqueEntrypointCount: inventory.recovery.opaqueEntrypointCount,
    });
  }
  const complete = inventory.recovery.unprovenCount === 0
    && inventory.recovery.opaqueEntrypointCount === 0;
  return layer(complete ? 'pass' : 'needs-attention', {
    evidenceStrength: 'static-signal',
    effectfulScriptCount: inventory.recovery.effectfulScriptCount,
    observedCount: inventory.recovery.observedCount,
    unprovenCount: inventory.recovery.unprovenCount,
    unproven: inventory.recovery.unproven,
    unprovenTruncated: inventory.recovery.unprovenTruncated,
    opaqueEntrypointCount: inventory.recovery.opaqueEntrypointCount,
    note: 'Static signals identify review targets; only a verified interruption/resume or reconciliation run proves recovery.',
  }, inventory.recovery.unprovenCount ? ['automation-recovery-unproven'] : []);
}

function observabilityLayer(inventory, receiptEvidence) {
  if (inventory.entrypoints.length === 0) {
    return layer('not-applicable', {
      reason: 'no automation entrypoint detected',
      auditJsonAvailable: true,
      workReceiptStatus: receiptEvidence.status,
      workReceiptCount: receiptEvidence.count,
    });
  }
  if (inventory.observability.effectfulScriptCount === 0) {
    return layer('unknown', {
      reason: 'entrypoints exist, but no project-owned effectful script body was available for static machine-output inspection',
      auditJsonAvailable: true,
      workReceiptStatus: receiptEvidence.status,
      workReceiptCount: receiptEvidence.count,
    });
  }
  const complete = inventory.observability.unprovenCount === 0;
  return layer(complete ? 'pass' : 'needs-attention', {
    evidenceStrength: 'static-signal',
    auditJsonAvailable: true,
    effectfulScriptCount: inventory.observability.effectfulScriptCount,
    machineReadableCount: inventory.observability.observedCount,
    unprovenCount: inventory.observability.unprovenCount,
    unproven: inventory.observability.unproven,
    unprovenTruncated: inventory.observability.unprovenTruncated,
    workReceiptStatus: receiptEvidence.status,
    workReceiptCount: receiptEvidence.count,
    note: 'A JSON flag or receipt is observable evidence, not proof that every outcome and failure is accounted for.',
  }, inventory.observability.unprovenCount ? ['automation-observability-unproven'] : []);
}

export function assessAutomationLayers({
  layout,
  truth,
  inventory,
  historicalContext,
  repeated,
  receiptEvidence,
}) {
  const findings = [];

  if (!layout.adopted) {
    findings.push(finding({
      id: layout.incomplete ? 'devrules-instance-incomplete' : 'devrules-not-adopted',
      severity: 'error',
      summary: layout.incomplete
        ? 'The repository has an incomplete devrules instance, so mandatory Project Truth bootstrap cannot be trusted.'
        : 'The repository has not adopted devrules and therefore has no mandatory Project Truth apply lifecycle.',
      automatable: layout.incomplete ? 'review-required' : 'yes',
      remediation: layout.incomplete
        ? shellCommand('devrules', ['audit', '--repo', layout.repoPath, '--strict', '--json'])
        : shellCommand('devrules', ['init', '--repo', layout.repoPath, '--apply', '--json']),
    }));
  } else if (truth.issues.length > 0) {
    findings.push(finding({
      id: 'project-truth-invalid',
      severity: 'error',
      summary: 'The mandatory Project Truth source is missing or invalid.',
      automatable: truth.issues.length === 1 && truth.issues[0] === 'project truth file is missing'
        ? 'yes'
        : 'review-required',
      remediation: shellCommand('devrules', ['truth', 'bootstrap', '--repo', layout.repoPath, '--apply', '--json']),
      evidence: truth.issues,
    }));
  }

  if (!inventory.profilePresent) {
    findings.push(finding({
      id: 'project-profile-missing',
      severity: 'warning',
      summary: 'Project commands and architecture are not discoverable from the project profile.',
      automatable: 'partially',
      remediation: layout.sharedTemplate
        ? {
          workflow: 'devrules/workflows/devrules-script-automation.md',
          next: 'Refresh the tracked shared-template profile at personal-records/source-project-profile.md and record only locally verified commands.',
        }
        : shellCommand('devrules', ['init', '--repo', layout.repoPath, '--apply', '--json']),
    }));
  } else if (inventory.profile.missing.length > 0) {
    const candidates = Object.fromEntries(inventory.profile.missing.map((task) => [
      task,
      inventory.commandCandidates[task],
    ]));
    findings.push(finding({
      id: 'project-command-catalog-incomplete',
      severity: 'warning',
      summary: `Project profile is missing ${inventory.profile.missing.join(', ')} command entries.`,
      automatable: 'partially',
      remediation: {
        workflow: 'devrules/workflows/devrules-script-automation.md',
        next: 'Review the generated candidates, run the selected repository-native commands, and record only proven commands or an explicit N/A in project-profile.md.',
      },
      evidence: {
        missing: inventory.profile.missing,
        candidates,
      },
    }));
  }

  if (!inventory.packageAutomation.valid) {
    findings.push(finding({
      id: 'package-script-catalog-invalid',
      severity: 'warning',
      summary: 'package.json exists but cannot be parsed, so its repeatable commands are unavailable to automation.',
      automatable: 'review-required',
      remediation: {
        next: 'Repair package.json syntax and rerun the automation audit.',
      },
    }));
  }

  if (inventory.entrypoints.length === 0) {
    findings.push(finding({
      id: 'automation-entrypoint-missing',
      severity: 'warning',
      summary: 'No project-owned script, task runner, or package script entrypoint was detected.',
      automatable: 'partially',
      remediation: {
        workflow: 'devrules/workflows/devrules-script-automation.md',
        next: 'Promote the first proven repeated project procedure into one dry-run-first, idempotent project-owned entrypoint.',
      },
    }));
  }

  if (inventory.verificationCapabilities.length === 0) {
    findings.push(finding({
      id: 'verification-entrypoint-missing',
      severity: 'warning',
      summary: 'No test, build, lint, typecheck, check, or verify command is currently discoverable.',
      automatable: 'partially',
      remediation: {
        workflow: 'devrules/workflows/code-change.md',
        next: 'Review generated command candidates, prove the smallest repository-native verification command, and register it in project-profile.md.',
      },
      evidence: {
        candidates: Object.fromEntries(['test', 'build', 'lint'].map((task) => [
          task,
          inventory.commandCandidates[task],
        ])),
      },
    }));
  }

  if (inventory.recovery.unprovenCount > 0) {
    findings.push(finding({
      id: 'automation-recovery-unproven',
      severity: 'warning',
      summary: `${inventory.recovery.unprovenCount} effectful project script(s) lack static evidence of an apply gate plus idempotency or recovery handling.`,
      automatable: 'review-required',
      remediation: {
        workflow: 'devrules/workflows/repeatable-task-automation.md',
        next: 'Review the named scripts, add a dry-run/apply boundary and the smallest real idempotency, checkpoint, resume, or reconciliation contract, then prove interruption recovery.',
      },
      evidence: inventory.recovery.unproven,
    }));
  }

  if (inventory.observability.unprovenCount > 0) {
    findings.push(finding({
      id: 'automation-observability-unproven',
      severity: 'warning',
      summary: `${inventory.observability.unprovenCount} effectful project script(s) lack a statically discoverable machine-readable result contract.`,
      automatable: 'review-required',
      remediation: {
        workflow: 'devrules/workflows/devrules-script-automation.md',
        next: 'Add a stable --json result with explicit status, action accounting, limitations, and a private work receipt after verified completion.',
      },
      evidence: inventory.observability.unproven,
    }));
  }

  if (repeated.evidence.length > 0) {
    findings.push(finding({
      id: 'repeated-manual-work-observed',
      severity: 'warning',
      summary: `${repeated.evidence.length} project-matched direct-user signal(s) describe repeated manual work that should be reviewed for automation.`,
      automatable: 'candidate',
      remediation: {
        workflow: 'devrules/workflows/repeatable-task-automation.md',
        next: 'Confirm semantic stability, compile one action contract, pilot one item, verify it, and then promote it into a project-owned reusable capability.',
      },
      evidence: repeated.evidence,
    }));
  }

  if (historicalContext.status === 'not-run') {
    findings.push(finding({
      id: 'historical-automation-signals-not-indexed',
      severity: 'info',
      summary: 'The private retrospective index has not run, so repeated-manual-work evidence could not be included.',
      automatable: 'yes',
      remediation: shellCommand('devrules', ['retrospective', 'backfill', '--apply', '--json']),
    }));
  } else if (historicalContext.status === 'unavailable') {
    findings.push(finding({
      id: 'historical-automation-signals-unavailable',
      severity: 'info',
      summary: 'The private retrospective index could not be read; repository inspection continued without conversation-derived candidates.',
      automatable: 'diagnose',
      remediation: shellCommand('devrules', ['retrospective', 'status', '--json']),
    }));
  }

  findings.sort((left, right) => (
    findingPriority(left) - findingPriority(right)
    || left.id.localeCompare(right.id)
  ));

  const discoveryFindingIds = findings
    .filter((item) => [
      'devrules-instance-incomplete',
      'devrules-not-adopted',
      'project-truth-invalid',
      'project-profile-missing',
      'historical-automation-signals-not-indexed',
      'historical-automation-signals-unavailable',
    ].includes(item.id))
    .map((item) => item.id);
  const discoveryBlocked = findings.some((item) => (
    item.severity === 'error' && discoveryFindingIds.includes(item.id)
  ));
  const layers = {
    discovery: layer(
      discoveryBlocked ? 'blocked' : discoveryFindingIds.length ? 'needs-attention' : 'pass',
      {
        devrulesAdopted: layout.adopted,
        projectTruth: truth.issues.length ? 'invalid' : 'pass',
        projectProfile: inventory.profilePresent ? 'present' : 'missing',
        historicalSignals: historicalContext.status,
        repeatedManualWorkCount: repeated.evidence.length,
        privacyFilteredCount: repeated.privacyFilteredCount,
      },
      discoveryFindingIds,
    ),
    standardization: layer(
      !inventory.profilePresent || inventory.profile.missing.length
        ? 'needs-attention'
        : 'pass',
      {
        recordedCommands: inventory.profile.recorded,
        explicitlyNotApplicable: inventory.profile.notApplicable,
        missingCommands: inventory.profile.missing,
        commandCandidates: inventory.commandCandidates,
      },
      findings
        .filter((item) => ['project-profile-missing', 'project-command-catalog-incomplete'].includes(item.id))
        .map((item) => item.id),
    ),
    execution: layer(
      inventory.entrypoints.length ? 'pass' : 'needs-attention',
      {
        entrypoints: inventory.entrypoints,
        packageScriptCount: Object.keys(inventory.packageAutomation.scripts).length,
        projectScriptCount: inventory.scripts.length,
      },
      findings.filter((item) => item.id === 'automation-entrypoint-missing').map((item) => item.id),
    ),
    verification: layer(
      inventory.verificationCapabilities.length ? 'pass' : 'needs-attention',
      {
        capabilities: inventory.verificationCapabilities,
        commandCandidates: Object.fromEntries(['test', 'build', 'lint'].map((task) => [
          task,
          inventory.commandCandidates[task],
        ])),
      },
      findings.filter((item) => item.id === 'verification-entrypoint-missing').map((item) => item.id),
    ),
    recovery: recoveryLayer(inventory),
    observability: observabilityLayer(inventory, receiptEvidence),
  };
  return { findings, layers };
}

function actionClassification(item) {
  if (item.automatable === 'yes' && item.remediation?.command) return 'safe-command';
  if (item.automatable === 'candidate') return 'candidate';
  return 'review-required';
}

export function buildRemediationPlan(findings) {
  const actions = findings.map((item) => {
    const classification = actionClassification(item);
    return {
      actionId: stableRef('automation-action', JSON.stringify({
        repo: item.repo,
        findingId: item.id,
        remediation: item.remediation,
      }), 20),
      classification,
      repo: item.repo,
      repoName: item.repoName,
      findingId: item.id,
      severity: item.severity,
      summary: item.summary,
      remediation: item.remediation,
    };
  });
  return {
    safeCommands: actions.filter((item) => item.classification === 'safe-command'),
    reviewRequired: actions.filter((item) => item.classification === 'review-required'),
    candidates: actions.filter((item) => item.classification === 'candidate'),
    counts: {
      safeCommands: actions.filter((item) => item.classification === 'safe-command').length,
      reviewRequired: actions.filter((item) => item.classification === 'review-required').length,
      candidates: actions.filter((item) => item.classification === 'candidate').length,
    },
  };
}
