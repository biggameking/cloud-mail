import {
  ACCOUNT_STATUSES,
  AUTOMATION_METHODS,
  AUTOMATION_STATUSES,
} from './developer-services-contracts.mjs';
import {
  validateAppleDeveloperAccount,
  validateAutomationProfileMetadata,
  validateUniqueAutomationPriorities,
} from './developer-services-apple-validation.mjs';
import { validateBrowserAutomationProfile } from './developer-services-bootstrap-validation.mjs';
import { scanForSecretMaterial } from './developer-services-secret-scan.mjs';
import {
  ACCOUNT_REF_PATTERN,
  KNOWN_ASSIGNMENT_ROLES,
  hasText,
  isObject,
  issue,
  requiredText,
  validateEnum,
} from './developer-services-validation-helpers.mjs';

function validateAutomationProfile(profile, field, errors, filePath, accountRef) {
  if (!isObject(profile)) {
    errors.push(issue('error', 'INVALID_AUTOMATION_PROFILE', filePath, field, 'automation profile must be an object'));
    return;
  }
  requiredText(profile, 'profileId', errors, filePath);
  requiredText(profile, 'method', errors, filePath);
  errors.push(...validateAutomationProfileMetadata(profile, { field, filePath, accountRef }));
  if (hasText(profile.method)) validateEnum(profile.method, AUTOMATION_METHODS, `${field}.method`, errors, filePath);
  if (profile.status !== undefined) validateEnum(profile.status, AUTOMATION_STATUSES, `${field}.status`, errors, filePath);
  errors.push(...validateBrowserAutomationProfile(profile, { field, filePath }));
  if (profile.writesRequireExplicitApproval !== true) {
    errors.push(issue(
      'error',
      'WRITE_APPROVAL_REQUIRED',
      filePath,
      `${field}.writesRequireExplicitApproval`,
      'remote writes must prohibit ambient authority and require resolved task authorization',
    ));
  }
}
export function validateDeveloperServiceAccount(record, options = {}) {
  const filePath = options.filePath || '';
  const errors = scanForSecretMaterial(record, { filePath });
  const warnings = [];

  if (!isObject(record)) {
    errors.push(issue('error', 'INVALID_RECORD', filePath, '', 'account record must be a JSON object'));
    return { valid: false, errors, warnings };
  }
  if (record.schemaVersion !== 1) {
    errors.push(issue('error', 'SCHEMA_VERSION', filePath, 'schemaVersion', 'schemaVersion must be 1'));
  }
  if (record.recordType !== 'developer-service-account') {
    errors.push(issue(
      'error',
      'RECORD_TYPE',
      filePath,
      'recordType',
      'recordType must be developer-service-account',
    ));
  }
  const accountRef = requiredText(record, 'accountRef', errors, filePath);
  const provider = requiredText(record, 'provider', errors, filePath);
  requiredText(record, 'displayName', errors, filePath);
  requiredText(record, 'owner', errors, filePath);
  if (accountRef && !ACCOUNT_REF_PATTERN.test(accountRef)) {
    errors.push(issue('error', 'ACCOUNT_REF_FORMAT', filePath, 'accountRef', 'accountRef must use provider:stable-alias'));
  }
  if (accountRef && provider && accountRef.split(':')[0] !== provider) {
    errors.push(issue('error', 'ACCOUNT_PROVIDER_MISMATCH', filePath, 'provider', 'provider must match accountRef prefix'));
  }
  validateEnum(record.status, ACCOUNT_STATUSES, 'status', errors, filePath);
  if (!isObject(record.identity)) {
    errors.push(issue('error', 'IDENTITY_REQUIRED', filePath, 'identity', 'identity must be an object'));
  } else if (record.status === 'active' && Object.values(record.identity).every((value) => !hasText(value))) {
    warnings.push(issue(
      'warning',
      'IDENTITY_UNVERIFIED',
      filePath,
      'identity',
      'active account should record at least one non-secret provider identity or landmark',
    ));
  }
  if (record.commitIdentity !== undefined) {
    if (!isObject(record.commitIdentity)) {
      errors.push(issue(
        'error',
        'COMMIT_IDENTITY_INVALID',
        filePath,
        'commitIdentity',
        'commitIdentity must be an object with non-empty name and email fields',
      ));
    } else {
      requiredText(record.commitIdentity, 'name', errors, filePath);
      requiredText(record.commitIdentity, 'email', errors, filePath);
    }
  }
  if (record.login !== undefined) {
    if (!isObject(record.login)) {
      errors.push(issue(
        'error',
        'LOGIN_IDENTITY_INVALID',
        filePath,
        'login',
        'login must contain only non-secret email, username, label, profileRef, sessionRef, and notes fields',
      ));
    } else {
      const allowedLoginFields = new Set(['email', 'username', 'label', 'profileRef', 'sessionRef', 'notes']);
      for (const field of Object.keys(record.login)) {
        if (!allowedLoginFields.has(field)) {
          errors.push(issue(
            'error',
            'LOGIN_IDENTITY_FIELD_UNKNOWN',
            filePath,
            `login.${field}`,
            'login contains an unsupported field; keep only non-secret identity/profile references',
          ));
        }
      }
      for (const field of ['email', 'username', 'label', 'profileRef', 'sessionRef', 'notes']) {
        if (record.login[field] !== undefined && !hasText(record.login[field])) {
          errors.push(issue(
            'error',
            'LOGIN_IDENTITY_FIELD_INVALID',
            filePath,
            `login.${field}`,
            `${field} must be a non-empty one-line non-secret value`,
          ));
        }
      }
      if (record.login.email && /[\r\n\s]/.test(record.login.email)) {
        errors.push(issue('error', 'LOGIN_EMAIL_INVALID', filePath, 'login.email', 'login.email must be a one-line address'));
      }
    }
  }
  if (record.assignment !== undefined) {
    if (!isObject(record.assignment)) {
      errors.push(issue(
        'error',
        'ASSIGNMENT_INVALID',
        filePath,
        'assignment',
        'assignment must be an object with role, defaultForProvider, and requiresExplicitUserDesignation',
      ));
    } else {
      if (!hasText(record.assignment.role)) {
        errors.push(issue(
          'error',
          'REQUIRED_TEXT',
          filePath,
          'assignment.role',
          'assignment.role must be a non-empty string',
        ));
      } else if (!KNOWN_ASSIGNMENT_ROLES.has(record.assignment.role.trim())) {
        warnings.push(issue(
          'warning',
          'ASSIGNMENT_ROLE_UNKNOWN',
          filePath,
          'assignment.role',
          `assignment.role '${record.assignment.role.trim()}' is not a documented role (${[...KNOWN_ASSIGNMENT_ROLES].join(', ')}); keep it stable because publication gates match exact role strings`,
        ));
      }
      for (const flag of ['defaultForProvider', 'requiresExplicitUserDesignation']) {
        if (record.assignment[flag] !== undefined && typeof record.assignment[flag] !== 'boolean') {
          errors.push(issue(
            'error',
            'ASSIGNMENT_FIELD_INVALID',
            filePath,
            `assignment.${flag}`,
            `assignment.${flag} must be a boolean`,
          ));
        }
      }
    }
  }

  const profiles = Array.isArray(record.automationProfiles) ? record.automationProfiles : [];
  if (!Array.isArray(record.automationProfiles)) {
    errors.push(issue('error', 'AUTOMATION_PROFILES_REQUIRED', filePath, 'automationProfiles', 'automationProfiles must be an array'));
  }
  const profileIds = new Set();
  profiles.forEach((profile, index) => {
    const field = `automationProfiles[${index}]`;
    validateAutomationProfile(profile, field, errors, filePath, accountRef);
    if (!hasText(profile?.profileId)) return;
    if (profileIds.has(profile.profileId)) {
      errors.push(issue('error', 'DUPLICATE_AUTOMATION_PROFILE', filePath, `${field}.profileId`, 'profileId must be unique'));
    }
    profileIds.add(profile.profileId);
    if (accountRef && !profile.profileId.startsWith(`${accountRef}:`)) {
      warnings.push(issue(
        'warning',
        'AUTOMATION_PROFILE_NAMESPACE',
        filePath,
        `${field}.profileId`,
        `profileId should start with ${accountRef}:`,
      ));
    }
  });
  errors.push(...validateUniqueAutomationPriorities(profiles, { filePath }));
  errors.push(...validateAppleDeveloperAccount(record, { filePath }));

  return { valid: errors.length === 0, errors, warnings };
}
