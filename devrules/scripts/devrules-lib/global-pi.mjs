import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { compileModuleCatalog } from './modules/catalog.mjs';
import { buildHostProjection } from './modules/projection.mjs';

export const PI_BLOCK_START = '<!-- DEVRULES:PI-GLOBAL-ENTRY-START -->';
export const PI_BLOCK_END = '<!-- DEVRULES:PI-GLOBAL-ENTRY-END -->';
export const PI_EXTENSION_RELATIVE_PATH = path.join('extensions', 'devrules');
export const PI_EXTENSION_MARKER = '.devrules-managed.json';
const PI_EXTENSION_MANAGED_BY = 'devrules/pi-global-extension';

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

async function readJsonState(filePath) {
  const text = await readText(filePath);
  if (!text) return { exists: false, valid: true, value: {}, text: '' };
  try {
    return { exists: true, valid: true, value: JSON.parse(text), text };
  } catch {
    return { exists: true, valid: false, value: {}, text };
  }
}

async function readTemplateIdentity(templateRoot) {
  const state = await readJsonState(path.join(templateRoot, 'template.json'));
  const version = state.value?.version;
  const revision = state.value?.revision;
  if (!state.exists || !state.valid || typeof version !== 'string' || !version.trim()
    || !Number.isSafeInteger(revision) || revision < 1) {
    throw new Error('Pi projection requires a readable template.json with a version and positive revision');
  }
  return { sourceVersion: version, sourceRevision: revision };
}

async function pathKind(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink()) return 'symlink';
    if (stat.isDirectory()) return 'directory';
    if (stat.isFile()) return 'file';
    return 'other';
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function listFiles(root, relative = '') {
  const directory = path.join(root, relative);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Pi managed extension may not contain symlinks: ${path.join(root, child)}`);
    if (entry.isDirectory()) files.push(...await listFiles(root, child));
    else if (entry.isFile()) files.push(child.split(path.sep).join('/'));
    else throw new Error(`Pi managed extension contains an unsupported entry: ${path.join(root, child)}`);
  }
  return files;
}

function extensionDigest(files) {
  const hash = crypto.createHash('sha256');
  for (const file of files) hash.update(`${file.relativePath}\0${file.content.length}\0${file.content}`);
  return hash.digest('hex');
}

export async function expectedPiExtension(templateRoot) {
  const [catalog, sourceIdentity] = await Promise.all([
    compileModuleCatalog(templateRoot),
    readTemplateIdentity(templateRoot),
  ]);
  const projection = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  if (projection.status !== 'pass') {
    throw new Error(`Pi module projection is not installable: ${projection.issues.join('; ') || projection.status}`);
  }
  const files = projection.files.map((file) => ({
    relativePath: file.target,
    content: file.content,
    sourcePath: file.generated ? '' : path.join(templateRoot, ...file.source.split('/')),
  }));
  const sourceDigest = extensionDigest(files);
  const marker = {
    schemaVersion: 1,
    managedBy: PI_EXTENSION_MANAGED_BY,
    ...sourceIdentity,
    sourceDigest,
    moduleCatalogDigest: catalog.digest,
    projectionPlanDigest: projection.planDigest,
    modules: projection.resolution.selectedModules.map(({ id, revision, resolution }) => ({ id, revision, resolution })),
    files: files.map(({ relativePath }) => relativePath),
  };
  files.push({ relativePath: PI_EXTENSION_MARKER, content: `${JSON.stringify(marker, null, 2)}\n`, sourcePath: '' });
  return { files, sourceDigest, marker };
}

async function installedPiExtensionState(extensionRoot, expected) {
  const kind = await pathKind(extensionRoot);
  if (kind === 'missing') {
    return {
      exists: false, safeToReplace: true, current: false, files: [], reason: 'missing',
      sourceVersion: null, sourceRevision: null, sourceDigest: null,
    };
  }
  if (kind !== 'directory') throw new Error(`Pi managed extension path must be a directory: ${extensionRoot}`);
  const files = await listFiles(extensionRoot);
  const markerState = await readJsonState(path.join(extensionRoot, PI_EXTENSION_MARKER));
  const managed = markerState.valid && markerState.value?.managedBy === PI_EXTENSION_MANAGED_BY;
  if (!managed) {
    const legacyIndex = path.join(extensionRoot, 'index.ts');
    const legacySource = await readText(expected.files.find((file) => file.relativePath === 'pi-global-routing-extension.ts')?.sourcePath || '');
    const safeLegacy = files.length === 1 && files[0] === 'index.ts' && await readText(legacyIndex) === legacySource;
    return {
      exists: true,
      safeToReplace: safeLegacy,
      current: false,
      files,
      reason: safeLegacy ? 'recognized legacy DevRules Pi extension' : 'directory lacks a valid DevRules ownership marker',
      sourceVersion: null,
      sourceRevision: null,
      sourceDigest: null,
    };
  }
  const expectedNames = expected.files.map((file) => file.relativePath).sort();
  const namesCurrent = JSON.stringify(files) === JSON.stringify(expectedNames);
  const installedContents = new Map();
  for (const relativePath of files) {
    installedContents.set(
      relativePath,
      await readText(path.join(extensionRoot, ...relativePath.split('/'))),
    );
  }
  const contentsCurrent = namesCurrent && expected.files.every((file) => (
    installedContents.get(file.relativePath) === file.content
  ));
  const expectedProjectionFiles = expected.files.filter((file) => file.relativePath !== PI_EXTENSION_MARKER);
  const observedDigest = namesCurrent
    ? extensionDigest(expectedProjectionFiles.map(({ relativePath }) => ({
      relativePath,
      content: installedContents.get(relativePath),
    })))
    : null;
  return {
    exists: true,
    safeToReplace: true,
    current: contentsCurrent,
    files,
    reason: contentsCurrent ? 'managed directory matches source digest' : 'managed directory drifted',
    sourceVersion: typeof markerState.value.sourceVersion === 'string' ? markerState.value.sourceVersion : null,
    sourceRevision: Number.isSafeInteger(markerState.value.sourceRevision) ? markerState.value.sourceRevision : null,
    sourceDigest: typeof markerState.value.sourceDigest === 'string' ? markerState.value.sourceDigest : null,
    observedDigest,
  };
}

export function piAgentsSkillsExclusion() {
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  return `!${path.join(home, '.agents', 'skills', '**').split(path.sep).join('/')}`;
}

function normalizedPiSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Pi settings must be a JSON object');
  }
  if (settings.skills !== undefined && !Array.isArray(settings.skills)) {
    throw new Error('Pi settings skills must be an array before devrules can manage its exclusion');
  }
  const exclusion = piAgentsSkillsExclusion();
  const skills = [...(settings.skills || [])];
  if (!skills.includes(exclusion)) skills.push(exclusion);
  return { ...settings, skills };
}

export function piManagedBlock() {
  return `${PI_BLOCK_START}
## devrules Global Entry

devrules is the authoritative shared engineering context. This Pi entry is a
thin host adapter: keep rules, workflows, templates, and skills in devrules
rather than copying their bodies here.

- Agent-tool independence: rules, workflows, templates, and device
  procedures are authored only in devrules and its declared authority
  sources. Skills are two-tier: maintained Skills come from the bundle
  through \`skills bundle sync\` (hand-edited host copies are drift);
  registration-only Skills keep device-local authority and are recorded in
  the jax-skills registry. An agent-side Skill that is neither maintained
  nor registered is invisible to the work system; register or promote it
  before relying on it.
- When a Git root contains \`devrules/\`, the extension performs the first
  route. If it injects a receipt, read \`devrules/always-readme.md\` and only
  the selected routes. A no-match result stays silent until evidence changes.
- If the extension is not loaded or explicitly reports routing unavailable,
  run \`devrules routing query --repo <repo> --prompt "<task>" --json\`.
  Rerun it with \`--path\`, \`--fact\`, or \`--event\` when execution reveals
  new routing evidence.
- A route selects context; it never grants permission, project trust, or a
  protected external action. Pi Project Trust is not a sandbox.
- Session-start health observation is read-only. Installing or repairing
  devrules, skill projections, schedulers, or released templates always
  requires its explicit apply command and existing authority gate.
- The extension excludes the global \`~/.agents/skills\` mirror and keeps the
  active DevRules profile out of Pi's static prompt. A sealed, session-cached
  dispatch index selects at most one leaf Skill per task; \`/devrules-skill\`
  is the explicit jax-governed lookup entry.
- \`/devrules-goal <objective>\` creates one durable, receipt-verified goal for
  the current Pi session. \`/devrules-goal\` inspects it; pause, resume, edit, budget, and
  clear remain explicit user controls. Goal continuation never expands task
  authority, and completion requires current successful tool receipts for
  every acceptance criterion.
- DevRules release sync distributes the Goal capability, not a live Goal.
  Active Goal state remains in the local Pi session; forks pause before
  branching so exactly one lineage must be resumed. The optional RPC runner
  uses a device-local single-owner lease and never adds Pi \`--approve\`.
- Governed Web acquisition uses namespaced \`devrules_web_*\` tools during
  migration. Search requires a configured read-only provider; public fetch is
  SSRF-safe and bounded. Search summaries are never passage proof, and login,
  browser-cookie, hosted-fetch, and authenticated-cache lanes stay closed by
  default.
- Governed orchestration uses the namespaced \`devrules_orchestration\` tool.
  It accepts only a bounded declarative DAG with registered node kinds, exact
  result schemas, explicit token/time/concurrency budgets, capability/tool
  closure, and an acceptance owner. It never executes graph-supplied source,
  JavaScript, or Functions. Mutating nodes require a task-owned Git worktree;
  isolation or cleanup failure fails the run.
${PI_BLOCK_END}`;
}

export function upsertPiManagedBlock(existing, block = piManagedBlock()) {
  const start = existing.indexOf(PI_BLOCK_START);
  const end = existing.indexOf(PI_BLOCK_END);
  if ((start >= 0) !== (end >= 0)) {
    throw new Error('Pi AGENTS.md contains an incomplete devrules managed block');
  }
  if (start >= 0) {
    const after = end + PI_BLOCK_END.length;
    return `${existing.slice(0, start)}${block}${existing.slice(after)}`;
  }
  const prefix = existing.trimEnd();
  return `${prefix ? `${prefix}\n\n` : ''}${block}\n`;
}

export async function auditPi(templateRoot, piHome) {
  const agentsPath = path.join(piHome, 'AGENTS.md');
  const extensionRoot = path.join(piHome, PI_EXTENSION_RELATIVE_PATH);
  const settingsPath = path.join(piHome, 'settings.json');
  const [agents, settingsState, expected] = await Promise.all([
    readText(agentsPath),
    readJsonState(settingsPath),
    expectedPiExtension(templateRoot),
  ]);
  let installed;
  try {
    installed = await installedPiExtensionState(extensionRoot, expected);
  } catch (error) {
    installed = { current: false, reason: error instanceof Error ? error.message : String(error), files: [] };
  }
  let managedBlockCurrent = false;
  try {
    managedBlockCurrent = Boolean(agents)
      && upsertPiManagedBlock(agents) === agents
      && agents.includes(PI_BLOCK_START)
      && agents.includes(PI_BLOCK_END);
  } catch {
    managedBlockCurrent = false;
  }
  const installedIdentity = installed.sourceVersion && installed.sourceRevision
    ? `installed marker v${installed.sourceVersion} revision ${installed.sourceRevision}`
    : 'installed marker version/revision not recorded';
  const sourceComparison = [
    `configured source v${expected.marker.sourceVersion} revision ${expected.marker.sourceRevision} digest ${expected.sourceDigest}`,
    `${installedIdentity} declared digest ${installed.sourceDigest || 'unavailable'}`,
    `observed installed bytes digest ${installed.observedDigest || 'unavailable'}`,
    'byte comparison only; does not prove Git commit or release inclusion',
  ].join('; ');
  return [
    { name: 'pi-settings-json-valid', ok: settingsState.valid, detail: settingsPath },
    {
      name: 'pi-global-agents-skills-excluded',
      ok: settingsState.valid && Array.isArray(settingsState.value?.skills)
        && settingsState.value.skills.includes(piAgentsSkillsExclusion()),
      detail: settingsPath,
    },
    { name: 'pi-managed-agents-block', ok: managedBlockCurrent, detail: agentsPath },
    {
      name: 'pi-routing-extension',
      ok: installed.current,
      detail: `${extensionRoot} (${installed.reason})`,
    },
    { name: 'pi-goal-kernel', ok: installed.current, detail: `${extensionRoot}/goal` },
    { name: 'pi-goal-extension', ok: installed.current, detail: `${extensionRoot}/pi-global-goal-extension.ts` },
    { name: 'pi-side-inquiry-kernel', ok: installed.current, detail: `${extensionRoot}/side-inquiry` },
    { name: 'pi-side-inquiry-extension', ok: installed.current, detail: `${extensionRoot}/pi-side-inquiry-extension.ts` },
    { name: 'pi-review-exchange-kernel', ok: installed.current, detail: `${extensionRoot}/review-exchange` },
    { name: 'pi-review-exchange-extension', ok: installed.current, detail: `${extensionRoot}/pi-review-exchange-extension.ts` },
    { name: 'pi-web-acquisition-kernel', ok: installed.current, detail: `${extensionRoot}/web-acquisition` },
    { name: 'pi-web-capability-extension', ok: installed.current, detail: `${extensionRoot}/pi-web-capability-extension.ts` },
    { name: 'pi-orchestration-kernel', ok: installed.current, detail: `${extensionRoot}/orchestration` },
    { name: 'pi-declarative-orchestration-extension', ok: installed.current, detail: `${extensionRoot}/pi-declarative-orchestration-extension.ts` },
    { name: 'pi-extension-source-digest', ok: installed.current, detail: sourceComparison },
  ];
}

export async function planInstallPi(templateRoot, piHome, actions) {
  const agentsPath = path.join(piHome, 'AGENTS.md');
  const extensionRoot = path.join(piHome, PI_EXTENSION_RELATIVE_PATH);
  const settingsPath = path.join(piHome, 'settings.json');
  const [currentAgents, settingsState, expected] = await Promise.all([
    readText(agentsPath),
    readJsonState(settingsPath),
    expectedPiExtension(templateRoot),
  ]);
  if (!settingsState.valid) throw new Error(`Pi settings are not valid JSON: ${settingsPath}`);
  const installed = await installedPiExtensionState(extensionRoot, expected);
  if (!installed.safeToReplace) {
    throw new Error(`Refusing to replace unowned Pi extension directory: ${extensionRoot} (${installed.reason})`);
  }
  const nextAgents = upsertPiManagedBlock(currentAgents);
  const nextSettings = `${JSON.stringify(normalizedPiSettings(settingsState.value), null, 2)}\n`;
  if (currentAgents !== nextAgents) {
    actions.push({ kind: currentAgents ? 'update' : 'create', path: agentsPath, content: nextAgents });
  }
  if (!installed.current) {
    actions.push({
      kind: 'replace-directory',
      path: extensionRoot,
      files: expected.files.map(({ relativePath, content }) => ({ relativePath, content })),
      sourceDigest: expected.sourceDigest,
    });
  }
  if (settingsState.text !== nextSettings) {
    actions.push({ kind: settingsState.exists ? 'update' : 'create', path: settingsPath, content: nextSettings });
  }
}
