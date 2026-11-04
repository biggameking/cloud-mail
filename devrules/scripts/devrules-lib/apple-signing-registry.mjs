import fs from 'node:fs/promises';
import path from 'node:path';

import { scanForSecretMaterial } from './developer-services-secret-scan.mjs';

const DEVICE_ROLES = new Set(['primary', 'secondary', 'temporary', 'non-signing']);
const CERTIFICATE_STATUSES = new Set(['active', 'expired', 'revoked']);
const PROFILE_STATUSES = new Set(['active', 'invalid', 'expired', 'deleted']);
const LANE_KINDS = new Set(['account-automation', 'development', 'distribution-cloud', 'distribution-manual']);
const LANE_STATUSES = new Set(['active', 'pending-verification', 'frozen', 'migration-only', 'retiring']);
const ASSIGNMENT_STATUSES = new Set(['active', 'planned', 'reconciliation-required', 'review-frozen']);

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function issue(severity, code, file, field, message) {
  return { severity, code, file: file || '', field, message };
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function indexById(items, field, errors, filePath) {
  const result = new Map();
  asArray(items).forEach((item, index) => {
    const value = item?.[field];
    if (!hasText(value)) {
      errors.push(issue('error', 'REQUIRED_ID', filePath, `[${index}].${field}`, `${field} must be a non-empty string`));
      return;
    }
    if (result.has(value)) {
      errors.push(issue('error', 'DUPLICATE_ID', filePath, `[${index}].${field}`, `${value} is duplicated`));
      return;
    }
    result.set(value, item);
  });
  return result;
}

function requireArray(record, field, errors, filePath) {
  if (!Array.isArray(record?.[field])) {
    errors.push(issue('error', 'REQUIRED_ARRAY', filePath, field, `${field} must be an array`));
    return [];
  }
  return record[field];
}

function activeCertificate(certificate) {
  return certificate?.lifecycleStatus === 'active';
}

function targetFingerprint(profile) {
  return [profile?.projectRef, profile?.bundleId, profile?.targetRef, profile?.environment, profile?.platform]
    .filter((part) => hasText(part))
    .join('::');
}

export function validateAppleSigningRegistry(record, options = {}) {
  const filePath = options.filePath || '';
  const errors = scanForSecretMaterial(record, { filePath });
  const warnings = [];

  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    errors.push(issue('error', 'INVALID_RECORD', filePath, '', 'Apple signing registry must be a JSON object'));
    return { valid: false, errors, warnings };
  }
  if (record.schemaVersion !== 1) {
    errors.push(issue('error', 'SCHEMA_VERSION', filePath, 'schemaVersion', 'schemaVersion must be 1'));
  }
  if (record.recordType !== 'apple-signing-registry') {
    errors.push(issue('error', 'RECORD_TYPE', filePath, 'recordType', 'recordType must be apple-signing-registry'));
  }
  for (const field of ['registryId', 'accountRef', 'teamId', 'displayName', 'observedAt', 'status']) {
    if (!hasText(record[field])) errors.push(issue('error', 'REQUIRED_TEXT', filePath, field, `${field} must be a non-empty string`));
  }
  if (!record.policy || typeof record.policy !== 'object' || Array.isArray(record.policy)) {
    errors.push(issue('error', 'POLICY_REQUIRED', filePath, 'policy', 'policy must be an object'));
  } else {
    if (record.policy.developmentIdentityModel !== 'per-primary-device') {
      errors.push(issue('error', 'DEVELOPMENT_IDENTITY_POLICY', filePath, 'policy.developmentIdentityModel', 'development identities must be allocated per primary signing device'));
    }
    if (!Number.isInteger(record.policy.primaryDeviceLimit) || record.policy.primaryDeviceLimit < 1) {
      errors.push(issue('error', 'PRIMARY_DEVICE_LIMIT', filePath, 'policy.primaryDeviceLimit', 'primaryDeviceLimit must be a positive integer'));
    }
    if (record.policy.temporaryDeviceMode !== 'reuse-only-no-persistent-certificate') {
      errors.push(issue('error', 'TEMPORARY_DEVICE_POLICY', filePath, 'policy.temporaryDeviceMode', 'temporary devices must not create persistent certificates'));
    }
    if (record.policy.manualCertificateCreation !== 'deny-unless-capacity-reserved') {
      errors.push(issue('error', 'MANUAL_CREATION_POLICY', filePath, 'policy.manualCertificateCreation', 'manual certificate creation must fail closed unless capacity is reserved'));
    }
  }

  const devices = requireArray(record, 'devices', errors, filePath);
  const projects = requireArray(record, 'projects', errors, filePath);
  const allocationLanes = requireArray(record, 'allocationLanes', errors, filePath);
  const projectAssignments = requireArray(record, 'projectAssignments', errors, filePath);
  const quotaBuckets = requireArray(record, 'quotaBuckets', errors, filePath);
  const certificates = requireArray(record, 'certificates', errors, filePath);
  const profiles = requireArray(record, 'profiles', errors, filePath);
  const pendingRequests = requireArray(record, 'pendingRequests', errors, filePath);
  const constraints = requireArray(record, 'constraints', errors, filePath);

  const devicesById = indexById(devices, 'deviceRef', errors, filePath);
  const projectsById = indexById(projects, 'projectRef', errors, filePath);
  const lanesById = indexById(allocationLanes, 'laneRef', errors, filePath);
  const assignmentsByProject = indexById(projectAssignments, 'projectRef', errors, filePath);
  const quotasById = indexById(quotaBuckets, 'bucketId', errors, filePath);
  const certificatesById = indexById(certificates, 'certificateId', errors, filePath);
  const profilesById = indexById(profiles, 'profileRef', errors, filePath);
  indexById(pendingRequests, 'requestId', errors, filePath);
  indexById(constraints, 'constraintId', errors, filePath);

  devices.forEach((device, index) => {
    if (!DEVICE_ROLES.has(device?.role)) {
      errors.push(issue('error', 'DEVICE_ROLE', filePath, `devices[${index}].role`, 'device role is invalid'));
    }
    if (['temporary', 'non-signing'].includes(device?.role) && device?.persistentCertificateAllowed !== false) {
      errors.push(issue('error', 'DEVICE_PERSISTENT_IDENTITY_FORBIDDEN', filePath, `devices[${index}].persistentCertificateAllowed`, 'temporary and non-signing devices must forbid persistent certificates'));
    }
    if (device?.role === 'non-signing' && device?.signingEligible !== false) {
      errors.push(issue('error', 'NON_SIGNING_DEVICE_ELIGIBILITY', filePath, `devices[${index}].signingEligible`, 'non-signing devices must set signingEligible=false'));
    }
  });
  const primarySigningDevices = devices.filter((device) => (
    ['primary', 'secondary'].includes(device.role) && device.signingEligible === true
  ));
  if (Number.isInteger(record.policy?.primaryDeviceLimit) && primarySigningDevices.length > record.policy.primaryDeviceLimit) {
    errors.push(issue('error', 'PRIMARY_DEVICE_LIMIT_EXCEEDED', filePath, 'devices', 'eligible primary signing devices exceed policy.primaryDeviceLimit'));
  }

  allocationLanes.forEach((lane, index) => {
    const field = `allocationLanes[${index}]`;
    if (!LANE_KINDS.has(lane?.kind)) errors.push(issue('error', 'LANE_KIND', filePath, `${field}.kind`, 'allocation lane kind is invalid'));
    if (!LANE_STATUSES.has(lane?.status)) errors.push(issue('error', 'LANE_STATUS', filePath, `${field}.status`, 'allocation lane status is invalid'));
    if (lane?.newProjectEligible === true && lane?.status !== 'active') {
      errors.push(issue('error', 'LANE_INELIGIBLE_STATUS', filePath, `${field}.newProjectEligible`, `${lane.laneRef} cannot accept new projects while ${lane.status}`));
    }
    for (const deviceRef of asArray(lane?.deviceRefs)) {
      if (!devicesById.has(deviceRef)) errors.push(issue('error', 'LANE_DEVICE_MISSING', filePath, `${field}.deviceRefs`, `unknown deviceRef ${deviceRef}`));
    }
    for (const certificateId of asArray(lane?.certificateIds)) {
      const certificate = certificatesById.get(certificateId);
      if (!certificate) {
        errors.push(issue('error', 'LANE_CERTIFICATE_MISSING', filePath, `${field}.certificateIds`, `unknown certificateId ${certificateId}`));
        continue;
      }
      const typeMatches = lane.kind === 'development'
        ? certificate.type === 'apple-development'
        : lane.kind === 'distribution-cloud'
          ? certificate.type === 'distribution-managed'
          : lane.kind === 'distribution-manual'
            ? ['apple-distribution', 'ios-distribution'].includes(certificate.type)
            : false;
      if (!typeMatches) errors.push(issue('error', 'LANE_CERTIFICATE_TYPE', filePath, `${field}.certificateIds`, `${certificateId} does not match ${lane.kind}`));
      if (lane.newProjectEligible === true && !activeCertificate(certificate)) {
        errors.push(issue('error', 'LANE_CERTIFICATE_INACTIVE', filePath, `${field}.certificateIds`, `${certificateId} is not active`));
      }
      if (lane.newProjectEligible === true && lane.kind === 'distribution-manual' && certificate.keyCustody?.mode !== 'device-keychain') {
        errors.push(issue('error', 'LANE_CUSTODY_UNRESOLVED', filePath, `${field}.certificateIds`, `${certificateId} cannot accept new projects until key custody is verified`));
      }
      if (lane.newProjectEligible === true && certificate.action === 'freeze') {
        errors.push(issue('error', 'FROZEN_LANE_NEW_PROJECT', filePath, `${field}.newProjectEligible`, `${certificateId} is frozen and cannot accept new projects`));
      }
      if (lane.newProjectEligible === true && certificate.type === 'ios-distribution') {
        errors.push(issue('error', 'LEGACY_LANE_NEW_PROJECT', filePath, `${field}.newProjectEligible`, `${certificateId} is legacy and cannot accept new projects`));
      }
    }
    if (lane.kind === 'account-automation' && asArray(lane?.automationProfileRefs).length === 0) {
      errors.push(issue('error', 'ACCOUNT_LANE_PROFILE_REQUIRED', filePath, `${field}.automationProfileRefs`, 'account automation lane requires a logical automation profile reference'));
    }
    if (lane.kind !== 'account-automation' && asArray(lane?.certificateIds).length === 0) {
      errors.push(issue('error', 'SIGNING_LANE_CERTIFICATE_REQUIRED', filePath, `${field}.certificateIds`, `${lane.kind} lane requires at least one certificate`));
    }
  });

  projectAssignments.forEach((assignment, index) => {
    const field = `projectAssignments[${index}]`;
    const project = projectsById.get(assignment?.projectRef);
    if (!project) errors.push(issue('error', 'ASSIGNMENT_PROJECT_MISSING', filePath, `${field}.projectRef`, `unknown projectRef ${assignment?.projectRef}`));
    if (!ASSIGNMENT_STATUSES.has(assignment?.status)) errors.push(issue('error', 'ASSIGNMENT_STATUS', filePath, `${field}.status`, 'project assignment status is invalid'));
    const expectedKinds = [
      ['accountLaneRef', new Set(['account-automation'])],
      ['developmentLaneRef', new Set(['development'])],
      ['distributionLaneRef', new Set(['distribution-cloud', 'distribution-manual'])],
    ];
    for (const [referenceField, kinds] of expectedKinds) {
      const lane = lanesById.get(assignment?.[referenceField]);
      if (!lane) errors.push(issue('error', 'ASSIGNMENT_LANE_MISSING', filePath, `${field}.${referenceField}`, `unknown laneRef ${assignment?.[referenceField]}`));
      else if (!kinds.has(lane.kind)) errors.push(issue('error', 'ASSIGNMENT_LANE_KIND', filePath, `${field}.${referenceField}`, `${lane.laneRef} has incompatible kind ${lane.kind}`));
    }
    if (!devicesById.has(assignment?.releaseDeviceRef)) errors.push(issue('error', 'ASSIGNMENT_RELEASE_DEVICE_MISSING', filePath, `${field}.releaseDeviceRef`, `unknown deviceRef ${assignment?.releaseDeviceRef}`));
    const developmentLane = lanesById.get(assignment?.developmentLaneRef);
    if (project && developmentLane && !asArray(project.deviceRefs).some((deviceRef) => asArray(developmentLane.deviceRefs).includes(deviceRef))) {
      errors.push(issue('error', 'ASSIGNMENT_DEVELOPMENT_DEVICE_MISMATCH', filePath, `${field}.developmentLaneRef`, `${assignment.projectRef} is not located on a device served by ${developmentLane.laneRef}`));
    }
    if (project?.lifecycle === 'app-review') {
      const distributionLane = lanesById.get(assignment?.distributionLaneRef);
      if (assignment?.status !== 'review-frozen' || distributionLane?.status !== 'frozen') {
        errors.push(issue('error', 'REVIEW_ASSIGNMENT_NOT_FROZEN', filePath, field, `${assignment.projectRef} must retain a frozen distribution assignment during App Review`));
      }
    }
  });
  for (const project of projects) {
    if (!assignmentsByProject.has(project.projectRef)) errors.push(issue('error', 'PROJECT_ASSIGNMENT_MISSING', filePath, 'projectAssignments', `${project.projectRef} has no credential assignment`));
  }

  projects.forEach((project, index) => {
    for (const deviceRef of asArray(project?.deviceRefs)) {
      if (!devicesById.has(deviceRef)) errors.push(issue('error', 'PROJECT_DEVICE_MISSING', filePath, `projects[${index}].deviceRefs`, `unknown deviceRef ${deviceRef}`));
    }
    const bundleIds = asArray(project?.bundleIds);
    const seenBundles = new Set();
    bundleIds.forEach((bundle, bundleIndex) => {
      if (!hasText(bundle?.bundleId)) errors.push(issue('error', 'BUNDLE_ID_REQUIRED', filePath, `projects[${index}].bundleIds[${bundleIndex}].bundleId`, 'bundleId is required'));
      if (hasText(bundle?.bundleId) && seenBundles.has(bundle.bundleId)) errors.push(issue('error', 'DUPLICATE_BUNDLE_ID', filePath, `projects[${index}].bundleIds[${bundleIndex}].bundleId`, `${bundle.bundleId} is duplicated in the project`));
      seenBundles.add(bundle?.bundleId);
    });
    if (project?.locationStatus === 'other-device-unresolved') {
      warnings.push(issue('warning', 'PROJECT_DEVICE_UNRESOLVED', filePath, `projects[${index}].deviceRefs`, `${project.projectRef} must be reconciled from its owning Mac`));
    }
    if (project?.teamBindingStatus !== 'verified') {
      warnings.push(issue('warning', 'PROJECT_TEAM_UNVERIFIED', filePath, `projects[${index}].teamBindingStatus`, `${project.projectRef} Team binding is not verified`));
    }
  });

  quotaBuckets.forEach((bucket, index) => {
    if (!Array.isArray(bucket?.certificateTypes) || bucket.certificateTypes.length === 0) {
      errors.push(issue('error', 'QUOTA_TYPES_REQUIRED', filePath, `quotaBuckets[${index}].certificateTypes`, 'quota bucket must list certificate types'));
    }
    const observedCount = certificates.filter((certificate) => (
      certificate.quotaBucket === bucket.bucketId && activeCertificate(certificate)
    )).length;
    if (bucket.activeCount !== observedCount) {
      errors.push(issue('error', 'QUOTA_COUNT_MISMATCH', filePath, `quotaBuckets[${index}].activeCount`, `${bucket.bucketId} says ${bucket.activeCount}, registry contains ${observedCount} active certificates`));
    }
    if (Number.isInteger(bucket.observedLimit) && bucket.activeCount > bucket.observedLimit) {
      errors.push(issue('error', 'QUOTA_LIMIT_EXCEEDED', filePath, `quotaBuckets[${index}].activeCount`, `${bucket.bucketId} exceeds its observed limit`));
    }
    if (Number.isInteger(bucket.observedLimit) && bucket.activeCount >= bucket.observedLimit && bucket.creationAllowed !== false) {
      errors.push(issue('error', 'FULL_BUCKET_CREATION_ALLOWED', filePath, `quotaBuckets[${index}].creationAllowed`, `${bucket.bucketId} is full and must block creation`));
    }
  });

  const certificateFingerprintOwners = new Map();
  certificates.forEach((certificate, index) => {
    if (!CERTIFICATE_STATUSES.has(certificate?.lifecycleStatus)) {
      errors.push(issue('error', 'CERTIFICATE_STATUS', filePath, `certificates[${index}].lifecycleStatus`, 'certificate lifecycleStatus is invalid'));
    }
    if (!quotasById.has(certificate?.quotaBucket)) {
      errors.push(issue('error', 'CERTIFICATE_QUOTA_MISSING', filePath, `certificates[${index}].quotaBucket`, `unknown quota bucket ${certificate?.quotaBucket}`));
    } else if (!asArray(quotasById.get(certificate.quotaBucket).certificateTypes).includes(certificate.type)) {
      errors.push(issue('error', 'CERTIFICATE_QUOTA_TYPE_MISMATCH', filePath, `certificates[${index}].type`, `${certificate.type} is not allowed by ${certificate.quotaBucket}`));
    }
    if (certificate?.publicFingerprint !== undefined) {
      if (!/^[0-9A-F]{40}$/.test(certificate.publicFingerprint)) {
        errors.push(issue('error', 'CERTIFICATE_FINGERPRINT_FORMAT', filePath, `certificates[${index}].publicFingerprint`, 'publicFingerprint must be an uppercase SHA-1 certificate fingerprint'));
      } else if (certificateFingerprintOwners.has(certificate.publicFingerprint)) {
        errors.push(issue('error', 'DUPLICATE_CERTIFICATE_FINGERPRINT', filePath, `certificates[${index}].publicFingerprint`, `${certificate.certificateId} duplicates ${certificateFingerprintOwners.get(certificate.publicFingerprint)}`));
      } else {
        certificateFingerprintOwners.set(certificate.publicFingerprint, certificate.certificateId);
      }
    }
    if (certificate?.keyCustody?.mode === 'device-keychain') {
      if (!hasText(certificate?.publicFingerprint)) errors.push(issue('error', 'DEVICE_KEYCHAIN_FINGERPRINT_REQUIRED', filePath, `certificates[${index}].publicFingerprint`, 'device-keychain custody requires public certificate fingerprint evidence'));
      if (asArray(certificate?.keyCustody?.deviceRefs).length === 0) errors.push(issue('error', 'DEVICE_KEYCHAIN_DEVICE_REQUIRED', filePath, `certificates[${index}].keyCustody.deviceRefs`, 'device-keychain custody requires at least one deviceRef'));
      if (asArray(certificate?.keyCustody?.keychainRefs).length === 0) errors.push(issue('error', 'DEVICE_KEYCHAIN_REF_REQUIRED', filePath, `certificates[${index}].keyCustody.keychainRefs`, 'device-keychain custody requires at least one logical keychainRef'));
    }
    if (certificate?.keyCustody?.mode === 'unresolved' && (asArray(certificate?.keyCustody?.deviceRefs).length > 0 || asArray(certificate?.keyCustody?.keychainRefs).length > 0)) {
      errors.push(issue('error', 'UNRESOLVED_KEY_CUSTODY_REFERENCES', filePath, `certificates[${index}].keyCustody`, 'unresolved custody cannot claim device or keychain references'));
    }
    for (const deviceRef of asArray(certificate?.keyCustody?.deviceRefs)) {
      const device = devicesById.get(deviceRef);
      if (!device) {
        errors.push(issue('error', 'CERTIFICATE_DEVICE_MISSING', filePath, `certificates[${index}].keyCustody.deviceRefs`, `unknown deviceRef ${deviceRef}`));
      } else if (['temporary', 'non-signing'].includes(device.role)) {
        errors.push(issue('error', 'CERTIFICATE_ON_INELIGIBLE_DEVICE', filePath, `certificates[${index}].keyCustody.deviceRefs`, `${certificate.certificateId} cannot be assigned to ${device.role} device ${deviceRef}`));
      }
    }
    const declaredConsumers = new Set(asArray(certificate?.consumerProfileRefs));
    for (const profileRef of declaredConsumers) {
      const profile = profilesById.get(profileRef);
      if (!profile) errors.push(issue('error', 'CERTIFICATE_PROFILE_MISSING', filePath, `certificates[${index}].consumerProfileRefs`, `unknown profileRef ${profileRef}`));
      else if (!asArray(profile.certificateIds).includes(certificate.certificateId)) errors.push(issue('error', 'CERTIFICATE_PROFILE_BACKREF', filePath, `certificates[${index}].consumerProfileRefs`, `${profileRef} does not reference ${certificate.certificateId}`));
    }
    if (certificate?.action === 'revoke-ready' && declaredConsumers.size > 0) {
      errors.push(issue('error', 'REVOKE_WITH_CONSUMERS', filePath, `certificates[${index}].action`, `${certificate.certificateId} still has active profile consumers`));
    }
    if (certificate?.type === 'ios-distribution') {
      warnings.push(issue('warning', 'LEGACY_DISTRIBUTION_CERTIFICATE', filePath, `certificates[${index}].type`, `${certificate.certificateId} is a legacy iOS Distribution certificate; migrate consumers before retirement`));
    }
    if (certificate?.keyCustody?.mode === 'unresolved') {
      warnings.push(issue('warning', 'KEY_CUSTODY_UNRESOLVED', filePath, `certificates[${index}].keyCustody`, `${certificate.certificateId} key custody must be read back from its owning Mac`));
    }
  });

  const profileFingerprints = new Map();
  profiles.forEach((profile, index) => {
    if (!PROFILE_STATUSES.has(profile?.status)) {
      errors.push(issue('error', 'PROFILE_STATUS', filePath, `profiles[${index}].status`, 'profile status is invalid'));
    }
    if (!projectsById.has(profile?.projectRef)) {
      errors.push(issue('error', 'PROFILE_PROJECT_MISSING', filePath, `profiles[${index}].projectRef`, `unknown projectRef ${profile?.projectRef}`));
    } else if (hasText(profile?.bundleId)) {
      const projectBundles = asArray(projectsById.get(profile.projectRef).bundleIds).map((bundle) => bundle.bundleId);
      if (projectBundles.length > 0 && !projectBundles.includes(profile.bundleId)) {
        errors.push(issue('error', 'PROFILE_BUNDLE_NOT_OWNED', filePath, `profiles[${index}].bundleId`, `${profile.bundleId} is not registered to ${profile.projectRef}`));
      }
    }
    for (const certificateId of asArray(profile?.certificateIds)) {
      const certificate = certificatesById.get(certificateId);
      if (!certificate) errors.push(issue('error', 'PROFILE_CERTIFICATE_MISSING', filePath, `profiles[${index}].certificateIds`, `unknown certificateId ${certificateId}`));
      else if (!asArray(certificate.consumerProfileRefs).includes(profile.profileRef)) errors.push(issue('error', 'PROFILE_CERTIFICATE_BACKREF', filePath, `profiles[${index}].certificateIds`, `${certificateId} does not reference ${profile.profileRef}`));
    }
    if (!hasText(profile?.bundleId)) warnings.push(issue('warning', 'PROFILE_BUNDLE_UNRESOLVED', filePath, `profiles[${index}].bundleId`, `${profile.profileRef} needs Bundle ID readback`));
    const fingerprint = targetFingerprint(profile);
    if (profile.status === 'active' && fingerprint) {
      if (profileFingerprints.has(fingerprint)) warnings.push(issue('warning', 'DUPLICATE_ACTIVE_PROFILE', filePath, `profiles[${index}]`, `${profile.profileRef} overlaps ${profileFingerprints.get(fingerprint)}`));
      else profileFingerprints.set(fingerprint, profile.profileRef);
    }
  });

  const requiredConstraintTypes = [
    'zero-consumer-before-revoke',
    'registry-before-create',
    'temporary-device-no-persistent-certificate',
  ];
  for (const type of requiredConstraintTypes) {
    if (!constraints.some((constraint) => constraint.type === type && constraint.status === 'active')) {
      errors.push(issue('error', 'REQUIRED_SIGNING_CONSTRAINT_MISSING', filePath, 'constraints', `an active ${type} constraint is required`));
    }
  }

  const activeReviewProjects = projects.filter((project) => project.lifecycle === 'app-review');
  for (const project of activeReviewProjects) {
    const freezeConstraints = constraints.filter((constraint) => (
      constraint.type === 'review-chain-freeze'
      && constraint.status === 'active'
      && constraint.projectRef === project.projectRef
    ));
    if (freezeConstraints.length === 0) {
      errors.push(issue('error', 'REVIEW_CHAIN_NOT_FROZEN', filePath, 'constraints', `${project.projectRef} is in review but has no active signing-chain freeze`));
      continue;
    }
    const frozenCertificateIds = new Set(freezeConstraints.flatMap((constraint) => asArray(constraint.certificateIds)));
    const reviewCertificateIds = new Set(profiles
      .filter((profile) => profile.projectRef === project.projectRef && profile.status === 'active' && profile.environment === 'distribution')
      .flatMap((profile) => asArray(profile.certificateIds)));
    for (const certificateId of reviewCertificateIds) {
      if (!frozenCertificateIds.has(certificateId)) {
        errors.push(issue('error', 'REVIEW_CERTIFICATE_NOT_FROZEN', filePath, 'constraints', `${project.projectRef} distribution certificate ${certificateId} is missing from its review freeze`));
      }
      if (certificatesById.get(certificateId)?.action !== 'freeze') {
        errors.push(issue('error', 'REVIEW_CERTIFICATE_ACTION', filePath, 'certificates', `${project.projectRef} distribution certificate ${certificateId} must use action=freeze`));
      }
    }
  }
  constraints.forEach((constraint, index) => {
    if (hasText(constraint?.projectRef) && !projectsById.has(constraint.projectRef)) errors.push(issue('error', 'CONSTRAINT_PROJECT_MISSING', filePath, `constraints[${index}].projectRef`, `unknown projectRef ${constraint.projectRef}`));
    for (const certificateId of asArray(constraint?.certificateIds)) {
      if (!certificatesById.has(certificateId)) errors.push(issue('error', 'CONSTRAINT_CERTIFICATE_MISSING', filePath, `constraints[${index}].certificateIds`, `unknown certificateId ${certificateId}`));
    }
  });

  pendingRequests.forEach((request, index) => {
    if (!projectsById.has(request?.projectRef)) errors.push(issue('error', 'REQUEST_PROJECT_MISSING', filePath, `pendingRequests[${index}].projectRef`, `unknown projectRef ${request?.projectRef}`));
    if (!devicesById.has(request?.deviceRef)) errors.push(issue('error', 'REQUEST_DEVICE_MISSING', filePath, `pendingRequests[${index}].deviceRef`, `unknown deviceRef ${request?.deviceRef}`));
    const quota = quotasById.get(request?.quotaBucket);
    if (!quota) errors.push(issue('error', 'REQUEST_QUOTA_MISSING', filePath, `pendingRequests[${index}].quotaBucket`, `unknown quota bucket ${request?.quotaBucket}`));
    else if (!asArray(quota.certificateTypes).includes(request?.requestedCertificateType)) errors.push(issue('error', 'REQUEST_QUOTA_TYPE_MISMATCH', filePath, `pendingRequests[${index}].requestedCertificateType`, `${request?.requestedCertificateType} is not allowed by ${request?.quotaBucket}`));
    if (request?.status === 'quota-blocked' && quota?.creationAllowed !== false) errors.push(issue('error', 'REQUEST_BLOCK_MISMATCH', filePath, `pendingRequests[${index}].status`, `${request.requestId} is quota-blocked but its bucket permits creation`));
    const duplicateActive = certificates.some((certificate) => (
      certificate.type === request.requestedCertificateType
      && activeCertificate(certificate)
      && certificate.projectRef === request.projectRef
    ));
    if (duplicateActive) errors.push(issue('error', 'DUPLICATE_CERTIFICATE_REQUEST', filePath, `pendingRequests[${index}]`, `${request.projectRef} already has an active certificate of the requested type`));
  });

  const activeCertificateCount = certificates.filter(activeCertificate).length;
  const activeProfileCount = profiles.filter((profile) => profile.status === 'active').length;
  if (record.evidence?.activeCertificateCount !== activeCertificateCount) {
    errors.push(issue('error', 'EVIDENCE_CERTIFICATE_COUNT_MISMATCH', filePath, 'evidence.activeCertificateCount', `evidence says ${record.evidence?.activeCertificateCount}, registry contains ${activeCertificateCount} active certificates`));
  }
  if (record.evidence?.activeProfileCount !== activeProfileCount) {
    errors.push(issue('error', 'EVIDENCE_PROFILE_COUNT_MISMATCH', filePath, 'evidence.activeProfileCount', `evidence says ${record.evidence?.activeProfileCount}, registry contains ${activeProfileCount} active profiles`));
  }

  return { valid: errors.length === 0, errors, warnings };
}

export async function loadAppleSigningRegistryFiles(options = {}) {
  const registryRoot = path.resolve(options.registryRoot || process.cwd());
  const directory = path.resolve(options.directory || path.join(registryRoot, 'registry', 'apple-signing-records'));
  const file = options.file ? path.resolve(options.file) : null;
  const files = file
    ? [file]
    : await fs.readdir(directory, { withFileTypes: true })
      .then((entries) => entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json')).map((entry) => path.join(directory, entry.name)).sort())
      .catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
  const records = [];
  const errors = [];
  for (const filePath of files) {
    try {
      const record = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (options.team && record.teamId !== options.team) continue;
      if (options.account && record.accountRef !== options.account) continue;
      records.push({ filePath, record });
    } catch (error) {
      errors.push(issue('error', 'REGISTRY_PARSE_FAILED', filePath, '', error.message));
    }
  }
  return { registryRoot, directory, files, records, errors };
}

export function appleSigningMigrationPlan(record) {
  const reviewProjects = asArray(record.projects).filter((project) => project.lifecycle === 'app-review');
  const unresolvedDevices = asArray(record.devices).filter((device) => device.status !== 'verified' && device.role !== 'non-signing');
  const unresolvedCustody = asArray(record.certificates).filter((certificate) => certificate.keyCustody?.mode === 'unresolved');
  const legacyCertificates = asArray(record.certificates).filter((certificate) => certificate.type === 'ios-distribution');
  const blockedRequests = asArray(record.pendingRequests).filter((request) => request.status === 'quota-blocked');
  return [
    { phase: 'freeze-review-chain', status: reviewProjects.length ? 'active' : 'not-required', scope: reviewProjects.map((project) => project.projectRef), doneWhen: 'Every app-review project has an active certificate/profile freeze constraint.' },
    { phase: 'reconcile-device-identity', status: unresolvedDevices.length ? 'pending' : 'complete', scope: unresolvedDevices.map((device) => device.deviceRef), doneWhen: 'Both primary Macs and the temporary Mac have verified stable device records.' },
    { phase: 'reconcile-key-custody', status: unresolvedCustody.length ? 'pending' : 'complete', scope: unresolvedCustody.map((certificate) => certificate.certificateId), doneWhen: 'Every active manual certificate has an owning device/keychain reference or is proven unavailable.' },
    { phase: 'converge-development-identities', status: unresolvedDevices.length ? 'blocked-by-device-readback' : 'pending', scope: asArray(record.certificates).filter((certificate) => certificate.type === 'apple-development').map((certificate) => certificate.certificateId), doneWhen: 'Exactly one usable Apple Development identity is assigned to each primary Mac; no project creates its own development certificate.' },
    { phase: 'migrate-active-local-projects', status: 'pending', scope: asArray(record.projects).filter((project) => project.locationStatus === 'local-current-device' && project.teamBindingStatus === 'verified').map((project) => project.projectRef), doneWhen: 'Every verified local project references the account registry, explicit profiles, and an approved signing identity lane.' },
    { phase: 'retire-legacy-distribution', status: legacyCertificates.length ? 'pending' : 'complete', scope: legacyCertificates.map((certificate) => certificate.certificateId), doneWhen: 'All consumers have replacement profiles and the legacy certificates have zero consumers before explicit revocation.' },
    { phase: 'release-review-freeze', status: reviewProjects.length ? 'blocked-by-review' : 'not-required', scope: reviewProjects.map((project) => project.projectRef), doneWhen: 'App review is complete and the shipped artifact/signing lineage has been recorded.' },
    { phase: 'fulfill-pending-requests', status: blockedRequests.length ? 'blocked-by-quota' : 'complete', scope: blockedRequests.map((request) => request.requestId), doneWhen: 'A verified free slot or cloud-managed lane exists; the registry is updated before any certificate creation.' },
  ];
}

export function recommendAppleSigningAllocation(record, options = {}) {
  const lanes = asArray(record.allocationLanes);
  const project = asArray(record.projects).find((entry) => entry.projectRef === options.projectRef) || null;
  const existing = asArray(record.projectAssignments).find((entry) => entry.projectRef === options.projectRef) || null;
  if (existing) {
    return {
      mode: 'registered-project',
      projectRef: existing.projectRef,
      assignment: existing,
      lanes: {
        account: lanes.find((lane) => lane.laneRef === existing.accountLaneRef) || null,
        development: lanes.find((lane) => lane.laneRef === existing.developmentLaneRef) || null,
        distribution: lanes.find((lane) => lane.laneRef === existing.distributionLaneRef) || null,
      },
      blockedReasons: existing.status === 'active' ? [] : [`project assignment status is ${existing.status}`],
    };
  }
  const device = asArray(record.devices).find((entry) => entry.deviceRef === options.deviceRef) || null;
  const account = lanes.find((lane) => lane.kind === 'account-automation' && lane.status === 'active' && lane.newProjectEligible === true) || null;
  const development = device && device.persistentCertificateAllowed === true
    ? lanes.find((lane) => lane.kind === 'development' && lane.status === 'active' && lane.newProjectEligible === true && asArray(lane.deviceRefs).includes(device.deviceRef)) || null
    : null;
  const distributionKinds = options.manualDistribution === true
    ? ['distribution-manual']
    : ['distribution-cloud', 'distribution-manual'];
  const distribution = lanes.find((lane) => distributionKinds.includes(lane.kind) && lane.status === 'active' && lane.newProjectEligible === true) || null;
  const blockedReasons = [];
  if (!options.projectRef) blockedReasons.push('projectRef is required');
  if (!device) blockedReasons.push(`device ${options.deviceRef || '<missing>'} is not registered`);
  else if (device.persistentCertificateAllowed !== true) blockedReasons.push(`device ${device.deviceRef} cannot own a persistent development identity; assign the project to a primary Mac`);
  if (!account) blockedReasons.push('no active account automation lane is eligible');
  if (!development) blockedReasons.push('no verified development lane serves the selected device');
  if (!distribution) blockedReasons.push(options.manualDistribution === true ? 'no verified manual distribution lane is eligible' : 'no distribution lane is eligible');
  return {
    mode: 'new-project',
    projectRef: options.projectRef || null,
    project,
    device,
    assignment: account && development && distribution ? {
      projectRef: options.projectRef,
      accountLaneRef: account.laneRef,
      developmentLaneRef: development.laneRef,
      distributionLaneRef: distribution.laneRef,
      releaseDeviceRef: asArray(distribution.deviceRefs)[0] || asArray(development.deviceRefs)[0],
      status: 'planned',
    } : null,
    lanes: { account, development, distribution },
    blockedReasons,
  };
}
