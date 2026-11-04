import fs from 'node:fs/promises';
import path from 'node:path';

import { compileModuleCatalog } from './modules/catalog.mjs';
import { buildHostProjection } from './modules/projection.mjs';

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

function hostForSurface(surface) {
  return surface === 'claude' ? 'claude-code' : surface;
}

function assetName(target) {
  return target.replace(/\.(?:mjs|js|ts)$/, '');
}

async function projectedAssets(templateRoot, surface) {
  const catalog = await compileModuleCatalog(templateRoot);
  const plan = buildHostProjection(catalog, {
    host: hostForSurface(surface),
    channel: 'global-hooks',
  });
  if (plan.status !== 'pass') {
    throw new Error(`Global routing module projection for ${surface} is unavailable: ${plan.issues.join('; ') || plan.status}`);
  }
  return plan.files;
}

export async function auditGlobalRoutingRuntimeAssets(templateRoot, home, surface) {
  const checks = [];
  for (const asset of await projectedAssets(templateRoot, surface)) {
    const installedPath = path.join(home, 'hooks', ...asset.target.split('/'));
    const installed = await readText(installedPath);
    checks.push({
      name: `${surface}-${assetName(asset.target)}-asset`,
      ok: Boolean(asset.content) && installed === asset.content,
      detail: installedPath,
    });
  }
  return checks;
}

export async function planGlobalRoutingRuntimeAssets(templateRoot, home, actions, surface) {
  if (!surface) throw new Error('Global routing module projection requires an explicit surface');
  for (const asset of await projectedAssets(templateRoot, surface)) {
    const installedPath = path.join(home, 'hooks', ...asset.target.split('/'));
    const next = asset.content;
    if (!next) throw new Error(`Routing runtime module asset is empty: ${asset.source}`);
    const current = await readText(installedPath);
    if (current !== next) {
      actions.push({
        kind: current ? 'update' : 'create',
        path: installedPath,
        content: next,
      });
    }
  }
}
