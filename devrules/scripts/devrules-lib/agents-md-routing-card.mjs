import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile } from './safe-files.mjs';
import { pathExists } from './fs-actions.mjs';
import { buildRoutingCard } from './routing-card-core.mjs';

const ROUTING_START = '<!-- DEVRULES:ROUTING-START -->';
const ROUTING_END = '<!-- DEVRULES:ROUTING-END -->';
const ENTRY_START = '<!-- DEVRULES:ENTRY-START -->';
const ENTRY_END = '<!-- DEVRULES:ENTRY-END -->';

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function upsertRoutingInEntryBlock(content, card) {
  const entryStart = content.indexOf(ENTRY_START);
  const entryEnd = content.indexOf(ENTRY_END);
  if (entryStart === -1 || entryEnd === -1 || entryEnd <= entryStart) {
    return content;
  }
  const blockBody = content.slice(entryStart + ENTRY_START.length, entryEnd);
  const routingStart = blockBody.indexOf(ROUTING_START);
  const routingEnd = blockBody.indexOf(ROUTING_END);
  let newBody;
  if (routingStart !== -1 && routingEnd !== -1 && routingEnd > routingStart) {
    const after = routingEnd + ROUTING_END.length;
    newBody = `${blockBody.slice(0, routingStart).trimEnd()}\n\n${card}\n${blockBody.slice(after).replace(/^\s*\n/, '')}`.trimEnd() + '\n';
  } else {
    newBody = `${blockBody.trimEnd()}\n\n${card}\n`;
  }
  return `${content.slice(0, entryStart)}${ENTRY_START}${newBody}${ENTRY_END}${content.slice(entryEnd + ENTRY_END.length)}`;
}

export async function renderAgentsMdRoutingCard(repoPath) {
  const repo = path.resolve(repoPath);
  const instanceRoot = path.join(repo, 'devrules');
  const rulesRoot = (await pathExists(path.join(instanceRoot, 'always-readme.md')))
    ? instanceRoot
    : repo;
  const hooksPath = path.join(rulesRoot, 'hooks', 'hooks.json');
  const routingRootPath = path.join(rulesRoot, 'routing', 'root.json');
  const localHooksPath = path.join(path.dirname(hooksPath), 'hooks.local.json');
  const agentsMdPath = path.join(repo, 'AGENTS.md');
  const hasHooks = await pathExists(hooksPath);
  const hasRoutingRoot = await pathExists(routingRootPath);

  if (!hasHooks && !hasRoutingRoot) {
    return { repo, agentsMdPath, status: 'skip', reason: 'no routing catalog or hooks.json' };
  }
  if (!(await pathExists(agentsMdPath))) return { repo, agentsMdPath, status: 'skip', reason: 'no AGENTS.md entry file' };
  const registry = hasHooks ? await readJson(hooksPath) : null;
  const routingRoot = hasRoutingRoot ? await readJson(routingRootPath) : null;
  if (hasRoutingRoot && !Array.isArray(routingRoot?.domains)) {
    return { repo, agentsMdPath, status: 'skip', reason: 'invalid routing catalog' };
  }
  if (!hasRoutingRoot && !Array.isArray(registry?.hooks)) {
    return { repo, agentsMdPath, status: 'skip', reason: 'invalid hooks.json' };
  }
  const localRegistry = await readJson(localHooksPath);
  const current = await fs.readFile(agentsMdPath, 'utf8');
  if (!current.includes(ENTRY_START) || !current.includes(ENTRY_END)) {
    return { repo, agentsMdPath, status: 'skip', reason: 'AGENTS.md has no devrules managed entry block' };
  }
  const card = buildRoutingCard({
    routingRoot,
    sharedRegistry: registry,
    localRegistry,
    prefix: rulesRoot === repo ? '' : 'devrules',
    leafCards: await pathExists(path.join(rulesRoot, 'routing', 'cards')),
  });
  const next = upsertRoutingInEntryBlock(current, card);
  return { repo, agentsMdPath, status: next === current ? 'unchanged' : 'would-update', current, next, card };
}

export async function refreshAgentsMdRoutingCard(repoPath, apply) {
  const rendered = await renderAgentsMdRoutingCard(repoPath);
  if (rendered.status !== 'would-update' || !apply) return rendered;
  await atomicWriteFile(rendered.agentsMdPath, rendered.next);
  return { ...rendered, status: 'updated' };
}
