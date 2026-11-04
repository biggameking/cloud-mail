import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile } from './safe-files.mjs';
import { pathExists } from './fs-actions.mjs';
import { buildRoutingCard } from './routing-card-core.mjs';

const ROUTING_START = '<!-- DEVRULES:ROUTING-START -->';
const ROUTING_END = '<!-- DEVRULES:ROUTING-END -->';

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function upsertRoutingBlock(content, card) {
  const start = content.indexOf(ROUTING_START);
  const end = content.indexOf(ROUTING_END);
  if (start !== -1 && end !== -1 && end > start) {
    const after = end + ROUTING_END.length;
    return `${content.slice(0, start).trimEnd()}\n\n${card}\n${content.slice(after).replace(/^\s*\n/, '')}`.trimEnd() + '\n';
  }
  return `${content.trimEnd()}\n\n${card}\n`;
}

export function inspectCursorRule(content, expectedContent = null) {
  const startCount = content.split(ROUTING_START).length - 1;
  const endCount = content.split(ROUTING_END).length - 1;
  const alwaysApply = /^---\s*[\s\S]*?^alwaysApply:\s*true\s*$[\s\S]*?^---\s*$/m.test(content);
  return {
    alwaysApply,
    startCount,
    endCount,
    valid: alwaysApply && startCount === 1 && endCount === 1,
    current: expectedContent === null ? null : content === expectedContent,
  };
}

export async function renderCursorRoutingCard(repoPath) {
  const repo = path.resolve(repoPath);
  const instanceRoot = path.join(repo, 'devrules');
  const rulesRoot = (await pathExists(path.join(instanceRoot, 'always-readme.md')))
    ? instanceRoot
    : repo;
  const hooksPath = path.join(rulesRoot, 'hooks', 'hooks.json');
  const routingRootPath = path.join(rulesRoot, 'routing', 'root.json');
  const localHooksPath = path.join(path.dirname(hooksPath), 'hooks.local.json');
  const mdcPath = path.join(repo, '.cursor', 'rules', 'devrules.mdc');
  const hasHooks = await pathExists(hooksPath);
  const hasRoutingRoot = await pathExists(routingRootPath);

  if (!hasHooks && !hasRoutingRoot) {
    return { repo, mdcPath, status: 'skip', reason: 'no routing catalog or hooks.json' };
  }
  if (!(await pathExists(mdcPath))) return { repo, mdcPath, status: 'skip', reason: 'no .cursor/rules/devrules.mdc entry file' };
  const registry = hasHooks ? await readJson(hooksPath) : null;
  const routingRoot = hasRoutingRoot ? await readJson(routingRootPath) : null;
  if (hasRoutingRoot && !Array.isArray(routingRoot?.domains)) {
    return { repo, mdcPath, status: 'skip', reason: 'invalid routing catalog' };
  }
  if (!hasRoutingRoot && !Array.isArray(registry?.hooks)) {
    return { repo, mdcPath, status: 'skip', reason: 'invalid hooks.json' };
  }
  const localRegistry = await readJson(localHooksPath);
  const current = await fs.readFile(mdcPath, 'utf8');
  const card = buildRoutingCard({
    routingRoot,
    sharedRegistry: registry,
    localRegistry,
    prefix: rulesRoot === repo ? '' : 'devrules',
    leafCards: await pathExists(path.join(rulesRoot, 'routing', 'cards')),
    includeMemoryGate: true,
  });
  const next = upsertRoutingBlock(current, card);
  return { repo, mdcPath, status: next === current ? 'unchanged' : 'would-update', current, next, card };
}

export async function refreshCursorRoutingCard(repoPath, apply) {
  const rendered = await renderCursorRoutingCard(repoPath);
  if (rendered.status !== 'would-update' || !apply) return rendered;
  await atomicWriteFile(rendered.mdcPath, rendered.next);
  return { ...rendered, status: 'updated' };
}
