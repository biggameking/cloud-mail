import { validateCredentialReference } from './developer-service-credential-reference.mjs';

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function issue(code, filePath, field, message) {
  return { severity: 'error', code, file: filePath || '', field, message };
}

const APPLE_BROWSER_FALLBACK_REASONS = new Set([
  'bootstrap',
  'interactive-account-holder-action',
  'website-only-operation',
  'verified-current-api-gap',
]);
const APPLE_READINESS_STATUSES = new Set([
  'unknown',
  'not-required',
  'active',
  'complete',
  'attention-required',
  'blocked',
]);

function validateStringArray(value, field, filePath) {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.every((entry) => hasText(entry))) return [];
  return [issue(
    'INVALID_STRING_ARRAY',
    filePath,
    field,
    `${field} must be an array of non-empty strings`,
  )];
}

export function validateAutomationProfileMetadata(profile, options = {}) {
  const field = options.field || 'automationProfile';
  const filePath = options.filePath || '';
  const errors = [];
  if (!hasText(profile?.credentialRef) && !(profile?.credentialRef && typeof profile.credentialRef === 'object')) {
    errors.push(issue(
      'REQUIRED_TEXT',
      filePath,
      `${field}.credentialRef`,
      'credentialRef must be a non-empty legacy reference or structured credential reference',
    ));
  } else if (profile?.credentialRef && typeof profile.credentialRef === 'object') {
    const validation = validateCredentialReference(profile.credentialRef);
    for (const message of validation.errors) {
      errors.push(issue(
        'INVALID_CREDENTIAL_REF',
        filePath,
        `${field}.credentialRef`,
        message,
      ));
    }
    if (
      hasText(options.accountRef)
      && hasText(profile.credentialRef.credentialId)
      && !profile.credentialRef.credentialId.startsWith(`${options.accountRef}:`)
    ) {
      errors.push(issue(
        'CREDENTIAL_ACCOUNT_NAMESPACE',
        filePath,
        `${field}.credentialRef.credentialId`,
        `credentialId must start with ${options.accountRef}: so device storage cannot cross account boundaries`,
      ));
    }
  }
  if (profile?.priority !== undefined && (!Number.isInteger(profile.priority) || profile.priority < 1)) {
    errors.push(issue(
      'INVALID_AUTOMATION_PRIORITY',
      filePath,
      `${field}.priority`,
      'automation priority must be a positive integer',
    ));
  }
  errors.push(...validateStringArray(profile?.capabilities, `${field}.capabilities`, filePath));
  errors.push(...validateStringArray(profile?.fallbackFor, `${field}.fallbackFor`, filePath));
  return errors;
}

function validateAppleBrowserFallback(profile, field, filePath) {
  const fallbackFor = profile?.fallbackFor;
  if (!Array.isArray(fallbackFor) || fallbackFor.length === 0) {
    return [issue(
      'APPLE_BROWSER_FALLBACK_REASON_REQUIRED',
      filePath,
      `${field}.fallbackFor`,
      'Apple browser profiles must declare bounded fallback reasons',
    )];
  }
  const unsupported = fallbackFor.filter((reason) => !APPLE_BROWSER_FALLBACK_REASONS.has(reason));
  if (unsupported.length === 0) return [];
  return [issue(
    'APPLE_BROWSER_FALLBACK_REASON_INVALID',
    filePath,
    `${field}.fallbackFor`,
    `unsupported Apple browser fallback reason(s): ${unsupported.join(', ')}`,
  )];
}

export function validateUniqueAutomationPriorities(profiles, options = {}) {
  const filePath = options.filePath || '';
  const fieldPrefix = options.fieldPrefix || 'automationProfiles';
  const errors = [];
  const priorities = new Set();
  profiles.forEach((profile, index) => {
    if (profile?.status === 'retired') return;
    if (!Number.isInteger(profile?.priority)) return;
    if (priorities.has(profile.priority)) {
      errors.push(issue(
        'DUPLICATE_AUTOMATION_PRIORITY',
        filePath,
        `${fieldPrefix}[${index}].priority`,
        'automation profile priorities must be unique within one account',
      ));
    }
    priorities.add(profile.priority);
  });
  return errors;
}

export function validateAppleDeveloperAccount(record, options = {}) {
  if (record?.provider !== 'apple' || record?.status !== 'active') return [];
  const filePath = options.filePath || '';
  const errors = [];
  const profiles = Array.isArray(record.automationProfiles) ? record.automationProfiles : [];
  const currentProfiles = profiles.filter((profile) => profile?.status !== 'retired');

  if (!hasText(record.identity?.teamId)) {
    errors.push(issue(
      'APPLE_TEAM_ID_REQUIRED',
      filePath,
      'identity.teamId',
      'active Apple account records must include the non-secret Team ID',
    ));
  }
  for (const readinessField of [
    'apiAccess',
    'agreements',
    'tax',
    'banking',
    'complianceReview',
    'dsaTraderVerification',
  ]) {
    const value = record?.readiness?.[readinessField];
    if (!APPLE_READINESS_STATUSES.has(value)) {
      errors.push(issue(
        'APPLE_ACCOUNT_READINESS_STATUS_REQUIRED',
        filePath,
        `readiness.${readinessField}`,
        `Apple account readiness must use a status (${[...APPLE_READINESS_STATUSES].join(', ')}), never form values`,
      ));
    }
  }
  if (!currentProfiles.some((profile) => (
    ['rest-api', 'cli'].includes(profile?.method)
    && ['configured', 'verified'].includes(profile?.status)
  ))) {
    errors.push(issue(
      'APPLE_API_PROFILE_REQUIRED',
      filePath,
      'automationProfiles',
      'active Apple account records need a configured or verified API/CLI automation profile',
    ));
  }
  profiles.forEach((profile, index) => {
    if (profile?.status === 'retired') return;
    const field = `automationProfiles[${index}]`;
    if (!Number.isInteger(profile?.priority)) {
      errors.push(issue(
        'APPLE_AUTOMATION_PRIORITY_REQUIRED',
        filePath,
        `${field}.priority`,
        'active Apple account profiles must declare an explicit priority',
      ));
    }
    if (!Array.isArray(profile?.capabilities) || profile.capabilities.length === 0) {
      errors.push(issue(
        'APPLE_AUTOMATION_CAPABILITIES_REQUIRED',
        filePath,
        `${field}.capabilities`,
        'active Apple account profiles must declare bounded capabilities',
      ));
    }
    if (['rest-api', 'cli'].includes(profile?.method)) {
      if (!hasText(profile?.keyType)) {
        errors.push(issue(
          'APPLE_API_KEY_TYPE_REQUIRED',
          filePath,
          `${field}.keyType`,
          'Apple API/CLI profiles must identify the key type',
        ));
      }
      if (!hasText(profile?.role)) {
        errors.push(issue(
          'APPLE_API_ROLE_REQUIRED',
          filePath,
          `${field}.role`,
          'Apple API/CLI profiles must record the assigned role',
        ));
      }
      if (!hasText(profile?.expectedIdentity?.keyId)) {
        errors.push(issue(
          'APPLE_API_KEY_ID_REQUIRED',
          filePath,
          `${field}.expectedIdentity.keyId`,
          'Apple API/CLI profiles must record the non-secret Key ID',
        ));
      }
      if (
        profile?.keyType === 'app-store-connect-team'
        && !hasText(profile?.expectedIdentity?.issuerId)
        && !hasText(record?.identity?.issuerId)
      ) {
        errors.push(issue(
          'APPLE_API_ISSUER_ID_REQUIRED',
          filePath,
          `${field}.expectedIdentity.issuerId`,
          'App Store Connect team API profiles must record the non-secret Issuer ID',
        ));
      }
    }
    if (profile?.method === 'browser') {
      errors.push(...validateAppleBrowserFallback(profile, field, filePath));
    }
  });
  return errors;
}

export function validateBindingAutomationMetadata(entry, options = {}) {
  const field = options.field || 'automation';
  const filePath = options.filePath || '';
  const errors = [];
  if (entry?.priority !== undefined && (!Number.isInteger(entry.priority) || entry.priority < 1)) {
    errors.push(issue(
      'INVALID_AUTOMATION_PRIORITY',
      filePath,
      `${field}.priority`,
      'automation priority must be a positive integer',
    ));
  }
  errors.push(...validateStringArray(entry?.capabilities, `${field}.capabilities`, filePath));
  errors.push(...validateStringArray(entry?.fallbackFor, `${field}.fallbackFor`, filePath));
  return errors;
}

export function validateAppleDeveloperBinding(binding, account, options = {}) {
  if (binding?.provider !== 'apple' || binding?.status !== 'active') return [];
  const filePath = options.filePath || '';
  const field = options.field || 'serviceBindings';
  const errors = [];
  const automation = Array.isArray(binding.automation) ? binding.automation : [];
  const accountProfilesById = new Map(
    (account?.automationProfiles || []).map((profile) => [profile.profileId, profile]),
  );

  const identifiers = Array.isArray(binding.target?.identifiers)
    ? binding.target.identifiers
    : [];
  const identifiersByKind = new Map(
    identifiers.map((identifier) => [identifier?.kind, identifier]),
  );
  for (const requiredKind of ['team-id', 'bundle-id']) {
    if (!identifiersByKind.has(requiredKind)) {
      errors.push(issue(
        'APPLE_PROJECT_IDENTITY_REQUIRED',
        filePath,
        `${field}.target.identifiers`,
        `active Apple bindings must include ${requiredKind}`,
      ));
    }
  }
  const accountTeamId = account?.identity?.teamId;
  const bindingTeamId = identifiersByKind.get('team-id')?.value;
  if (hasText(accountTeamId) && hasText(bindingTeamId) && accountTeamId !== bindingTeamId) {
    errors.push(issue(
      'APPLE_TEAM_ID_MISMATCH',
      filePath,
      `${field}.target.identifiers`,
      'Apple project Team ID must match the referenced account Team ID',
    ));
  }

  const resolved = automation
    .map((entry, index) => ({
      entry,
      entryField: `${field}.automation[${index}]`,
      profile: accountProfilesById.get(entry?.profileRef),
    }))
    .filter(({ entry, profile }) => (
      profile
      && profile.status !== 'retired'
      && entry?.status !== 'retired'
    ));
  const apiEntries = resolved.filter(({ entry, profile }) => (
    ['rest-api', 'cli'].includes(profile.method)
    && ['configured', 'verified'].includes(profile.status)
    && ['configured', 'verified'].includes(entry.status)
  ));
  if (apiEntries.length === 0) {
    errors.push(issue(
      'APPLE_API_BINDING_REQUIRED',
      filePath,
      `${field}.automation`,
      'active Apple bindings must reference a configured or verified account API/CLI profile',
    ));
  }

  const effectivePriorities = new Map();
  resolved.forEach(({ entry, entryField, profile }) => {
    const priority = entry.priority ?? profile.priority;
    if (!Number.isInteger(priority)) {
      errors.push(issue(
        'APPLE_AUTOMATION_PRIORITY_REQUIRED',
        filePath,
        `${entryField}.priority`,
        `Apple automation profile ${profile.profileId} must have an explicit account or binding priority`,
      ));
      return;
    }
    if (effectivePriorities.has(priority)) {
      errors.push(issue(
        'DUPLICATE_AUTOMATION_PRIORITY',
        filePath,
        `${entryField}.priority`,
        `Apple automation priority ${priority} is shared by ${effectivePriorities.get(priority)} and ${profile.profileId}`,
      ));
      return;
    }
    effectivePriorities.set(priority, profile.profileId);
  });

  const apiPriorities = apiEntries.map(({ entry, profile }) => entry.priority ?? profile.priority);
  resolved
    .filter(({ profile }) => profile.method === 'browser')
    .forEach(({ entry, entryField, profile }) => {
      const browserFallback = {
        fallbackFor: entry.fallbackFor ?? profile.fallbackFor,
      };
      errors.push(...validateAppleBrowserFallback(
        browserFallback,
        entryField,
        filePath,
      ));
      const browserPriority = entry.priority ?? profile.priority;
      if (
        Number.isInteger(browserPriority)
        && apiPriorities.some((priority) => priority >= browserPriority)
      ) {
        errors.push(issue(
          'APPLE_API_MUST_PRECEDE_BROWSER',
          filePath,
          `${entryField}.priority`,
          'Apple API/CLI profile priority must precede browser fallback priority',
        ));
      }
    });

  return errors;
}
