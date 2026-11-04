import {
  UI_TOOL_VERSION,
  readUiReport,
  reportAction,
  stableJson,
  writeUiReport,
} from './support.mjs';
import { conservativeClaimCeiling } from './work-product-final-support.mjs';
import { buildProductSurfaceGraph } from './surface-graph-classified.mjs';
import { analyzeUiSnapshot } from './analysis.mjs';
import { analyzeAntiAiUi } from './anti-ai.mjs';
import { augmentAnalysisWithGovernance, evaluateUiGovernance } from './governance.mjs';
import { buildUiExecutionPlan } from './planning.mjs';
import {
  approveUiEvidence,
  recordUiEvidence,
  validateCurrentApproval,
} from './evidence-classified.mjs';
import { activateUiTask, compileUiTaskContract } from './task-contract-classified.mjs';
import { validateVisualProduction } from './visual-production.mjs';
import { validateVisualProductionArtifacts } from './visual-production-artifacts.mjs';
import {
  preflightUiActivationBoundary,
  preflightUiApprovalBoundary,
  preflightUiContractInputBoundary,
  preflightUiEvidenceInputBoundary,
  preflightUiRuntimeAuditBoundary,
} from './work-product-boundary-gates.mjs';
import {
  attachUiAgentContext,
  validateUiReadinessContract,
  validateUiReadinessEvidence,
} from './work-product-readiness.mjs';
import {
  deriveCurrentUiClaimCeiling,
  validateUiFinalContractBoundary,
  validateUiFinalEvidenceBoundary,
} from './work-product-final-gates.mjs';

export async function createUiSnapshot(repoPath, config) {
  const built = await buildProductSurfaceGraph(repoPath, config);
  const snapshot = {
    graph: built.graph,
    sourceFiles: built.sourceFiles,
    discovery: built.discovery,
  };
  const baseAnalysis = analyzeUiSnapshot(snapshot, config);
  const governance = await evaluateUiGovernance(repoPath, snapshot, config);
  const antiAi = analyzeAntiAiUi(snapshot, config);
  snapshot.analysis = augmentAnalysisWithGovernance(baseAnalysis, governance, antiAi);
  snapshot.plan = buildUiExecutionPlan(snapshot.analysis);
  return snapshot;
}

export async function runUiSurface(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const apply = options.apply === true;
  if (apply) await writeUiReport(repoPath, config.surfaceGraph, snapshot.graph);
  const blockers = snapshot.graph.issues.filter((issue) => issue.level === 'blocker');
  return {
    result: {
      ok: blockers.length === 0,
      command: 'surface',
      mode: apply ? 'apply' : 'dry-run',
      repo: repoPath,
      toolVersion: UI_TOOL_VERSION,
      surfaceGraphPath: config.surfaceGraph,
      sourceDigest: snapshot.graph.sourceDigest,
      authorityDigest: snapshot.graph.authority.digest,
      surfaceDigest: snapshot.graph.surfaceDigest,
      governance: snapshot.analysis.governance,
      antiAi: snapshot.analysis.antiAi,
      summary: snapshot.graph.summary,
      issues: snapshot.graph.issues,
      actions: [reportAction(apply, config.surfaceGraph)],
      exitCode: blockers.length ? 2 : 0,
    },
    snapshot,
  };
}

export async function runUiAnalyze(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const apply = options.apply === true;
  if (apply) {
    await writeUiReport(repoPath, config.surfaceGraph, snapshot.graph);
    await writeUiReport(repoPath, config.analysisReport, snapshot.analysis);
  }
  return {
    result: analysisResult(repoPath, config, snapshot, apply, 'analyze'),
    snapshot,
  };
}

export async function runUiPlan(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const taskContract = await readUiReport(repoPath, config.taskContractReport);
  snapshot.plan = attachUiAgentContext(snapshot.plan, taskContract, snapshot.graph);
  if (snapshot.plan.agentContext.status === 'contract_needs_repair') {
    return {
      result: {
        ...boundaryBlockedResult({
          command: 'plan', repoPath, options,
          reportPath: config.planReport, reportPathField: 'planReportPath',
          snapshot, errors: snapshot.plan.agentContext.readinessErrors,
        }),
        agentContext: snapshot.plan.agentContext,
      },
      snapshot,
    };
  }
  const apply = options.apply === true;
  if (apply) {
    await writeUiReport(repoPath, config.surfaceGraph, snapshot.graph);
    await writeUiReport(repoPath, config.analysisReport, snapshot.analysis);
    await writeUiReport(repoPath, config.planReport, snapshot.plan);
  }
  return {
    result: {
      ...analysisResult(repoPath, config, snapshot, apply, 'plan'),
      planReportPath: config.planReport,
      planDigest: snapshot.plan.planDigest,
      agentContext: snapshot.plan.agentContext,
      actions: [
        reportAction(apply, config.surfaceGraph),
        reportAction(apply, config.analysisReport),
        reportAction(apply, config.planReport),
      ],
      samples: snapshot.plan.actions.slice(0, 10),
    },
    snapshot,
  };
}

export async function runUiValidate(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const blockers = snapshot.analysis.findings.filter((item) => item.level === 'blocker');
  const reviews = snapshot.analysis.findings.filter((item) => item.level === 'review');
  const guidance = snapshot.analysis.findings.filter((item) => item.level === 'guidance');
  const report = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    status: blockers.length ? 'approval_blocked' : reviews.length || guidance.length ? 'ready_with_guidance' : 'ready',
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    analysisDigest: snapshot.analysis.analysisDigest,
    standardCoverage: snapshot.analysis.standardCoverage,
    governance: snapshot.analysis.governance,
    antiAi: snapshot.analysis.antiAi,
    summary: {
      blockers: blockers.length,
      reviews: reviews.length,
      guidance: guidance.length,
    },
    blockers,
    reviews,
    guidance,
  };
  const apply = options.apply === true;
  if (apply) await writeUiReport(repoPath, config.validationReport, report);
  return {
    result: {
      ok: blockers.length === 0,
      command: 'validate',
      mode: apply ? 'apply' : 'dry-run',
      repo: repoPath,
      validationReportPath: config.validationReport,
      ...report,
      actions: [reportAction(apply, config.validationReport)],
      exitCode: blockers.length ? 2 : 0,
    },
    snapshot,
    report,
  };
}

export async function runUiEvidence(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const boundary = await preflightUiEvidenceInputBoundary(
    repoPath,
    config,
    snapshot.graph,
    options,
  );
  const errors = boundary.errors.length ? boundary.errors : dedupeUiIssues([
    ...readinessBoundaryErrors(
      boundary.contract,
      boundary.input,
      snapshot.graph,
      false,
    ),
    ...validateUiFinalContractBoundary(boundary.contract),
    ...validateUiFinalEvidenceBoundary(boundary.input, boundary.contract, {
      requireCoverage: false,
    }),
  ]);
  if (errors.length) {
    return boundaryBlockedResult({
      command: 'evidence',
      repoPath,
      options,
      reportPath: config.runtimeEvidenceReport,
      reportPathField: 'runtimeEvidenceReportPath',
      snapshot,
      errors,
    });
  }
  return recordUiEvidence(repoPath, config, snapshot, options);
}

export async function runUiContract(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const boundary = await preflightUiContractInputBoundary(
    repoPath,
    snapshot.graph,
    options,
  );
  // Semantic readers require the raw contract shape accepted by preflight.
  const errors = boundary.errors.length ? boundary.errors : dedupeUiIssues([
    ...validateUiReadinessContract(boundary.input, snapshot.graph),
    ...validateUiFinalContractBoundary(boundary.input),
    ...validateVisualProduction(boundary.input, { required: true }),
  ]);
  if (errors.length) {
    return boundaryBlockedResult({
      command: 'contract',
      repoPath,
      options,
      reportPath: config.taskContractReport,
      reportPathField: 'taskContractReportPath',
      snapshot,
      errors,
    });
  }
  return compileUiTaskContract(repoPath, config, snapshot, options);
}

export async function runUiActivate(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const boundary = await preflightUiActivationBoundary(
    repoPath,
    config,
    snapshot.graph,
  );
  const errors = boundary.errors.length ? boundary.errors : dedupeUiIssues([
    ...validateUiReadinessContract(boundary.contract, snapshot.graph),
    ...validateUiFinalContractBoundary(boundary.contract),
    ...await validateVisualProductionArtifacts(repoPath, boundary.contract),
  ]);
  if (errors.length) {
    return boundaryBlockedResult({
      command: 'activate',
      repoPath,
      options,
      reportPath: config.activationReport,
      reportPathField: 'activationReportPath',
      snapshot,
      errors,
    });
  }
  return activateUiTask(repoPath, config, snapshot, options);
}

export async function runUiApprove(repoPath, config, options = {}) {
  const snapshot = await createUiSnapshot(repoPath, config);
  const boundary = await preflightUiApprovalBoundary(
    repoPath,
    config,
    snapshot.graph,
  );
  const errors = boundary.errors.length ? boundary.errors : dedupeUiIssues([
    ...readinessBoundaryErrors(
      boundary.contract,
      boundary.evidence,
      snapshot.graph,
      true,
    ),
    ...validateUiFinalContractBoundary(boundary.contract),
    ...validateUiFinalEvidenceBoundary(boundary.evidence, boundary.contract, {
      requireCoverage: true,
    }),
    ...await validateVisualProductionArtifacts(repoPath, boundary.contract, { evidence: boundary.evidence, completion: true }),
  ]);
  if (errors.length) {
    return boundaryBlockedResult({
      command: 'approve',
      repoPath,
      options,
      reportPath: config.approvalReport,
      reportPathField: 'approvalReportPath',
      snapshot,
      errors,
    });
  }
  return approveUiEvidence(repoPath, config, snapshot, snapshot.analysis, options);
}

export async function runUiAudit(repoPath, config, options = {}) {
  const stage = String(options.stage || 'runtime');
  if (!['static', 'runtime'].includes(stage)) throw new Error('ui audit --stage must be static or runtime');
  const snapshot = await createUiSnapshot(repoPath, config);
  let blockers = snapshot.analysis.findings.filter((item) => item.level === 'blocker');
  const reviews = snapshot.analysis.findings.filter((item) => item.level === 'review');
  const guidance = snapshot.analysis.findings.filter((item) => item.level === 'guidance');
  let runtime = {
    evidence: null,
    approval: null,
    evidenceScope: null,
    warnings: [],
    errors: [],
    claimCeiling: null,
  };
  if (stage === 'runtime') {
    const boundary = await preflightUiRuntimeAuditBoundary(
      repoPath,
      config,
      snapshot.graph,
    );
    if (boundary.errors.length) {
      blockers = dedupeUiIssues([...blockers, ...boundary.errors]);
      runtime.claimCeiling = conservativeClaimCeiling(boundary.contract, boundary.errors);
    } else {
      runtime = {
        ...runtime,
        ...await validateCurrentApproval(repoPath, config, snapshot, snapshot.analysis, options),
      };
      blockers.push(
        ...boundary.errors,
        ...readinessBoundaryErrors(
          boundary.contract,
          boundary.evidence,
          snapshot.graph,
          true,
        ),
        ...validateUiFinalContractBoundary(boundary.contract),
        ...validateUiFinalEvidenceBoundary(boundary.evidence, boundary.contract, {
          requireCoverage: true,
        }),
        ...runtime.errors,
        ...await validateVisualProductionArtifacts(repoPath, boundary.contract, { evidence: boundary.evidence, completion: true }),
      );
      blockers = dedupeUiIssues(blockers);
      guidance.push(...runtime.warnings);
      runtime.claimCeiling = deriveCurrentUiClaimCeiling(
        boundary.contract,
        boundary.evidence,
        {
          approvalReady: blockers.length === 0,
          requireCoverage: true,
        },
      );
    }
  }
  const report = {
    schemaVersion: 3,
    generatedAt: new Date().toISOString(),
    stage,
    status: blockers.length ? 'approval_blocked' : reviews.length || guidance.length ? 'ready_with_guidance' : 'ready',
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    analysisDigest: snapshot.analysis.analysisDigest,
    standardCoverage: snapshot.analysis.standardCoverage,
    governance: snapshot.analysis.governance,
    antiAi: snapshot.analysis.antiAi,
    evidenceDigest: runtime.evidence?.evidenceDigest || '',
    approvalDigest: runtime.approval?.approvalDigest || '',
    claimCeiling: runtime.claimCeiling,
    evidenceScope: runtime.evidenceScope,
    verification: runtime.approval?.verification || {
      verified: [],
      partial: [],
      notObserved: [],
      failed: [],
      manualConfirmation: [],
    },
    manualConfirmationRequired: runtime.approval?.manualConfirmationRequired || [],
    summary: {
      blockers: blockers.length,
      reviews: reviews.length,
      guidance: guidance.length,
      surfaces: snapshot.graph.summary.surfaces,
      observations: runtime.evidence?.observations?.length || 0,
      scopedSurfaces: runtime.evidenceScope?.coverageMode === 'explicit'
        ? runtime.evidenceScope.surfaceIds.length
        : snapshot.graph.summary.surfaces,
    },
    blockers,
    errors: blockers,
    reviews,
    guidance,
  };
  const apply = options.apply === true;
  if (apply) await writeUiReport(repoPath, config.auditReport, report);
  return {
    ok: blockers.length === 0,
    command: 'audit',
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    auditReportPath: config.auditReport,
    ...report,
    actions: [reportAction(apply, config.auditReport)],
    exitCode: blockers.length ? 2 : 0,
  };
}

export async function readUiReports(repoPath, config) {
  return {
    graph: await readUiReport(repoPath, config.surfaceGraph),
    analysis: await readUiReport(repoPath, config.analysisReport),
    plan: await readUiReport(repoPath, config.planReport),
    validation: await readUiReport(repoPath, config.validationReport),
    evidence: await readUiReport(repoPath, config.runtimeEvidenceReport),
    approval: await readUiReport(repoPath, config.approvalReport),
    audit: await readUiReport(repoPath, config.auditReport),
    taskContract: await readUiReport(repoPath, config.taskContractReport),
    activation: await readUiReport(repoPath, config.activationReport),
  };
}

function analysisResult(repoPath, config, snapshot, apply, command) {
  const blockers = snapshot.analysis.summary.blockers;
  return {
    ok: blockers === 0,
    command,
    mode: apply ? 'apply' : 'dry-run',
    repo: repoPath,
    analysisReportPath: config.analysisReport,
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    analysisDigest: snapshot.analysis.analysisDigest,
    standardCoverage: snapshot.analysis.standardCoverage,
    governance: snapshot.analysis.governance,
    antiAi: snapshot.analysis.antiAi,
    status: snapshot.analysis.status,
    summary: snapshot.analysis.summary,
    findings: snapshot.analysis.findings,
    actions: [
      reportAction(apply, config.surfaceGraph),
      reportAction(apply, config.analysisReport),
    ],
    exitCode: blockers ? 2 : 0,
  };
}

function readinessBoundaryErrors(contract, evidence, graph, requireCoverage) {
  return [
    ...validateUiReadinessContract(contract, graph),
    ...validateUiReadinessEvidence(evidence, contract, { requireCoverage }),
  ];
}

function boundaryBlockedResult({
  command,
  repoPath,
  options,
  reportPath,
  reportPathField,
  snapshot,
  errors,
}) {
  const blockers = dedupeUiIssues(errors);
  return {
    ok: false,
    command,
    mode: options.apply === true ? 'apply' : 'dry-run',
    repo: repoPath,
    [reportPathField]: reportPath,
    status: 'approval_blocked',
    sourceDigest: snapshot.graph.sourceDigest,
    authorityDigest: snapshot.graph.authority.digest,
    surfaceDigest: snapshot.graph.surfaceDigest,
    errors: blockers,
    actions: [{
      action: 'blocked_by_work_product_boundary',
      path: reportPath,
    }],
    exitCode: 2,
  };
}

function dedupeUiIssues(issues) {
  return [...new Map((issues || []).map((item) => [
    [
      item.code || item.rule || '',
      stableJson(item.surfaceIds || []),
      stableJson(item.constraintIds || []),
      stableJson(item.fields || []),
      stableJson(item.evidenceRefs || []),
      item.path || '',
    ].join('\0'),
    item,
  ])).values()].sort((left, right) => (
    String(left.code || left.rule || '').localeCompare(String(right.code || right.rule || ''))
    || String(left.path || '').localeCompare(String(right.path || ''))
  ));
}
