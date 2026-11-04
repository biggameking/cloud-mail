import {
  appleSigningMigrationPlan,
  loadAppleSigningRegistryFiles,
  recommendAppleSigningAllocation,
  validateAppleSigningRegistry,
} from './apple-signing-registry.mjs';

function selectedRecord(record, options) {
  const projects = Array.isArray(record.projects) ? record.projects : [];
  const certificates = Array.isArray(record.certificates) ? record.certificates : [];
  const profilesAll = Array.isArray(record.profiles) ? record.profiles : [];
  const devices = Array.isArray(record.devices) ? record.devices : [];
  const quotaBuckets = Array.isArray(record.quotaBuckets) ? record.quotaBuckets : [];
  const pendingRequests = Array.isArray(record.pendingRequests) ? record.pendingRequests : [];
  const allocationLanes = Array.isArray(record.allocationLanes) ? record.allocationLanes : [];
  const projectAssignments = Array.isArray(record.projectAssignments) ? record.projectAssignments : [];
  const project = options.project
    ? projects.find((entry) => entry.projectRef === options.project)
    : null;
  const certificateId = options.certificate || options['certificate-id'];
  const certificate = certificateId
    ? certificates.find((entry) => entry.certificateId === certificateId)
    : null;
  const device = options.device
    ? devices.find((entry) => entry.deviceRef === options.device)
    : null;
  const assignment = project
    ? projectAssignments.find((entry) => entry.projectRef === project.projectRef) || null
    : null;
  const profiles = certificate
    ? profilesAll.filter((entry) => (certificate.consumerProfileRefs || []).includes(entry.profileRef))
    : project
      ? profilesAll.filter((entry) => entry.projectRef === project.projectRef)
      : [];
  return {
    registryId: record.registryId,
    accountRef: record.accountRef,
    teamId: record.teamId,
    status: record.status,
    observedAt: record.observedAt,
    summary: {
      devices: devices.length,
      projects: projects.length,
      certificates: certificates.length,
      activeProfiles: profilesAll.filter((entry) => entry.status === 'active').length,
      pendingRequests: pendingRequests.length,
      allocationLanes: allocationLanes.length,
      projectAssignments: projectAssignments.length,
      fullQuotaBuckets: quotaBuckets.filter((entry) => entry.creationAllowed === false).map((entry) => entry.bucketId),
    },
    quotaBuckets,
    allocationLanes,
    selection: {
      project,
      assignment,
      assignedLanes: assignment ? {
        account: allocationLanes.find((entry) => entry.laneRef === assignment.accountLaneRef) || null,
        development: allocationLanes.find((entry) => entry.laneRef === assignment.developmentLaneRef) || null,
        distribution: allocationLanes.find((entry) => entry.laneRef === assignment.distributionLaneRef) || null,
      } : null,
      certificate,
      device,
      profiles,
    },
  };
}

export async function runAppleSigningRegistryCommand(action, options = {}, context = {}) {
  const loaded = await loadAppleSigningRegistryFiles({
    registryRoot: context.registryRoot,
    directory: options.directory,
    file: options.file,
    team: options.team,
    account: options.account,
  });
  const validationResults = loaded.records.map(({ filePath, record }) => ({
    filePath,
    record,
    validation: validateAppleSigningRegistry(record, { filePath }),
  }));
  const errors = [
    ...loaded.errors,
    ...validationResults.flatMap((entry) => entry.validation.errors),
  ];
  const warnings = validationResults.flatMap((entry) => entry.validation.warnings);
  if (loaded.records.length === 0 && errors.length === 0) {
    errors.push({
      severity: 'error',
      code: 'REGISTRY_NOT_FOUND',
      file: loaded.directory,
      field: '',
      message: 'no Apple signing registry record matched the selection',
    });
  }
  const strictFailure = options.strict === true && warnings.length > 0;
  const status = errors.length > 0 || strictFailure ? 'fail' : warnings.length > 0 ? 'pass-with-warnings' : 'pass';
  const base = {
    schemaVersion: 1,
    action,
    status,
    registryRoot: loaded.registryRoot,
    directory: loaded.directory,
    summary: {
      records: loaded.records.length,
      errors: errors.length,
      warnings: warnings.length,
    },
    errors,
    warnings,
  };
  if (action === 'validate') return base;
  if (action === 'inspect') {
    return {
      ...base,
      records: validationResults.map(({ record }) => selectedRecord(record, options)),
    };
  }
  if (action === 'plan') {
    return {
      ...base,
      records: validationResults.map(({ filePath, record }) => ({
        filePath,
        registryId: record.registryId,
        teamId: record.teamId,
        phases: appleSigningMigrationPlan(record),
      })),
    };
  }
  if (action === 'allocate') {
    return {
      ...base,
      records: validationResults.map(({ filePath, record }) => ({
        filePath,
        registryId: record.registryId,
        teamId: record.teamId,
        recommendation: recommendAppleSigningAllocation(record, {
          projectRef: options.project,
          deviceRef: options.device,
          manualDistribution: options.manualDistribution === true || options['manual-distribution'] === true,
        }),
      })),
    };
  }
  throw new Error(`unsupported Apple signing registry action: ${action}`);
}

export function renderAppleSigningRegistryResult(result) {
  const lines = [
    `Apple signing registry ${result.action}: ${result.status}`,
    `records=${result.summary.records} errors=${result.summary.errors} warnings=${result.summary.warnings}`,
  ];
  for (const entry of result.records || []) {
    if (result.action === 'inspect') {
      lines.push(`- ${entry.registryId}: team=${entry.teamId}, certificates=${entry.summary.certificates}, profiles=${entry.summary.activeProfiles}`);
      if (entry.summary.fullQuotaBuckets.length) lines.push(`  full quota buckets: ${entry.summary.fullQuotaBuckets.join(', ')}`);
    } else if (result.action === 'plan') {
      lines.push(`- ${entry.registryId}`);
      for (const phase of entry.phases) lines.push(`  ${phase.phase}: ${phase.status} (${phase.scope.join(', ') || 'none'})`);
    } else if (result.action === 'allocate') {
      const recommendation = entry.recommendation;
      lines.push(`- ${entry.registryId}: ${recommendation.projectRef || '<missing-project>'} (${recommendation.mode})`);
      if (recommendation.assignment) lines.push(`  account=${recommendation.assignment.accountLaneRef} development=${recommendation.assignment.developmentLaneRef} distribution=${recommendation.assignment.distributionLaneRef}`);
      for (const reason of recommendation.blockedReasons) lines.push(`  blocked: ${reason}`);
    }
  }
  for (const entry of result.errors) lines.push(`ERROR ${entry.code}: ${entry.message}`);
  for (const entry of result.warnings) lines.push(`WARN ${entry.code}: ${entry.message}`);
  return lines.join('\n');
}

export function appleSigningRegistryCommandFailed(result) {
  return result.status === 'fail';
}
