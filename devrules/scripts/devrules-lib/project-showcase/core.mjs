// Project showcase: a self-contained HTML page that explains a repository to
// decision makers (story, value, maturity, risk) and to builders (architecture,
// collaboration, flows), generated from repository facts plus an authored,
// evidence-bound narrative.
//
// Facts come from adapters: a repository-neutral adapter (version source,
// CHANGELOG or tags, tracked-file inventory, authored components) and, for the
// devrules source itself, a devrules adapter. The generator never writes
// narrative. Versioned repositories bind the narrative to the release it was
// reviewed against; a stale page blocks their release gates.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deriveInventory, deriveRelease } from './facts-generic.mjs';
import { deriveDevrulesFacts, isDevrulesSource, validateDevrulesContent } from './facts-devrules.mjs';
import { renderShowcaseHtml, showcasePlaceholders } from './render.mjs';

export const SHOWCASE_DIRS = Object.freeze(['docs/showcase', 'docs/system-showcase']);
export const CAPABILITY_STATUSES = Object.freeze(['implemented', 'in-development', 'planned', 'no-evidence']);
const DIGEST_META = 'devrules-showcase-input-digest';
const DATE_META = 'devrules-showcase-generated';
const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEVRULES_ROOT = path.resolve(LIB_DIR, '..', '..', '..');
const GENERATOR_FILES = ['core.mjs', 'render.mjs', 'facts-generic.mjs', 'facts-devrules.mjs'];

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function exists(root, relPath) {
  return fs.existsSync(path.join(root, relPath));
}

function readOptionalJson(root, relPath) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relPath), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function localDate(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The showcase directory of a repository: an existing package wins; a new one
// is created under docs/showcase.
export function resolveShowcaseDir(root) {
  return SHOWCASE_DIRS.find((dir) => exists(root, `${dir}/content.json`) || exists(root, `${dir}/index.html`)) || SHOWCASE_DIRS[0];
}

export function showcasePaths(root) {
  const dir = resolveShowcaseDir(root);
  return { dir, content: `${dir}/content.json`, output: `${dir}/index.html`, readme: `${dir}/README.md` };
}

function generatorDigest() {
  return sha256(GENERATOR_FILES.map((name) => fs.readFileSync(path.join(LIB_DIR, name), 'utf8')).join('\0')).slice(0, 16);
}

// ---------------------------------------------------------------------------
// Facts

function genericFacts(root, content, release, paths) {
  const inventory = deriveInventory(root);
  const components = Array.isArray(content?.components) ? content.components : [];
  const areas = Array.isArray(content?.areas) ? content.areas : [];
  const groups = (content?.groups || []).filter((group) => (group.modules || []).length).length;
  const languages = inventory.languages.map((item) => item.name);
  return {
    adapter: 'generic',
    inventory,
    modules: components.map((component) => ({
      id: component.id,
      revision: null,
      archetypes: [],
      owner: '',
      summary: component.summary || '',
      requires: component.requires || [],
      hosts: [],
      limitations: [],
    })),
    componentSource: '模块与依赖由维护者在展示页内容中声明，每个模块附有仓库证据路径',
    domains: areas.map((area) => ({ id: area.id, description: area.summary || '', nodeCount: Number(area.weight) || 1 })),
    domainUnit: content?.areaUnit || '',
    hosts: [],
    guardHosts: [],
    spine: [],
    demoRoutes: {},
    goalBenchmark: null,
    northStars: [],
    enforcement: null,
    stats: [
      release.mode === 'versioned'
        ? [String(release.releaseCount || 1), '个发布版本', release.firstReleaseDate ? `${release.firstReleaseDate} 起` : `当前 v${release.version}`, 'violet']
        : ['按需', '生成的展示页', '仓库没有版本号', 'violet'],
      [String(components.length), '个核心模块', groups ? `分属 ${groups} 个能力组` : '见模块配合', 'coral'],
      [String(inventory.sourceFiles), '个源码文件', languages.slice(0, 2).join(' · ') || '按扩展名统计', 'teal'],
      [String(inventory.testFiles), '个测试文件', '纳入版本管理的测试', 'sky'],
      [String(languages.length), '种主要语言', languages.slice(0, 3).join('、') || '—', 'amber'],
    ],
    tiles: [],
    sources: [
      ['项目名称与版本号', release.versionSource || '未检测到版本来源（按需生成）'],
      ['发布日期与近期变化', 'CHANGELOG.md 或 Git 版本标签'],
      ['源码、测试与语言统计', 'Git 跟踪的文件'],
      ['模块、依赖与示例', `${paths.content} 的 components（每项附证据路径）`],
    ],
  };
}

export function deriveShowcaseFacts(root, content, paths = showcasePaths(root)) {
  const release = deriveRelease(root);
  const base = isDevrulesSource(root)
    ? { adapter: 'devrules-source', ...deriveDevrulesFacts(root, content, release) }
    : genericFacts(root, content, release, paths);
  return { ...base, release, generator: generatorDigest() };
}

// Generic repositories declare components and areas inline; project them onto
// the keyed maps the renderer shares with the devrules adapter.
function renderContent(content, facts) {
  if (facts.adapter === 'devrules-source') return content;
  const components = content.components || [];
  const areas = content.areas || [];
  const map = (items, key) => Object.fromEntries(items.map((item) => [item.id, item[key]]));
  return {
    ...content,
    modules: map(components, 'summary'),
    moduleNames: map(components, 'name'),
    moduleExamples: map(components, 'example'),
    domains: map(areas, 'summary'),
    domainNames: map(areas, 'name'),
    domainExamples: map(areas, 'example'),
    hosts: content.hosts || {},
  };
}

// ---------------------------------------------------------------------------
// Validation

function personalDataPaths(root) {
  const manifest = readOptionalJson(root, 'personal-data.json');
  return (manifest?.entries || []).map((entry) => String(entry.path).replace(/\/+$/, ''));
}

const REQUIRED_TEXT = Object.freeze([
  'hero.tagline', 'hero.lede', 'hero.description', 'architecture.title', 'scenario.title', 'capabilityIntro.title', 'investor.title',
]);

function pick(object, dotted) {
  return dotted.split('.').reduce((value, key) => (value == null ? value : value[key]), object);
}

export function validateShowcaseContent(root, content, facts, paths = showcasePaths(root)) {
  const issues = [];
  if (content?.schemaVersion !== 1) issues.push(`${paths.content} schemaVersion must be 1`);
  for (const key of REQUIRED_TEXT) {
    const value = pick(content, key);
    if (typeof value !== 'string' || !value.trim()) issues.push(`${key} is required (authored by the maintainer; the generator never invents it)`);
  }
  if (!Array.isArray(content?.hero?.minute) || content.hero.minute.length !== 4) issues.push('hero.minute needs exactly four one-sentence cards (problem, approach, status, risk)');
  const personal = personalDataPaths(root);
  const checkPath = (owner, relPath) => {
    if (typeof relPath !== 'string' || !relPath || relPath.startsWith('/') || relPath.includes('..')) {
      issues.push(`${owner} evidence path "${relPath}" must be repository-relative`);
      return;
    }
    const clean = relPath.replace(/[#:].*$/, '');
    if (!exists(root, clean)) issues.push(`${owner} evidence path "${clean}" does not exist`);
    if (personal.some((entry) => clean === entry || clean.startsWith(`${entry}/`))) {
      issues.push(`${owner} evidence path "${clean}" is classified personal data and cannot be shown`);
    }
  };

  // Release review binding for versioned repositories: every released version
  // needs a review record, bound to that version's CHANGELOG section when the
  // repository keeps one. Unversioned repositories generate on demand.
  const reviews = Array.isArray(content?.reviews) ? content.reviews : [];
  const latest = reviews[0];
  const { mode, version, revision, changelogDigest, versionSource } = facts.release;
  if (mode === 'versioned') {
    if (!latest || latest.version !== version) {
      issues.push(`narrative was last reviewed for v${latest?.version || 'none'}, but ${versionSource} is v${version}; review ${paths.content} against the v${version} changes and prepend a reviews record (version ${version}${revision != null ? `, revision ${revision}` : ''}${changelogDigest ? `, changelogDigest ${changelogDigest}` : ''}, date, summary)`);
    } else {
      if (revision != null && latest.revision !== revision) issues.push(`reviews[0].revision must be ${revision}`);
      if (changelogDigest && latest.changelogDigest !== changelogDigest) {
        issues.push(`reviews[0].changelogDigest must be ${changelogDigest} (the v${version} CHANGELOG section changed or was not reviewed)`);
      }
    }
  }
  if (latest) {
    if (typeof latest.summary !== 'string' || latest.summary.trim().length < 12) {
      issues.push('reviews[0].summary must state what the review changed on the page, or why nothing needed to change');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(latest.date || '')) issues.push('reviews[0].date must be YYYY-MM-DD');
  }

  // Generic components and areas carry their own names, examples and evidence.
  if (facts.adapter !== 'devrules-source') {
    const ids = new Set();
    for (const component of content?.components || []) {
      const owner = `component "${component.id}"`;
      if (!/^[a-z0-9][a-z0-9-]*$/.test(component.id || '')) issues.push(`${owner} id must be a lowercase slug`);
      if (ids.has(component.id)) issues.push(`${owner} is duplicated`);
      ids.add(component.id);
      for (const key of ['name', 'summary', 'example']) {
        if (typeof component[key] !== 'string' || !component[key].trim()) issues.push(`${owner} needs a ${key}`);
      }
      if (!Array.isArray(component.evidence) || !component.evidence.length) issues.push(`${owner} needs at least one evidence path`);
      for (const relPath of component.evidence || []) checkPath(owner, relPath);
    }
    for (const component of content?.components || []) {
      for (const dep of component.requires || []) {
        if (!ids.has(dep)) issues.push(`component "${component.id}" requires unknown component "${dep}"`);
      }
    }
    for (const area of content?.areas || []) {
      for (const key of ['name', 'summary', 'example']) {
        if (typeof area[key] !== 'string' || !area[key].trim()) issues.push(`area "${area.id}" needs a ${key}`);
      }
    }
  } else {
    validateDevrulesContent(content, facts, issues);
  }

  const groupIds = new Set();
  const grouped = new Map();
  for (const group of content?.groups || []) {
    groupIds.add(group.id);
    for (const moduleId of group.modules || []) {
      if (grouped.has(moduleId)) issues.push(`module "${moduleId}" is listed in groups "${grouped.get(moduleId)}" and "${group.id}"`);
      grouped.set(moduleId, group.id);
    }
  }
  for (const module of facts.modules) {
    if (!grouped.has(module.id)) issues.push(`module "${module.id}" is not assigned to any capability group`);
  }
  for (const moduleId of grouped.keys()) {
    if (!facts.modules.some((module) => module.id === moduleId)) issues.push(`capability group lists unknown module "${moduleId}"`);
  }

  const capabilityIds = new Set();
  if (!(content?.capabilities || []).length) issues.push('capabilities needs at least one entry with status and evidence');
  for (const capability of content?.capabilities || []) {
    const owner = `capability "${capability.id}"`;
    if (capabilityIds.has(capability.id)) issues.push(`${owner} is duplicated`);
    capabilityIds.add(capability.id);
    if (!CAPABILITY_STATUSES.includes(capability.status)) issues.push(`${owner} status must be one of ${CAPABILITY_STATUSES.join(', ')}`);
    if (!groupIds.has(capability.group)) issues.push(`${owner} references unknown group "${capability.group}"`);
    if (!Array.isArray(capability.evidence) || !capability.evidence.length) issues.push(`${owner} needs at least one evidence path`);
    for (const relPath of capability.evidence || []) checkPath(owner, relPath);
    if (capability.status === 'implemented' && !capability.verify) issues.push(`${owner} is implemented and must name a verify command`);
  }

  const spineIds = new Set((facts.spine || []).map((row) => row.id));
  const workflow = content?.workflow;
  if (workflow) {
    const nodeIds = new Set((workflow.nodes || []).map((node) => node.id));
    for (const node of workflow.nodes || []) {
      if (facts.spine?.length) {
        for (const spineId of node.spine || []) {
          if (!spineIds.has(spineId)) issues.push(`workflow node "${node.id}" references missing runtime spine row ${spineId}`);
        }
      }
      if (!Array.isArray(node.pos) || node.pos.length !== 2) issues.push(`workflow node "${node.id}" needs pos [column, row]`);
      for (const relPath of node.owners || []) checkPath(`workflow node "${node.id}"`, relPath);
    }
    for (const edge of workflow.edges || []) {
      if (!nodeIds.has(edge[0]) || !nodeIds.has(edge[1])) issues.push(`workflow edge ${edge[0]} -> ${edge[1]} references an unknown node`);
    }
  }

  const lanes = new Set((content?.scenario?.lanes || []).map((lane) => lane.id));
  if (lanes.size < 2) issues.push('scenario needs at least two lanes');
  for (const step of content?.scenario?.steps || []) {
    const owner = `scenario step "${step.id}"`;
    if (!lanes.has(step.from) || !lanes.has(step.to)) issues.push(`${owner} references an unknown lane`);
    for (const relPath of step.owners || []) checkPath(owner, relPath);
  }

  const moduleIds = new Set(facts.modules.map((module) => module.id));
  const scene = content?.architecture?.scene;
  const sceneNodes = new Set();
  const sceneEdges = new Set();
  if (!(scene?.nodes || []).length || !(scene?.steps || []).length) issues.push('architecture.scene needs nodes, edges and story steps');
  for (const node of scene?.nodes || []) {
    if (sceneNodes.has(node.id)) issues.push(`architecture node "${node.id}" is duplicated`);
    sceneNodes.add(node.id);
    for (const moduleId of node.modules || []) {
      if (!moduleIds.has(moduleId)) issues.push(`architecture node "${node.id}" references unknown module "${moduleId}"`);
    }
    for (const relPath of node.owners || []) checkPath(`architecture node "${node.id}"`, relPath);
  }
  for (const edge of scene?.edges || []) {
    sceneEdges.add(edge.id);
    if (!sceneNodes.has(edge.from) || !sceneNodes.has(edge.to)) issues.push(`architecture edge "${edge.id}" connects an unknown node`);
    if (!Array.isArray(edge.points) || edge.points.length < 2) issues.push(`architecture edge "${edge.id}" needs at least two points`);
  }
  (scene?.steps || []).forEach((step, index) => {
    for (const id of step.nodes || []) if (!sceneNodes.has(id)) issues.push(`architecture step ${index + 1} highlights unknown node "${id}"`);
    for (const id of step.edges || []) if (!sceneEdges.has(id)) issues.push(`architecture step ${index + 1} uses unknown edge "${id}"`);
  });

  for (const section of ['investor', 'extension', 'snapshots', 'quality', 'technicalLimits']) {
    const walk = (value, owner) => {
      if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${owner}[${index}]`));
      else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          if ((key === 'evidence' || key === 'owners' || key === 'source') && child) {
            for (const relPath of [].concat(child)) checkPath(owner, relPath);
          } else walk(child, `${owner}.${key}`);
        }
      }
    };
    walk(content?.[section], section);
  }
  for (const metric of content?.investor?.metrics || []) {
    if (!metric.source) issues.push(`investor metric "${metric.label}" needs a source path; numbers without a source are not shown`);
  }
  const known = new Set(Object.keys(showcasePlaceholders(facts)));
  for (const match of JSON.stringify(content ?? {}).matchAll(/\{\{(\w+)\}\}/g)) {
    if (!known.has(match[1])) issues.push(`unknown placeholder {{${match[1]}}}; known: ${[...known].join(', ')}`);
  }
  for (const item of content?.sources || []) {
    for (const relPath of [].concat(item.source || [])) checkPath(`source map "${item.section}"`, relPath);
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Public-safety scan of the rendered page

function deviceIdentifiers(root) {
  const dir = path.join(root, 'registry', 'device-profile-records');
  if (!fs.existsSync(dir)) return [];
  const names = new Set();
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.json'))) {
    const profile = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).deviceProfile || {};
    for (const value of [profile.deviceId, profile.displayName, ...(profile.aliases || []), ...(profile.runtimeDeviceIds || [])]) {
      if (typeof value === 'string' && value.length >= 4) names.add(value);
    }
  }
  return [...names];
}

const SENSITIVE_PATTERNS = [
  ['home-directory path', /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\/],
  ['email address', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ['credential-shaped token', /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}|\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['repository URL', /github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+/i],
  ['private network address', /\b(?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/],
];

export function scanPublicSafety(html, identifiers = []) {
  const text = html.replace(/<script[\s\S]*?<\/script>/g, (block) => block.replace(/[^\n]/g, ' '));
  const findings = [];
  for (const [label, pattern] of SENSITIVE_PATTERNS) {
    const match = pattern.exec(text);
    if (match) findings.push(`${label}: "${match[0].slice(0, 40)}"`);
  }
  for (const identifier of identifiers) {
    const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^A-Za-z0-9_-])${escaped}([^A-Za-z0-9_-]|$)`, 'i').test(text)) {
      findings.push(`registered private identifier "${identifier}"`);
    }
  }
  return findings;
}

// The owner's other registered projects and devices must not leak into any
// page. The target repository's own names are excluded.
async function privateIdentifiers(root, ownNames) {
  const { collectRegisteredProjectIdentifiers } = await import('../template-genericity.mjs');
  let identifiers = [];
  try {
    const projects = await collectRegisteredProjectIdentifiers({ templateRoot: DEVRULES_ROOT, sourceRoot: DEVRULES_ROOT, workspaceRoots: [] });
    identifiers = projects.identifiers;
  } catch {
    identifiers = [];
  }
  const excluded = new Set([...ownNames, path.basename(root)].filter(Boolean).map((name) => String(name).toLowerCase()));
  return [...identifiers, ...deviceIdentifiers(DEVRULES_ROOT)].filter((identifier) => !excluded.has(identifier.toLowerCase()));
}

// ---------------------------------------------------------------------------
// Build and check

function readExistingMeta(html) {
  const find = (name) => new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(html || '')?.[1] || '';
  return { digest: find(DIGEST_META), generatedAt: find(DATE_META) };
}

export function showcasePresent(root) {
  return SHOWCASE_DIRS.some((dir) => exists(root, `${dir}/content.json`) || exists(root, `${dir}/index.html`));
}

export async function buildProjectShowcase(root, options = {}) {
  const resolved = path.resolve(root);
  const paths = showcasePaths(resolved);
  if (!exists(resolved, paths.content)) {
    return { status: 'fail', issues: [`${paths.content} is missing; run devrules showcase init --repo <dir> --apply`], html: '', digest: '', paths };
  }
  let content;
  try {
    content = JSON.parse(fs.readFileSync(path.join(resolved, paths.content), 'utf8'));
  } catch (error) {
    return { status: 'fail', issues: [`${paths.content} is not valid JSON: ${error.message}`], html: '', digest: '', paths };
  }
  const facts = deriveShowcaseFacts(resolved, content, paths);
  const issues = validateShowcaseContent(resolved, content, facts, paths);
  const digest = `sha256:${sha256(stableStringify({ content, facts }))}`;
  const outputPath = path.join(resolved, paths.output);
  const previous = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : '';
  const previousMeta = readExistingMeta(previous);
  // The generation date changes only when the inputs change, so an unchanged
  // repository always renders byte-identical output.
  const generatedAt = options.generatedAt
    || (previousMeta.digest === digest && previousMeta.generatedAt ? previousMeta.generatedAt : localDate(options.now));
  let html = '';
  if (!issues.length || options.renderInvalid) {
    try {
      html = renderShowcaseHtml({ content: renderContent(content, facts), facts, digest, generatedAt, metaNames: { digest: DIGEST_META, date: DATE_META } });
    } catch (error) {
      issues.push(`render failed: ${error.message}`);
    }
  }
  if (html) {
    const pkg = readOptionalJson(resolved, 'package.json');
    const ownNames = [facts.release.name, pkg?.name, content?.hero?.name];
    const findings = scanPublicSafety(html, options.identifiers ?? await privateIdentifiers(resolved, ownNames));
    issues.push(...findings.map((finding) => `rendered page contains a ${finding}`));
  }
  return { status: issues.length ? 'fail' : 'pass', issues, html, digest, generatedAt, previous, previousMeta, facts, paths };
}

export async function applyProjectShowcase(root, options = {}) {
  const result = await buildProjectShowcase(root, options);
  if (result.status !== 'pass') return { ...result, written: false };
  const outputPath = path.join(path.resolve(root), result.paths.output);
  const changed = result.previous !== result.html;
  if (changed) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, result.html);
  }
  return { ...result, written: changed };
}

// Read-only freshness verdict used by the CLI and the release gates.
export async function inspectProjectShowcase(root, options = {}) {
  const resolved = path.resolve(root);
  if (!showcasePresent(resolved)) return { status: 'absent', issues: [], mode: 'absent' };
  const result = await buildProjectShowcase(resolved, options);
  const issues = [...result.issues];
  const release = result.facts?.release;
  if (options.expectedVersion && release && release.version !== options.expectedVersion) {
    issues.push(`showcase facts read v${release.version || 'none'} but the release being published is v${options.expectedVersion}`);
  }
  if (!result.previous) {
    issues.push(`${result.paths.output} is missing; run devrules showcase build --repo <dir> --apply`);
  } else if (result.previousMeta.digest !== result.digest) {
    issues.push(`${result.paths.output} was generated from different repository facts or content (page ${result.previousMeta.digest || 'unknown'}, current ${result.digest}); run devrules showcase build --repo <dir> --apply`);
  } else if (result.html && result.previous !== result.html) {
    issues.push(`${result.paths.output} differs from the generator output (hand-edited or generator changed); run devrules showcase build --repo <dir> --apply`);
  }
  return {
    status: issues.length ? 'stale' : 'current',
    mode: release?.mode || 'unknown',
    adapter: result.facts?.adapter || '',
    issues,
    version: release?.version || '',
    revision: release?.revision ?? null,
    digest: result.digest,
    pageDigest: result.previousMeta.digest,
    generatedAt: result.previousMeta.generatedAt,
    paths: result.paths,
  };
}

// Release-gate adapter. A stale page blocks the release of a versioned
// repository; an absent showcase or an unversioned repository is not gated.
export async function projectShowcaseReleaseIssues(root, options = {}) {
  try {
    const result = await inspectProjectShowcase(root, options);
    return result.status === 'stale' && (result.mode === 'versioned' || options.expectedVersion) ? result.issues : [];
  } catch (error) {
    return [`project showcase inspection failed: ${error instanceof Error ? error.message : String(error)}`];
  }
}

// ---------------------------------------------------------------------------
// Scaffolding

export function showcaseScaffold(root) {
  const release = deriveRelease(root);
  const inventory = deriveInventory(root);
  return {
    schemaVersion: 1,
    reviews: [],
    hero: { name: release.name, description: '', tagline: '', lede: '', minute: [
      { title: '问题', body: '' }, { title: '做法', body: '' }, { title: '现状', body: '' }, { title: '风险', body: '' },
    ] },
    architecture: { title: '', scene: { width: 1040, height: 570, groups: [], nodes: [], edges: [], steps: [] } },
    scenario: { title: '', label: '演示案例', labelNote: '', lanes: [], steps: [], routeNotes: {}, routeLabels: {} },
    components: [],
    groups: [],
    workflow: null,
    capabilityIntro: { title: '现在能做什么，证据在哪里', body: '点开任一项查看证据与复核命令。' },
    capabilities: [],
    investor: { title: '', intro: '只用仓库里的记录；没有数据的地方写明没有。', changes: [], scalability: [], risks: [], unknowns: [], metrics: [] },
    snapshots: [],
    areas: [],
    areaUnit: '',
    tech: { title: '领域、边界与扩展', intro: '' },
    quality: [],
    technicalLimits: [],
    extension: [],
    glossary: [],
    maintenance: {
      summary: release.mode === 'versioned'
        ? '版本号和发布记录在每次生成时从仓库读取；叙述由维护者撰写并绑定到审阅过的版本，发版前未复核或未重新生成会被发布检查拦下。'
        : '仓库没有版本号，本页按需生成；需要更新时重新复核叙述并重新生成。',
      steps: [],
    },
    sources: [],
    _inventoryHint: { versionSource: release.versionSource || 'none', mode: release.mode, languages: inventory.languages, sourceFiles: inventory.sourceFiles, testFiles: inventory.testFiles },
  };
}

export function initProjectShowcase(root, options = {}) {
  const resolved = path.resolve(root);
  const paths = showcasePaths(resolved);
  const planned = [];
  if (!exists(resolved, paths.content)) planned.push(paths.content);
  if (!exists(resolved, paths.readme)) planned.push(paths.readme);
  if (options.apply) {
    fs.mkdirSync(path.join(resolved, paths.dir), { recursive: true });
    if (planned.includes(paths.content)) {
      const scaffold = showcaseScaffold(resolved);
      delete scaffold._inventoryHint;
      fs.writeFileSync(path.join(resolved, paths.content), `${JSON.stringify(scaffold, null, 2)}\n`);
    }
    if (planned.includes(paths.readme)) {
      fs.writeFileSync(path.join(resolved, paths.readme), SHOWCASE_README);
    }
  }
  return { status: 'pass', paths, planned, written: options.apply ? planned : [], mode: deriveRelease(resolved).mode };
}

const SHOWCASE_README = `# Project showcase

\`index.html\` is a generated, self-contained page that explains this repository
to decision makers and builders. Do not edit it by hand.

- \`content.json\` — authored narrative bound to repository evidence.
- Build: \`devrules showcase build --repo . --apply\`
- Check: \`devrules showcase check --repo .\`

Workflow and rules: devrules \`workflows/project-showcase.md\`. In a versioned
repository every release reviews the narrative against the new version and
rebuilds the page; a stale page blocks the release.
`;
