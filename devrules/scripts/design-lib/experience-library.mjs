import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const RIGHTS_MODES = new Set(['original', 'reference-only', 'licensed-reuse']);
const LAYOUTS = new Set(['operator', 'canvas', 'queue', 'dashboard', 'trace', 'studio', 'narrative']);
const PHASES = new Set(['idle', 'queued', 'connecting', 'streaming', 'executing', 'awaiting-user', 'terminal', 'recovery']);
const RISKS = new Set(['low', 'medium', 'high']);
const CONFIRMATIONS = new Set(['never', 'conditional', 'required']);
const REQUIRED_SCENARIO_KINDS = ['happy-path', 'streaming', 'awaiting-approval', 'denied', 'retryable-error', 'restored-session'];
const REQUIRED_COVERAGE = [
  'idle', 'queued', 'connecting', 'streaming', 'executing', 'awaiting-user',
  'approved', 'denied', 'succeeded', 'failed', 'canceled', 'restored', 'reconnecting',
];
const SOURCE_FILE_KEYS = ['catalog', 'evidence', 'application', 'scenarios'];
const GENERATED_FILE_KEYS = ['manifest', 'blueprint', 'css', 'variables', 'previews'];

export function listExperiences(libraryRoot) {
  const catalogPath = path.join(libraryRoot, 'catalog.json');
  if (!fs.existsSync(catalogPath)) return [];
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  return [...(catalog.experiences ?? [])].sort((a, b) => a.id.localeCompare(b.id));
}

export function rebuildExperienceCatalog(libraryRoot, { apply } = {}) {
  const catalog = buildCatalog(libraryRoot);
  const catalogPath = path.join(libraryRoot, 'catalog.json');
  if (apply) {
    fs.mkdirSync(libraryRoot, { recursive: true });
    atomicWrite(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
  }
  return { status: apply ? 'cataloged' : 'planned', catalogPath, catalog };
}

export function resolveExperience(libraryRoot, idOrPath) {
  const direct = path.resolve(idOrPath);
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) return direct;
  return path.join(path.resolve(libraryRoot), idOrPath);
}

export function validateExperience(experienceRoot, { expectedId, sourceOnly = false } = {}) {
  const root = path.resolve(experienceRoot);
  const errors = [];
  const metadataPath = path.join(root, 'experience.json');
  if (!fs.existsSync(metadataPath)) return invalid(['missing experience.json']);

  let metadata;
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (error) {
    return invalid([`invalid experience.json: ${error.message}`]);
  }

  validateIdentity(root, metadata, expectedId, errors);
  const files = validateFiles(root, metadata, errors, sourceOnly);
  const surfaces = validateSurfaceContract(metadata, errors);
  const stateModel = validateStateModel(metadata, errors);
  const catalog = readJson(files.catalog, 'catalog.json', errors);
  const catalogIndex = validateComponentCatalog(catalog, errors);
  validateSurfaceActions(surfaces, catalogIndex.actions, errors);
  const evidence = readJson(files.evidence, 'evidence.json', errors);
  validateEvidence(metadata, evidence, errors);
  validateApplication(files.application, errors);
  const scenarios = validateScenarios(files.scenarios, metadata, surfaces, stateModel, catalogIndex, errors);
  if (metadata.status === 'published') validateRequiredScenarioKinds(scenarios, errors);
  if (!sourceOnly && metadata.status === 'published') validateGenerated(root, metadata, files, scenarios, errors);

  return {
    valid: errors.length === 0,
    errors,
    metadata,
    schemaVersion: metadata.schemaVersion ?? null,
    files: relativeFileMap(root, files),
    scenarios: scenarios.map(({ id, kind, surface, file }) => ({ id, kind, surface, file: slash(path.relative(root, file)) })),
  };
}

export function publishExperience({ sourceRoot, libraryRoot, apply }) {
  const validation = validateExperience(sourceRoot);
  if (!validation.valid) return { status: 'invalid', ...validation };
  const id = validation.metadata.id;
  const destination = path.join(libraryRoot, id);
  if (fs.existsSync(destination)) {
    return { status: 'conflict', id, destination, message: 'published experience already exists; never overwrite it implicitly' };
  }
  const files = packageFiles(sourceRoot, validation);
  if (!apply) return { status: 'planned', id, destination, files };
  fs.mkdirSync(libraryRoot, { recursive: true });
  fs.mkdirSync(destination, { recursive: false });
  for (const relative of files) copyContainedFile(sourceRoot, destination, relative);
  rebuildExperienceCatalog(libraryRoot, { apply: true });
  return { status: 'published', id, destination, files };
}

export function applyExperience({ experienceRoot, targetRoot, apply }) {
  const validation = validateExperience(experienceRoot);
  if (!validation.valid) return { status: 'invalid', ...validation };
  const metadata = validation.metadata;
  const sourceFiles = packageSourceFiles(experienceRoot, validation);
  const base = path.join(targetRoot, 'docs', 'design', 'experience');
  const outputs = sourceFiles.map((relative) => ({
    source: path.join(experienceRoot, relative),
    target: path.join(base, relative),
  }));
  outputs.push({
    content: `${JSON.stringify({
      schemaVersion: 1,
      format: 'devrules-ui-blueprint-selection',
      experience: metadata.id,
      experienceVersion: metadata.version,
      source: `devrules/design-hub/experience-packs/${metadata.id}`,
      rightsMode: metadata.rights.mode,
      editableFork: true,
    }, null, 2)}\n`,
    target: path.join(base, 'experience-source.json'),
  });
  const conflicts = outputs.filter((output) => {
    if (!fs.existsSync(output.target)) return false;
    const expected = output.content ?? fs.readFileSync(output.source, 'utf8');
    return fs.readFileSync(output.target, 'utf8') !== expected;
  }).map((output) => slash(path.relative(targetRoot, output.target)));
  if (conflicts.length) return { status: 'conflict', id: metadata.id, conflicts, message: 'target experience files differ; merge instead of overwriting' };
  const relativeOutputs = outputs.map((output) => slash(path.relative(targetRoot, output.target)));
  if (!apply) return { status: 'planned', id: metadata.id, targetRoot, outputs: relativeOutputs };
  for (const output of outputs) {
    fs.mkdirSync(path.dirname(output.target), { recursive: true });
    atomicWrite(output.target, output.content ?? fs.readFileSync(output.source, 'utf8'));
  }
  return { status: 'applied', id: metadata.id, targetRoot, outputs: relativeOutputs };
}

export function experienceSourceFiles(root, validation) {
  return packageSourceFiles(root, validation);
}

function validateIdentity(root, metadata, expectedId, errors) {
  if (metadata.schemaVersion !== 1) errors.push('experience schemaVersion must be 1');
  if (metadata.format !== 'devrules-experience-pack') errors.push('experience format must be devrules-experience-pack');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.id ?? '')) errors.push('experience id must be kebab-case');
  if (metadata.id !== path.basename(root)) errors.push(`experience id ${metadata.id ?? '<missing>'} does not match directory ${path.basename(root)}`);
  if (expectedId && metadata.id !== expectedId) errors.push(`experience id ${metadata.id} does not match requested id ${expectedId}`);
  if (!metadata.name || !metadata.description || !/^\d+\.\d+\.\d+$/.test(metadata.version ?? '')) errors.push('experience requires name, description, and semantic version');
  if (!['draft', 'published'].includes(metadata.status)) errors.push('experience status must be draft or published');
  if (!LAYOUTS.has(metadata.layout)) errors.push(`experience layout must be one of: ${[...LAYOUTS].join(', ')}`);
  for (const key of ['tags', 'suitableFor', 'notFor', 'platforms', 'sources']) {
    if (!Array.isArray(metadata[key]) || metadata[key].length === 0) errors.push(`experience requires non-empty ${key}`);
  }
  if (!metadata.rights || !RIGHTS_MODES.has(metadata.rights.mode)) errors.push('experience rights.mode must be original, reference-only, or licensed-reuse');
  if (!metadata.rights?.assetPolicy) errors.push('experience rights.assetPolicy is required');
  if (metadata.rights?.mode === 'reference-only' && (metadata.sources ?? []).some((source) => !source.revision)) {
    errors.push('reference-only sources require immutable revisions');
  }
}

function validateFiles(root, metadata, errors, sourceOnly) {
  if (!metadata.files || typeof metadata.files !== 'object' || Array.isArray(metadata.files)) {
    errors.push('experience requires a files object');
    return {};
  }
  const required = sourceOnly || metadata.status !== 'published' ? SOURCE_FILE_KEYS : [...SOURCE_FILE_KEYS, ...GENERATED_FILE_KEYS];
  const files = {};
  for (const key of required) {
    const relative = metadata.files[key];
    if (!relative) {
      errors.push(`files.${key} is required${GENERATED_FILE_KEYS.includes(key) ? ' for published experiences' : ''}`);
      continue;
    }
    const resolved = containedPath(root, relative, errors, `files.${key}`);
    if (!resolved) continue;
    if (!fs.existsSync(resolved)) errors.push(`missing ${relative}`);
    else if ((key === 'scenarios' || key === 'previews') !== fs.statSync(resolved).isDirectory()) {
      errors.push(`files.${key} must reference a ${key === 'scenarios' || key === 'previews' ? 'directory' : 'file'}`);
    }
    files[key] = resolved;
  }
  for (const [key, relative] of Object.entries(metadata.files)) {
    if (files[key] || typeof relative !== 'string') continue;
    const resolved = containedPath(root, relative, errors, `files.${key}`);
    if (resolved && fs.existsSync(resolved)) files[key] = resolved;
  }
  return files;
}

function validateSurfaceContract(metadata, errors) {
  const contract = metadata.surfaceContract;
  if (!contract || !Array.isArray(contract.surfaces) || contract.surfaces.length === 0) {
    errors.push('surfaceContract requires non-empty surfaces');
    return new Map();
  }
  const surfaces = uniqueIndex(contract.surfaces, 'surface', errors);
  if (!surfaces.has(contract.entrySurface)) errors.push('surfaceContract.entrySurface must reference a surface');
  for (const [id, surface] of surfaces) {
    if (!surface.role || !Array.isArray(surface.regions) || surface.regions.length === 0) errors.push(`surface ${id} requires role and regions`);
    if (!Array.isArray(surface.primaryActions)) errors.push(`surface ${id} requires primaryActions`);
  }
  return surfaces;
}

function validateStateModel(metadata, errors) {
  const model = metadata.stateModel;
  if (!model || !Array.isArray(model.states) || model.states.length === 0) {
    errors.push('stateModel requires non-empty states');
    return { states: new Map(), transitions: [] };
  }
  const states = uniqueIndex(model.states, 'state', errors);
  for (const [id, state] of states) {
    if (!PHASES.has(state.phase)) errors.push(`state ${id} has unsupported phase`);
    if (typeof state.terminal !== 'boolean') errors.push(`state ${id} requires terminal boolean`);
  }
  const transitions = Array.isArray(model.transitions) ? model.transitions : [];
  if (!transitions.length) errors.push('stateModel requires transitions');
  const transitionKeys = new Set();
  for (const transition of transitions) {
    if (!states.has(transition.from) || !states.has(transition.to) || !transition.event) errors.push('every transition requires known from, event, and to');
    const key = `${transition.from}\0${transition.event}`;
    if (transitionKeys.has(key)) errors.push(`duplicate transition ${transition.from} + ${transition.event}`);
    transitionKeys.add(key);
  }
  for (const state of states.values()) {
    if (state.requiresResolution && !transitions.some((transition) => transition.from === state.id && transition.to !== state.id)) {
      errors.push(`state ${state.id} requires a resolving outgoing transition`);
    }
  }
  const coverage = model.coverage ?? {};
  for (const key of REQUIRED_COVERAGE) {
    const item = coverage[key];
    if (typeof item === 'string') {
      if (!states.has(item)) errors.push(`stateModel.coverage.${key} references unknown state ${item}`);
    } else if (!item || item.status !== 'not-applicable' || !item.reason) {
      errors.push(`stateModel.coverage.${key} requires a state id or an explicit not-applicable reason`);
    }
  }
  return { states, transitions };
}

function validateComponentCatalog(catalog, errors) {
  if (!catalog) return { components: new Map(), actions: new Map(), renderers: new Map() };
  if (catalog.schemaVersion !== 1 || catalog.format !== 'devrules-component-catalog') errors.push('catalog must use devrules-component-catalog schemaVersion 1');
  const components = uniqueIndex(catalog.components, 'component', errors);
  const actions = uniqueIndex(catalog.actions, 'action', errors);
  const renderers = uniqueIndex(catalog.renderers, 'renderer', errors);
  for (const [id, action] of actions) {
    if (!RISKS.has(action.risk) || !CONFIRMATIONS.has(action.confirmation)) errors.push(`action ${id} requires valid risk and confirmation`);
    if (action.risk === 'high' && action.confirmation !== 'required') errors.push(`high-risk action ${id} requires confirmation`);
  }
  for (const [id, renderer] of renderers) {
    if (!Array.isArray(renderer.accepts) || renderer.accepts.length === 0) errors.push(`renderer ${id} requires accepted artifact kinds`);
  }
  return { components, actions, renderers };
}

function validateSurfaceActions(surfaces, actions, errors) {
  for (const [id, surface] of surfaces) {
    for (const action of surface.primaryActions ?? []) {
      if (!actions.has(action)) errors.push(`surface ${id} references unknown primary action ${action}`);
    }
  }
}

function validateEvidence(metadata, evidence, errors) {
  if (!evidence || evidence.schemaVersion !== 1 || !Array.isArray(evidence.sources) || evidence.sources.length === 0) {
    errors.push('evidence.json requires schemaVersion 1 and non-empty sources');
    return;
  }
  if (!Array.isArray(evidence.decisions) || evidence.decisions.length === 0) errors.push('evidence.json requires editorial decisions');
  if (metadata.rights?.mode === 'reference-only' && evidence.sources.some((source) => !source.revision)) errors.push('reference-only evidence requires immutable revisions');
}

function validateApplication(file, errors) {
  if (!file || !fs.existsSync(file)) return;
  const content = fs.readFileSync(file, 'utf8');
  for (const section of ['Fit', 'Composition', 'States', 'Accessibility', 'QA']) {
    if (!new RegExp(`^## ${section}\\s*$`, 'm').test(content)) errors.push(`application.md missing ## ${section}`);
  }
}

function validateScenarios(directory, metadata, surfaces, stateModel, catalog, errors) {
  if (!directory || !fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return [];
  const scenarios = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(directory, entry.name);
    const scenario = readJson(file, entry.name, errors);
    if (!scenario) continue;
    if (scenario.schemaVersion !== 1) errors.push(`${entry.name} schemaVersion must be 1`);
    if (scenario.id !== entry.name.slice(0, -5) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(scenario.id ?? '')) errors.push(`${entry.name} id must match its filename`);
    if (!REQUIRED_SCENARIO_KINDS.includes(scenario.kind)) errors.push(`${entry.name} has unsupported kind`);
    if (!surfaces.has(scenario.surface)) errors.push(`${entry.name} references unknown surface ${scenario.surface}`);
    if (typeof scenario.synthetic !== 'boolean') errors.push(`${entry.name} must declare synthetic`);
    if (!scenario.title || !scenario.viewport || !positiveInteger(scenario.viewport.width) || !positiveInteger(scenario.viewport.height)) errors.push(`${entry.name} requires title and positive viewport`);
    if (typeof scenario.reducedMotion !== 'boolean') errors.push(`${entry.name} requires reducedMotion boolean`);
    if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) errors.push(`${entry.name} requires non-empty steps`);
    for (const [index, step] of (scenario.steps ?? []).entries()) {
      if (!stateModel.states.has(step.state)) errors.push(`${entry.name} step ${index} references unknown state ${step.state}`);
      if (!step.actor || !step.statusText) errors.push(`${entry.name} step ${index} requires actor and statusText`);
      if (step.component && !catalog.components.has(step.component)) errors.push(`${entry.name} step ${index} references unknown component ${step.component}`);
      if (step.action && !catalog.actions.has(step.action)) errors.push(`${entry.name} step ${index} references unknown action ${step.action}`);
      if (step.renderer && !catalog.renderers.has(step.renderer)) errors.push(`${entry.name} step ${index} references unknown renderer ${step.renderer}`);
    }
    const finalState = stateModel.states.get(scenario.steps?.at(-1)?.state);
    if (scenario.kind === 'happy-path' && !finalState?.terminal) errors.push(`${entry.name} happy path must end in a terminal state`);
    scenarios.push({ ...scenario, file });
  }
  if (!scenarios.length) errors.push('scenarios directory requires JSON scenarios');
  const ids = new Set();
  for (const scenario of scenarios) {
    if (ids.has(scenario.id)) errors.push(`duplicate scenario id ${scenario.id}`);
    ids.add(scenario.id);
  }
  if (metadata.status === 'published' && scenarios.some((scenario) => scenario.synthetic !== true)) {
    errors.push('bundled reusable experiences must use explicitly synthetic fixtures');
  }
  return scenarios;
}

function validateRequiredScenarioKinds(scenarios, errors) {
  const kinds = new Set(scenarios.map((scenario) => scenario.kind));
  for (const kind of REQUIRED_SCENARIO_KINDS) if (!kinds.has(kind)) errors.push(`published experience requires ${kind} scenario`);
}

function validateGenerated(root, metadata, files, scenarios, errors) {
  const manifest = readJson(files.manifest, 'dist/manifest.json', errors);
  if (!manifest) return;
  if (manifest.schemaVersion !== 1 || manifest.generatedBy !== 'devrules-experience-pack@1') errors.push('generated manifest has unsupported schema or generator');
  if (manifest.experience !== metadata.id || manifest.experienceVersion !== metadata.version) errors.push('generated manifest experience identity is stale');
  for (const [relative, expected] of Object.entries(manifest.sources ?? {})) validateHashedFile(root, relative, expected, errors, 'source');
  for (const [relative, expected] of Object.entries(manifest.artifacts ?? {})) validateHashedFile(root, relative, expected, errors, 'artifact');
  const expectedScenarioFiles = scenarios.map((scenario) => `${slash(path.relative(root, files.previews))}/${scenario.id}.html`).sort();
  const actualScenarioFiles = Object.keys(manifest.artifacts ?? {}).filter((relative) => relative.endsWith('.html')).sort();
  if (JSON.stringify(expectedScenarioFiles) !== JSON.stringify(actualScenarioFiles)) errors.push('generated scenario preview inventory is stale');
  for (const relative of actualScenarioFiles) {
    const html = fs.readFileSync(path.join(root, relative), 'utf8');
    if (/<script\b|<style\b/i.test(html)) errors.push(`preview ${relative} must not contain script or inline style`);
    if (/\b(?:src|href)=["']https?:/i.test(html)) errors.push(`preview ${relative} must be offline`);
    if (!/href=["']\.\.\/variables\.css["']/.test(html) || !/href=["']\.\.\/experience\.css["']/.test(html)) errors.push(`preview ${relative} must load generated local CSS`);
    if (!/<main\b[^>]*data-experience=/.test(html) || !/data-state=/.test(html)) errors.push(`preview ${relative} must expose experience and state semantics`);
  }
}

function packageSourceFiles(root, validation) {
  const files = ['experience.json'];
  for (const key of ['catalog', 'evidence', 'application']) if (validation.files[key]) files.push(validation.files[key]);
  for (const scenario of validation.scenarios) files.push(scenario.file);
  return [...new Set(files.map((file) => slash(path.isAbsolute(file) ? path.relative(root, file) : file)))].sort();
}

function packageFiles(root, validation) {
  const files = packageSourceFiles(root, validation);
  for (const key of ['manifest', 'blueprint', 'css', 'variables']) if (validation.files[key]) files.push(validation.files[key]);
  if (validation.files.previews) {
    for (const entry of fs.readdirSync(path.join(root, validation.files.previews), { withFileTypes: true })) {
      if (entry.isFile()) files.push(slash(path.join(validation.files.previews, entry.name)));
    }
  }
  return [...new Set(files)].sort();
}

function buildCatalog(libraryRoot) {
  const experiences = [];
  if (fs.existsSync(libraryRoot)) {
    for (const entry of fs.readdirSync(libraryRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const root = path.join(libraryRoot, entry.name);
      const validation = validateExperience(root);
      if (!validation.valid || validation.metadata.status !== 'published') continue;
      const { id, name, version, description, layout, tags, suitableFor, notFor, platforms, rights } = validation.metadata;
      experiences.push({
        id, name, version, description, layout, tags, suitableFor, notFor, platforms,
        rightsMode: rights.mode,
        preview: `${validation.files.previews}/happy-path.html`,
        scenarioCount: validation.scenarios.length,
        digest: digestFiles(root, packageFiles(root, validation)),
      });
    }
  }
  experiences.sort((a, b) => a.id.localeCompare(b.id));
  return { schemaVersion: 1, format: 'devrules-experience-catalog', experiences };
}

function uniqueIndex(items, label, errors) {
  const index = new Map();
  if (!Array.isArray(items) || items.length === 0) {
    errors.push(`${label} catalog requires non-empty entries`);
    return index;
  }
  for (const item of items) {
    if (!item || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id ?? '')) {
      errors.push(`${label} id must be kebab-case`);
      continue;
    }
    if (index.has(item.id)) errors.push(`duplicate ${label} id ${item.id}`);
    index.set(item.id, item);
  }
  return index;
}

function readJson(file, label, errors) {
  if (!file || !fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(`invalid ${label}: ${error.message}`);
    return null;
  }
}

function validateHashedFile(root, relative, expected, errors, kind) {
  const file = containedPath(root, relative, errors, `manifest ${kind} ${relative}`);
  if (!file || !fs.existsSync(file)) errors.push(`generated manifest ${kind} is missing: ${relative}`);
  else if (fileHash(file) !== expected) errors.push(`generated manifest ${kind} hash is stale: ${relative}`);
}

function containedPath(root, relative, errors, label) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) {
    errors.push(`${label} must be a non-empty relative path`);
    return null;
  }
  const resolved = path.resolve(root, relative);
  const delta = path.relative(path.resolve(root), resolved);
  if (delta === '..' || delta.startsWith(`..${path.sep}`)) {
    errors.push(`${label} must stay inside the experience directory`);
    return null;
  }
  return resolved;
}

function copyContainedFile(sourceRoot, destinationRoot, relative) {
  const source = path.resolve(sourceRoot, relative);
  const target = path.resolve(destinationRoot, relative);
  if (!source.startsWith(`${path.resolve(sourceRoot)}${path.sep}`) || !target.startsWith(`${path.resolve(destinationRoot)}${path.sep}`)) throw new Error(`refusing path outside experience root: ${relative}`);
  if (fs.lstatSync(source).isSymbolicLink()) throw new Error(`refusing symlink in experience pack: ${relative}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function relativeFileMap(root, files) {
  return Object.fromEntries(Object.entries(files).filter(([, value]) => value).map(([key, value]) => [key, slash(path.relative(root, value))]));
}

function digestFiles(root, files) {
  const hash = crypto.createHash('sha256');
  for (const relative of [...new Set(files)].sort()) {
    hash.update(`${relative}\0`);
    hash.update(fs.readFileSync(path.join(root, relative)));
  }
  return hash.digest('hex');
}

function fileHash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function atomicWrite(file, content) {
  const staging = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(staging, content, 'utf8');
  fs.renameSync(staging, file);
}

function positiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function invalid(errors) {
  return { valid: false, errors, metadata: null, schemaVersion: null, files: {}, scenarios: [] };
}

function slash(value) {
  return value.split(path.sep).join('/');
}

export const experienceContract = Object.freeze({
  schemaVersion: 1,
  requiredScenarioKinds: [...REQUIRED_SCENARIO_KINDS],
  requiredCoverage: [...REQUIRED_COVERAGE],
  layouts: [...LAYOUTS],
});
