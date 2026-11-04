import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const PROVIDER_NAME = 'devrules-governed';
export const ROUTE_SOURCE_KIND = 'plugin';

export function digestJson(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')}`;
}

export function catalogCandidates(index) {
  if (index?.schemaVersion !== 1 || index?.status !== 'ready' || !Array.isArray(index.skills)) {
    throw new Error('devrules Skill dispatch index is unavailable or incompatible');
  }
  return index.skills.map((skill, rank) => ({
    name: skill.name,
    description: skill.description,
    invocation: {
      modelInvocable: skill.activation === 'hot',
      userInvocable: true,
    },
    source: 'devrules',
    provider: PROVIDER_NAME,
    resourceBase: { kind: 'directory', path: path.dirname(skill.instructionPath) },
    rank: 100 + rank,
    locator: {
      kind: 'devrules',
      path: skill.instructionPath,
      closureDigest: skill.closureDigest,
      skillMdDigest: skill.skillMdDigest,
    },
    path: skill.instructionPath,
    metadata: {
      activation: skill.activation,
      profiles: skill.profiles,
      catalogDigest: index.catalogDigest,
    },
  }));
}

export async function loadCandidate(candidate) {
  if (!['devrules', 'project'].includes(candidate?.locator?.kind)) return undefined;
  const content = await fs.readFile(candidate.locator.path, 'utf8');
  return {
    name: candidate.name,
    description: candidate.description,
    invocation: candidate.invocation,
    source: candidate.source,
    provider: candidate.provider,
    resourceBase: candidate.resourceBase,
    path: candidate.path,
    metadata: candidate.metadata,
    content,
  };
}

function frontmatterValue(content, key) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return '';
  const line = match[1].split(/\r?\n/).find((entry) => entry.startsWith(`${key}:`));
  if (!line) return '';
  return line.slice(key.length + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
}

export async function projectSkillCandidates(cwd) {
  if (!cwd) return [];
  const sources = [
    { relative: path.join('.dsh', 'skills'), source: 'project-dsh', rank: 20 },
    { relative: path.join('.agents', 'skills'), source: 'project-agents', rank: 30 },
  ];
  const candidates = [];
  for (const source of sources) {
    const root = path.resolve(cwd, source.relative);
    if (!root.startsWith(`${path.resolve(cwd)}${path.sep}`)) continue;
    let entries;
    try { entries = await fs.readdir(root, { withFileTypes: true }); } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isDirectory() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)) continue;
      const skillPath = path.join(root, entry.name, 'SKILL.md');
      let content;
      try { content = await fs.readFile(skillPath, 'utf8'); } catch (error) {
        if (error?.code === 'ENOENT') continue;
        throw error;
      }
      const name = frontmatterValue(content, 'name') || entry.name;
      const description = frontmatterValue(content, 'description');
      if (name !== entry.name || !description) continue;
      candidates.push({
        name, description,
        invocation: { modelInvocable: true, userInvocable: true },
        source: source.source, provider: PROVIDER_NAME,
        resourceBase: { kind: 'directory', path: path.dirname(skillPath) },
        rank: source.rank, locator: { kind: 'project', path: skillPath }, path: skillPath,
        metadata: { activation: 'project-local' },
      });
    }
  }
  return candidates;
}

export function latestUserText(messages) {
  for (let index = (messages || []).length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.source?.kind !== 'user') continue;
    if (typeof message.content === 'string') return message.content.trim();
    const text = (message.content || [])
      .filter((part) => part?.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim();
    if (text) return text;
  }
  return '';
}

export function compactRouteReceipt(routing, dispatch, query) {
  const requiredReads = Array.isArray(routing?.requiredReads) ? routing.requiredReads : [];
  const selectedRoutes = (routing?.routes || routing?.selected || []).map((entry) => ({
    id: entry.id || entry.routeId,
    reads: entry.reads || entry.requiredReads || [],
  }));
  const selectedSkills = (dispatch?.selected || []).map((entry) => ({
    skillId: entry.skillId,
    instructionPath: entry.instructionPath,
    closureDigest: entry.closureDigest,
    selection: dispatch?.status === 'selected' ? 'selected' : 'candidate',
  }));
  if (selectedRoutes.length === 0 && selectedSkills.length === 0) return null;
  const receipt = {
    schemaVersion: 1,
    queryDigest: digestJson(query),
    catalogDigest: dispatch?.catalogDigest || null,
    routingCatalogDigest: routing?.catalogDigest || routing?.digest || null,
    requiredReads,
    routes: selectedRoutes,
    skills: selectedSkills,
  };
  return { ...receipt, receiptDigest: digestJson(receipt) };
}

export async function loadRouteAssets(receipt, cwd, { maxBytes = 256 * 1024 } = {}) {
  if (!receipt) return [];
  const requests = [];
  for (const relativePath of receipt.requiredReads || []) {
    if (typeof relativePath !== 'string' || path.isAbsolute(relativePath)) throw new Error(`invalid devrules required-read path: ${relativePath}`);
    let target = path.resolve(cwd, relativePath);
    if (target !== path.resolve(cwd) && !target.startsWith(`${path.resolve(cwd)}${path.sep}`)) {
      throw new Error(`devrules required-read escapes the workspace: ${relativePath}`);
    }
    try {
      await fs.access(target);
    } catch (error) {
      if (error?.code !== 'ENOENT' || !relativePath.startsWith('devrules/')) throw error;
      const sourceRootTarget = path.resolve(cwd, relativePath.slice('devrules/'.length));
      try {
        await fs.access(path.join(cwd, 'always-readme.md'));
        await fs.access(sourceRootTarget);
      } catch {
        throw error;
      }
      target = sourceRootTarget;
    }
    requests.push({ kind: 'required-read', id: relativePath, path: target });
  }
  for (const skill of receipt.skills.filter((entry) => entry.selection === 'selected')) {
    requests.push({ kind: 'skill', id: skill.skillId, path: skill.instructionPath });
  }
  const assets = [];
  let totalBytes = 0;
  for (const request of requests) {
    const content = await fs.readFile(request.path, 'utf8');
    totalBytes += Buffer.byteLength(content);
    if (totalBytes > maxBytes) throw new Error(`selected devrules route assets exceed ${maxBytes} bytes`);
    assets.push({ kind: request.kind, id: request.id, path: request.path, content });
  }
  return assets;
}

export function renderRouteContext(receipt, assets = []) {
  if (!receipt) return '';
  const lines = [
    '<devrules_route_receipt>',
    `receipt: ${receipt.receiptDigest}`,
    'devrules is the work-system authority; this receipt selects context and grants no additional permission.',
  ];
  for (const read of receipt.requiredReads || []) lines.push(`required-read: ${read}`);
  for (const route of receipt.routes) {
    lines.push(`route: ${route.id}`);
    for (const read of route.reads) lines.push(`required-read: ${read}`);
  }
  for (const skill of receipt.skills) {
    lines.push(`${skill.selection === 'selected' ? 'skill' : 'skill-candidate'}: ${skill.skillId} (${skill.instructionPath})`);
  }
  for (const asset of assets) {
    lines.push(`<devrules_asset kind="${asset.kind}" id="${asset.id}">`);
    lines.push(asset.content);
    lines.push('</devrules_asset>');
  }
  lines.push('</devrules_route_receipt>');
  return lines.join('\n');
}

export class ReceiptCache {
  #entries = new Map();
  constructor(maxEntries = 64) { this.maxEntries = maxEntries; }
  get(key) { return this.#entries.get(key); }
  set(key, value) {
    this.#entries.delete(key);
    this.#entries.set(key, value);
    while (this.#entries.size > this.maxEntries) this.#entries.delete(this.#entries.keys().next().value);
  }
  clear() { this.#entries.clear(); }
  get size() { return this.#entries.size; }
}
