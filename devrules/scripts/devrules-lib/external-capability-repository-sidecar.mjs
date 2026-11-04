import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseRepositorySource, repositoryIntakeDigest } from './external-capability-repository-intake.mjs';
import { loadExternalSidecarCatalog, loadExternalSidecarDeviceOverlay } from './external-capability-sidecar-contract.mjs';
import { runExternalSidecarCli } from './external-capability-sidecar-command.mjs';

async function catalogAt(repo) {
  const file = path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json');
  try { await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  return loadExternalSidecarCatalog(file);
}

// Source provenance is durable before sidecar registration. A failed second step is
// visible and retryable; it never manufactures an install/adoption/health receipt.
export async function registerReviewedRepositorySidecar(intake, options, { apply = false } = {}) {
  if (!intake.record || intake.record.disposition !== 'candidate') {
    return { ...intake, sidecar: { status: 'research-record-only', applied: false } };
  }
  let catalog;
  try { catalog = await catalogAt(options.repo); }
  catch (error) { return { ...intake, status: 'blocked', registrationComplete: false,
    sidecar: { status: 'registration-blocked', applied: false, error: error.message } }; }
  if (!catalog) return { ...intake, registrationComplete: false, sidecar: { status: 'pending-sidecar-owner', applied: false } };
  const record = intake.record;
  const review = record.reviews.at(-1);
  const args = ['plan', '--repo', options.repo,
    '--id', `repository-${repositoryIntakeDigest(record.sourceId).slice(7)}`,
    '--display-name', record.sourceId.slice(7),
    '--source', `git:${record.repository}.git#${review.commit}`,
    '--distribution', record.distribution, '--preserve-existing', '--json',
    ...review.capabilities.flatMap((card) => ['--capability', card.capability]),
    ...(options.dataRoot ? ['--data-root', options.dataRoot] : []),
    ...(options.deviceId ? ['--device-id', options.deviceId] : []),
    ...(apply ? ['--apply'] : [])];
  let diagnostic = '';
  const result = await runExternalSidecarCli(args, { stderr: (text) => { diagnostic += text; } });
  if (result.exitCode !== 0) return { ...intake, status: 'blocked', registrationComplete: false,
    sidecar: { status: 'registration-blocked', applied: false, error: diagnostic.trim() } };
  const intent = result.result.record;
  const registrationIssues = [];
  if (intent.distribution.mode !== record.distribution) registrationIssues.push('distribution-review-required');
  if (intent.source.ref !== review.commit) registrationIssues.push('revision-review-required');
  if (intent.state === 'disabled') registrationIssues.push('retained-exclusion');
  if (review.capabilities.some((card) => !intent.capabilities.includes(card.capability))) registrationIssues.push('capability-review-required');
  return { ...intake, registrationComplete: registrationIssues.length === 0
      && (result.result.status === 'unchanged' || (apply && result.result.status === 'applied')),
    registrationIssues, sidecar: result.result };
}

export async function repositorySidecarExclusions(repo, { dataRoot = '', deviceId = 'current-device' } = {}) {
  const catalog = await catalogAt(repo);
  if (!catalog) return [];
  if (!/^[a-z0-9][a-z0-9._:-]{0,119}$/.test(deviceId)) throw new Error('invalid device identity');
  const root = path.resolve(dataRoot || process.env.DEVRULES_DATA_ROOT || path.join(os.homedir(), '.devrules', 'state'));
  const overlay = await loadExternalSidecarDeviceOverlay(
    path.join(root, 'external-capability-sidecars', `${deviceId}.json`), catalog,
    { allowMissing: true, allowCatalogRefresh: true },
  );
  if (overlay && overlay.deviceId !== deviceId) throw new Error('device overlay identity mismatch');
  return [...catalog.sidecars, ...(overlay?.deviceLocalSidecars ?? [])].filter((record) => record.state === 'disabled' && record.source.type === 'git')
    .map((record) => parseRepositorySource(record.source.canonical.replace(/^git:/, '').split('#')[0]).sourceId);
}
