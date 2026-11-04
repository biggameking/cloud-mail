import {
  BINDING_ROLES,
  BINDING_STATUSES,
  DATA_AUTHORITY_MODES,
  DATA_RELATIONSHIPS,
  ENVIRONMENT_CLASSIFICATIONS,
  SELECTION_MODES,
} from './developer-services-contracts.mjs';
import {
  validateAppleDeveloperBinding,
  validateBindingAutomationMetadata,
} from './developer-services-apple-validation.mjs';
import {
  validateDeveloperServiceIdentifier,
  validateDeveloperServicesBootstrap,
} from './developer-services-bootstrap-validation.mjs';
import { validateDeveloperServiceAccount } from './developer-services-account-validation.mjs';
import { scanForSecretMaterial } from './developer-services-secret-scan.mjs';
import {
  ACCOUNT_REF_PATTERN,
  RECORD_ID_PATTERN,
  hasText,
  isObject,
  issue,
  requiredText,
  validateEnum,
} from './developer-services-validation-helpers.mjs';

export * from './developer-services-contracts.mjs';
export { scanForSecretMaterial } from './developer-services-secret-scan.mjs';
export { validateDeveloperServiceAccount } from './developer-services-account-validation.mjs';

function targetFingerprint(binding) {
  const identities = Array.isArray(binding?.target?.identifiers) ? binding.target.identifiers : [];
  const normalized = identities
    .map((identifier) => `${identifier?.kind || ''}=${identifier?.value || `@${identifier?.sourceRef || ''}`}`)
    .sort()
    .join('|');
  return [binding?.provider, binding?.accountRef, binding?.environment, binding?.target?.kind, normalized].join('::');
}

function selectorFingerprint(selection) {
  const selector = selection?.selector || {};
  return `${selector.type || ''}:${selector.name || ''}:${selector.value || ''}`;
}

function validateBinding(binding, index, account, errors, warnings, filePath) {
  const field = `serviceBindings[${index}]`;
  if (!isObject(binding)) {
    errors.push(issue('error', 'INVALID_BINDING', filePath, field, 'service binding must be an object'));
    return;
  }
  const bindingId = requiredText(binding, 'bindingId', errors, filePath);
  const provider = requiredText(binding, 'provider', errors, filePath);
  const accountRef = requiredText(binding, 'accountRef', errors, filePath);
  requiredText(binding, 'environment', errors, filePath);
  validateEnum(binding.role, BINDING_ROLES, `${field}.role`, errors, filePath);
  validateEnum(binding.status, BINDING_STATUSES, `${field}.status`, errors, filePath);
  if (bindingId && !RECORD_ID_PATTERN.test(bindingId)) {
    errors.push(issue('error', 'BINDING_ID_FORMAT', filePath, `${field}.bindingId`, 'bindingId must be a stable lowercase identifier'));
  }
  if (accountRef && !ACCOUNT_REF_PATTERN.test(accountRef)) {
    errors.push(issue('error', 'ACCOUNT_REF_FORMAT', filePath, `${field}.accountRef`, 'accountRef must use provider:stable-alias'));
  }
  if (account && provider && account.provider !== provider) {
    errors.push(issue('error', 'ACCOUNT_PROVIDER_MISMATCH', filePath, `${field}.provider`, 'binding provider does not match account record'));
  }

  if (!isObject(binding.target)) {
    errors.push(issue('error', 'TARGET_REQUIRED', filePath, `${field}.target`, 'target must be an object'));
  } else {
    requiredText(binding.target, 'kind', errors, filePath);
    const identifiers = Array.isArray(binding.target.identifiers) ? binding.target.identifiers : [];
    if (binding.status === 'active' && identifiers.length === 0) {
      errors.push(issue('error', 'TARGET_IDENTITY_REQUIRED', filePath, `${field}.target.identifiers`, 'active binding needs target identity evidence'));
    }
    identifiers.forEach((identifier, identifierIndex) => {
      errors.push(...validateDeveloperServiceIdentifier(identifier, {
        field: `${field}.target.identifiers[${identifierIndex}]`,
        filePath,
      }));
    });
  }

  if (binding.selection !== undefined) {
    if (!isObject(binding.selection)) {
      errors.push(issue('error', 'INVALID_SELECTION', filePath, `${field}.selection`, 'selection must be an object'));
    } else {
      requiredText(binding.selection, 'group', errors, filePath);
      requiredText(binding.selection, 'mode', errors, filePath);
      if (hasText(binding.selection.mode)) {
        validateEnum(binding.selection.mode, SELECTION_MODES, `${field}.selection.mode`, errors, filePath);
      }
      if (!isObject(binding.selection.selector)) {
        errors.push(issue('error', 'SELECTOR_REQUIRED', filePath, `${field}.selection.selector`, 'selector must be an object'));
      } else {
        requiredText(binding.selection.selector, 'type', errors, filePath);
        requiredText(binding.selection.selector, 'name', errors, filePath);
        requiredText(binding.selection.selector, 'value', errors, filePath);
      }
      validateEnum(
        binding.selection.dataRelationship,
        DATA_RELATIONSHIPS,
        `${field}.selection.dataRelationship`,
        errors,
        filePath,
      );
      if (binding.selection.dataRelationship === 'unknown') {
        warnings.push(issue(
          'warning',
          'DATA_RELATIONSHIP_UNKNOWN',
          filePath,
          `${field}.selection.dataRelationship`,
          'document whether selectable backends are independent, mirrored, migrating, or shared before switching',
        ));
      }
      if (!hasText(binding.selection.switchProcedure)) {
        warnings.push(issue(
          'warning',
          'SWITCH_PROCEDURE_MISSING',
          filePath,
          `${field}.selection.switchProcedure`,
          'selectable binding should document the switch procedure',
        ));
      }
    }
  }

  if (!isObject(binding.dataAuthority)) {
    errors.push(issue('error', 'DATA_AUTHORITY_REQUIRED', filePath, `${field}.dataAuthority`, 'dataAuthority must be an object'));
  } else {
    validateEnum(binding.dataAuthority.mode, DATA_AUTHORITY_MODES, `${field}.dataAuthority.mode`, errors, filePath);
  }

  const environmentContract = Array.isArray(binding.environmentContract) ? binding.environmentContract : [];
  if (!Array.isArray(binding.environmentContract)) {
    errors.push(issue('error', 'ENVIRONMENT_CONTRACT_REQUIRED', filePath, `${field}.environmentContract`, 'environmentContract must be an array'));
  }
  const environmentNames = new Set();
  environmentContract.forEach((entry, entryIndex) => {
    const entryField = `${field}.environmentContract[${entryIndex}]`;
    if (!isObject(entry)) {
      errors.push(issue('error', 'INVALID_ENVIRONMENT_ENTRY', filePath, entryField, 'environment entry must be an object'));
      return;
    }
    const name = requiredText(entry, 'name', errors, filePath);
    validateEnum(entry.classification, ENVIRONMENT_CLASSIFICATIONS, `${entryField}.classification`, errors, filePath);
    requiredText(entry, 'sourceRef', errors, filePath);
    if (name && environmentNames.has(name)) {
      errors.push(issue('error', 'DUPLICATE_ENVIRONMENT_NAME', filePath, `${entryField}.name`, 'environment variable name must be unique within a binding'));
    }
    environmentNames.add(name);
  });

  const accountProfiles = new Set((account?.automationProfiles || []).map((profile) => profile.profileId));
  const automation = Array.isArray(binding.automation) ? binding.automation : [];
  if (!Array.isArray(binding.automation)) {
    errors.push(issue('error', 'BINDING_AUTOMATION_REQUIRED', filePath, `${field}.automation`, 'automation must be an array'));
  }
  automation.forEach((entry, entryIndex) => {
    const entryField = `${field}.automation[${entryIndex}]`;
    if (!isObject(entry)) {
      errors.push(issue('error', 'INVALID_BINDING_AUTOMATION', filePath, entryField, 'automation entry must be an object'));
      return;
    }
    const profileRef = requiredText(entry, 'profileRef', errors, filePath);
    errors.push(...validateBindingAutomationMetadata(entry, { field: entryField, filePath }));
    if (profileRef && !accountProfiles.has(profileRef)) {
      const target = binding.status === 'active' && entry.status !== 'planned' ? errors : warnings;
      target.push(issue(
        target === errors ? 'error' : 'warning',
        'AUTOMATION_PROFILE_UNRESOLVED',
        filePath,
        `${entryField}.profileRef`,
        `automation profile ${profileRef} is not declared by ${accountRef}`,
      ));
    }
  });
  errors.push(...validateAppleDeveloperBinding(binding, account, { filePath, field }));
}

export function validateDeveloperServicesProject(record, options = {}) {
  const filePath = options.filePath || '';
  const accountsByRef = options.accountsByRef || new Map();
  const errors = scanForSecretMaterial(record, { filePath });
  const warnings = [];

  if (!isObject(record)) {
    errors.push(issue('error', 'INVALID_RECORD', filePath, '', 'project inventory must be a JSON object'));
    return { valid: false, errors, warnings };
  }
  if (record.schemaVersion !== 1) {
    errors.push(issue('error', 'SCHEMA_VERSION', filePath, 'schemaVersion', 'schemaVersion must be 1'));
  }
  if (record.recordType !== 'developer-services-project') {
    errors.push(issue(
      'error',
      'RECORD_TYPE',
      filePath,
      'recordType',
      'recordType must be developer-services-project',
    ));
  }
  if (!isObject(record.project)) {
    errors.push(issue('error', 'PROJECT_REQUIRED', filePath, 'project', 'project must be an object'));
  } else {
    const projectId = requiredText(record.project, 'id', errors, filePath);
    requiredText(record.project, 'repository', errors, filePath);
    if (projectId && !RECORD_ID_PATTERN.test(projectId)) {
      errors.push(issue('error', 'PROJECT_ID_FORMAT', filePath, 'project.id', 'project.id must be a stable lowercase identifier'));
    }
  }

  const bindings = Array.isArray(record.serviceBindings) ? record.serviceBindings : [];
  if (!Array.isArray(record.serviceBindings)) {
    errors.push(issue('error', 'SERVICE_BINDINGS_REQUIRED', filePath, 'serviceBindings', 'serviceBindings must be an array'));
  }
  const bootstrapValidation = validateDeveloperServicesBootstrap(record, bindings, { filePath });
  errors.push(...bootstrapValidation.errors);
  warnings.push(...bootstrapValidation.warnings);
  const bindingIds = new Set();
  const fingerprints = new Map();
  const accountRefs = new Set();
  bindings.forEach((binding, index) => {
    const account = accountsByRef.get(binding?.accountRef);
    validateBinding(binding, index, account, errors, warnings, filePath);
    if (hasText(binding?.bindingId)) {
      if (bindingIds.has(binding.bindingId)) {
        errors.push(issue('error', 'DUPLICATE_BINDING_ID', filePath, `serviceBindings[${index}].bindingId`, 'bindingId must be unique'));
      }
      bindingIds.add(binding.bindingId);
    }
    if (hasText(binding?.accountRef)) {
      accountRefs.add(binding.accountRef);
      if (!account) {
        const target = binding.status === 'active' ? errors : warnings;
        target.push(issue(
          target === errors ? 'error' : 'warning',
          'ACCOUNT_REF_UNRESOLVED',
          filePath,
          `serviceBindings[${index}].accountRef`,
          `account record ${binding.accountRef} was not found`,
        ));
      }
    }
    const fingerprint = targetFingerprint(binding);
    if (fingerprints.has(fingerprint)) {
      errors.push(issue(
        'error',
        'DUPLICATE_BINDING_TARGET',
        filePath,
        `serviceBindings[${index}]`,
        `binding duplicates target declared by ${fingerprints.get(fingerprint)}`,
      ));
    } else {
      fingerprints.set(fingerprint, binding?.bindingId || `index-${index}`);
    }
  });

  const sameProviderEnvironment = new Map();
  for (const binding of bindings.filter((item) => item?.status !== 'retired')) {
    const key = `${binding?.provider || ''}:${binding?.environment || ''}`;
    if (!sameProviderEnvironment.has(key)) sameProviderEnvironment.set(key, []);
    sameProviderEnvironment.get(key).push(binding);
  }
  for (const group of sameProviderEnvironment.values()) {
    if (group.length < 2) continue;
    const withoutSelection = group.filter((binding) => !hasText(binding?.selection?.group));
    if (withoutSelection.length > 0) {
      warnings.push(issue(
        'warning',
        'MULTIPLE_BINDINGS_WITHOUT_SELECTION',
        filePath,
        'serviceBindings',
        `multiple ${group[0]?.provider} bindings share environment ${group[0]?.environment}; declare selection.group when they are intentional alternatives`,
      ));
    }
  }

  const selectionGroups = new Map();
  for (const binding of bindings.filter((item) => hasText(item?.selection?.group) && item?.status !== 'retired')) {
    const group = binding.selection.group;
    if (!selectionGroups.has(group)) selectionGroups.set(group, []);
    selectionGroups.get(group).push(binding);
  }
  for (const [groupName, group] of selectionGroups) {
    if (group.length < 2) {
      warnings.push(issue(
        'warning',
        'SELECTION_GROUP_SINGLETON',
        filePath,
        'serviceBindings',
        `selection group ${groupName} has only one active binding`,
      ));
    }
    const selectors = new Set();
    let defaults = 0;
    for (const binding of group) {
      const selector = selectorFingerprint(binding.selection);
      if (selectors.has(selector)) {
        errors.push(issue(
          'error',
          'DUPLICATE_SELECTION_SELECTOR',
          filePath,
          'serviceBindings',
          `selection group ${groupName} repeats selector ${selector}`,
        ));
      }
      selectors.add(selector);
      if (binding.selection.default === true) defaults += 1;
    }
    if (defaults > 1) {
      errors.push(issue(
        'error',
        'MULTIPLE_SELECTION_DEFAULTS',
        filePath,
        'serviceBindings',
        `selection group ${groupName} has more than one default binding`,
      ));
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      bindings: bindings.length,
      accounts: accountRefs.size,
      selectionGroups: selectionGroups.size,
    },
  };
}

export function validateCrossProjectResources(projects, options = {}) {
  const errors = [];
  const warnings = [];
  const resources = new Map();
  for (const project of projects) {
    for (const binding of project.record?.serviceBindings || []) {
      for (const resource of binding.resources || []) {
        if (!hasText(resource?.resourceRef)) continue;
        const identity = [
          binding.provider,
          binding.accountRef,
          resource.type,
          resource.id || `@${resource.idSourceRef || ''}`,
        ].join('::');
        const prior = resources.get(resource.resourceRef);
        if (prior && prior.identity !== identity) {
          errors.push(issue(
            'error',
            'RESOURCE_REF_CONFLICT',
            project.filePath,
            'serviceBindings.resources',
            `resourceRef ${resource.resourceRef} identifies different resources in ${prior.projectId} and ${project.record?.project?.id}`,
          ));
        } else if (!prior) {
          resources.set(resource.resourceRef, {
            identity,
            projectId: project.record?.project?.id || '',
          });
        }
      }
    }
  }
  return { valid: errors.length === 0, errors, warnings };
}
