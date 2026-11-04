import { projectActiveDeviceId } from '../../hooks/project-portfolio-core.mjs';
import {
  assertCandidatePortfolio,
  isApply,
  isoNow,
  mutate,
  oneLine,
  optionalLine,
  projectServiceAccountViews,
  readPortfolio,
  resolveDevice,
  resolveProject,
  writeRecord,
} from './project-portfolio-command-support.mjs';
import {
  normalizeProjectServiceAccount,
  serviceAccountKey,
} from '../../hooks/project-service-account.mjs';
import { auditProjectServiceUsage } from './project-service-usage.mjs';

function optionList(value) {
  return [...new Set(String(value || '').split(',').map((item) => item.trim()).filter(Boolean))];
}

async function setProjectServiceAccount(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const project = resolveProject(portfolio, oneLine(options.project, '--project'));
    const device = resolveDevice(portfolio, options.device || projectActiveDeviceId(project.project));
    const provider = oneLine(options.provider, '--provider').toLocaleLowerCase('en-US');
    const accountRef = oneLine(options['account-ref'], '--account-ref');
    const loginIdentity = {
      email: optionalLine(options['login-email']),
      username: optionalLine(options['login-username']),
      label: optionalLine(options['login-label']),
    };
    if (!Object.values(loginIdentity).some(Boolean)) {
      throw new Error('one of --login-email, --login-username, or --login-label is required');
    }
    const browserOptions = {
      lane: optionalLine(options['browser-lane']),
      profileRef: optionalLine(options['browser-profile-ref']),
      sessionRef: optionalLine(options['browser-session-ref']),
    };
    const browser = Object.values(browserOptions).some(Boolean) ? browserOptions : undefined;
    if (browser && !browser.lane) throw new Error('--browser-lane is required when browser references are supplied');
    const status = optionalLine(options.status) || 'recorded';
    const account = normalizeProjectServiceAccount({
      provider,
      accountRef,
      deviceId: device.recordId,
      loginIdentity,
      browser,
      status,
      source: optionalLine(options.source) || 'manual',
      evidence: optionList(options.evidence),
      lastVerifiedAt: status === 'verified' ? (optionalLine(options['last-verified-at']) || observedAt) : optionalLine(options['last-verified-at']),
    });
    const serviceAccounts = (project.project.serviceAccounts || [])
      .filter((entry) => serviceAccountKey(entry) !== serviceAccountKey(account));
    serviceAccounts.push(account);
    const next = {
      ...project,
      updatedAt: observedAt,
      project: { ...project.project, serviceAccounts },
    };
    assertCandidatePortfolio(portfolio, { projects: [next] });
    await writeRecord(root, 'projects', next, isApply(options), actions);
    return {
      command: 'service-account-set',
      status: isApply(options) ? 'applied' : 'dry-run',
      project: next.project,
      serviceAccount: account,
    };
  });
}

async function removeProjectServiceAccount(root, options) {
  const observedAt = isoNow(options);
  return mutate(root, isApply(options), async (portfolio, actions) => {
    const project = resolveProject(portfolio, oneLine(options.project, '--project'));
    const device = resolveDevice(portfolio, options.device || projectActiveDeviceId(project.project));
    const provider = oneLine(options.provider, '--provider').toLocaleLowerCase('en-US');
    const key = serviceAccountKey({ provider, deviceId: device.recordId });
    const serviceAccounts = (project.project.serviceAccounts || []).filter((entry) => serviceAccountKey(entry) !== key);
    if (serviceAccounts.length === (project.project.serviceAccounts || []).length) {
      throw new Error(`service account mapping is not registered: ${provider} on ${device.recordId}`);
    }
    const next = { ...project, updatedAt: observedAt, project: { ...project.project, serviceAccounts } };
    assertCandidatePortfolio(portfolio, { projects: [next] });
    await writeRecord(root, 'projects', next, isApply(options), actions);
    return { command: 'service-account-remove', status: isApply(options) ? 'applied' : 'dry-run', project: next.project };
  });
}

function listProjectServiceAccounts(root, options) {
  const portfolio = readPortfolio(root);
  const project = options.project ? resolveProject(portfolio, oneLine(options.project, '--project')) : null;
  const device = options.device ? resolveDevice(portfolio, oneLine(options.device, '--device')) : null;
  const serviceAccounts = projectServiceAccountViews(portfolio, {
    project: project?.recordId,
    provider: options.provider ? oneLine(options.provider, '--provider').toLocaleLowerCase('en-US') : '',
    device: device?.recordId || '',
  });
  return {
    schemaVersion: 1,
    command: 'service-account-list',
    status: 'pass',
    count: serviceAccounts.length,
    serviceAccounts,
  };
}

async function auditProjectServices(root, options) {
  const portfolio = readPortfolio(root);
  const project = options.project ? resolveProject(portfolio, oneLine(options.project, '--project')) : null;
  const device = options.device ? resolveDevice(portfolio, oneLine(options.device, '--device')) : null;
  const audit = await auditProjectServiceUsage(portfolio, {
    projectId: project?.recordId || '',
    deviceId: device?.recordId || '',
  });
  return {
    ...audit,
    command: 'service-audit',
    status: options.strict === true && audit.status === 'needs-review' ? 'fail' : audit.status,
  };
}

export { setProjectServiceAccount, removeProjectServiceAccount, listProjectServiceAccounts, auditProjectServices };
