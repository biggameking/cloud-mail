import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeRel } from './fs-actions.mjs';
import {
  applyCoreSkillMirror,
  coreSkillsPaths,
  discoverCoreSkillSources,
  inspectCoreSkillsLibraryRoot,
  inspectCoreSkillMirror,
  publicCoreSkillSnapshot,
  readCoreSkillsManifest,
  readCoreSkillsSnapshot,
  writeCoreSkillsSnapshot,
} from './skills-core-contract.mjs';
import {
  isImmutableTemplateReleasePath,
  resolveRuntimeLocation,
} from './runtime-location.mjs';
import { withFileLock } from './safe-files.mjs';

const MODULE_TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sameSnapshot(left, right) {
  if (!left || !right || left.digest !== right.digest) return false;
  if (left.fileCount !== right.fileCount || left.byteCount !== right.byteCount) return false;
  return left.files.every((file, index) => (
    file.path === right.files[index]?.path
    && file.digest === right.files[index]?.digest
    && file.size === right.files[index]?.size
  ));
}

function isContained(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function mirrorCanResumeFromSource(mirror, sourceTree) {
  if (mirror.issues.length) return false;
  const actualByPath = new Map(mirror.files.map((file) => [file.path, file]));
  const sourceByPath = new Map(sourceTree.files.map((file) => [file.path, file]));
  return [...mirror.changed, ...mirror.extra].every((filePath) => {
    const actual = actualByPath.get(filePath);
    const source = sourceByPath.get(filePath);
    return actual && source && actual.digest === source.digest && actual.size === source.size;
  });
}

function replaceMirrorDriftRequested(options = {}) {
  return options.replaceMirrorDrift === true || options['replace-mirror-drift'] === true;
}

function assertReplaceMirrorDriftSelection(options = {}) {
  if (!replaceMirrorDriftRequested(options)) return;
  const selectedSkillId = String(options.skill || '').trim();
  if (!selectedSkillId) {
    throw new Error('skills core sync --replace-mirror-drift requires exactly one --skill <id>; full or scheduled sync is not eligible');
  }
  if (options.scheduled === true) {
    throw new Error('skills core sync --replace-mirror-drift cannot be used by a scheduled sync');
  }
}

function replacementAction(item) {
  return {
    action: 'replace-mirror-drift',
    skillId: item.declaration.id,
    path: item.mirror.relativeRoot,
    source: item.source.selected.definition.discoveryPath,
    sourceDigest: item.desired.digest,
    changed: [...item.mirror.changed],
    extra: [...item.mirror.extra],
  };
}

function replacementSnapshot(item) {
  const files = new Map((item.previous?.files || []).map((file) => [file.path, file]));
  for (const file of item.mirror.files) {
    if (!files.has(file.path)) files.set(file.path, {
      path: file.path,
      digest: file.digest,
      size: file.size,
    });
  }
  return { files: [...files.values()] };
}

function publicCandidate(candidate) {
  return {
    surface: candidate.definition.surface,
    scope: candidate.definition.scope,
    authority: candidate.definition.authority,
    path: candidate.definition.discoveryPath,
    digest: candidate.tree.digest,
    issues: candidate.issues,
  };
}

function publicSource(source) {
  if (source.state !== 'ready') {
    return {
      state: source.state,
      reason: source.reason,
      candidates: (source.candidates || []).map(publicCandidate),
    };
  }
  const { definition, tree } = source.selected;
  return {
    state: 'ready',
    surface: definition.surface,
    scope: definition.scope,
    authority: definition.authority,
    path: definition.discoveryPath,
    digest: tree.digest,
    fileCount: tree.files.length,
    byteCount: tree.files.reduce((total, file) => total + file.size, 0),
    excludedCount: tree.excluded.length,
    candidateCount: source.candidateCount,
    shadowDivergence: source.shadowDivergence,
  };
}

async function resolveCoreSkillsRepository(options = {}, { write = false } = {}) {
  let selected = String(options.repo || '').trim();
  if (!selected) {
    const runtime = await resolveRuntimeLocation({ fallbackTemplateRoot: MODULE_TEMPLATE_ROOT });
    if (write) {
      selected = runtime.sourceRealpath || runtime.sourceRoot || '';
      if (!selected) throw new Error('Core skills sync requires a configured mutable devrules source; run devrules location source');
    } else {
      selected = runtime.sourceRealpath || runtime.templateRealpath || runtime.sourceRoot || runtime.templateRoot || '';
    }
  }
  if (!selected) throw new Error('Cannot resolve a devrules repository for the core skills library');
  const repo = await fs.realpath(path.resolve(selected));
  if (write && isImmutableTemplateReleasePath(repo)) {
    throw new Error(`Core skills sync refuses immutable release runtime: ${repo}`);
  }
  const template = await fs.readFile(path.join(repo, 'template.json'), 'utf8')
    .then((content) => JSON.parse(content))
    .catch((error) => {
      throw new Error(`Core skills repository is not a devrules template source: ${error.message}`);
    });
  if (template.templateId !== 'jojonax/devrules') throw new Error(`Unexpected devrules template identity: ${template.templateId || '<missing>'}`);
  return repo;
}

function defaultLockPath(repo, options = {}) {
  if (options.lockPath) return path.resolve(options.lockPath);
  const env = options.env || process.env;
  const home = env.USERPROFILE || env.HOME || os.homedir();
  const configRoot = options.configRoot || path.join(home, '.config', 'devrules', 'core-skills');
  const repoId = crypto.createHash('sha256').update(path.resolve(repo)).digest('hex').slice(0, 16);
  return path.join(configRoot, `sync-${repoId}.lock`);
}

async function buildPlan(options = {}, { write = false } = {}) {
  const repo = await resolveCoreSkillsRepository(options, { write });
  const [manifest, snapshot] = await Promise.all([
    readCoreSkillsManifest(repo),
    readCoreSkillsSnapshot(repo),
  ]);
  const selectedSkillId = String(options.skill || '').trim();
  if (selectedSkillId && !manifest.skills.some((skill) => skill.id === selectedSkillId)) {
    throw new Error(`Core skills manifest does not declare selected skill: ${selectedSkillId}`);
  }
  const selectedDeclarations = selectedSkillId
    ? manifest.skills.filter((skill) => skill.id === selectedSkillId)
    : manifest.skills;
  const paths = coreSkillsPaths(repo);
  const declaredIds = new Set(manifest.skills.map((skill) => skill.id));
  const snapshotById = new Map(snapshot.skills.map((skill) => [skill.id, skill]));
  const orphanedSnapshots = snapshot.skills
    .filter((skill) => !declaredIds.has(skill.id))
    .map((skill) => skill.id)
    .sort(compareText);
  const libraryRoot = await inspectCoreSkillsLibraryRoot(repo, declaredIds);
  const discovery = await discoverCoreSkillSources(
    { ...manifest, skills: selectedDeclarations },
    options,
  );
  const sourceById = new Map(discovery.results.map((source) => [source.id, source]));
  const internal = [];

  for (const declaration of selectedDeclarations) {
    const source = sourceById.get(declaration.id);
    const previous = snapshotById.get(declaration.id) || null;
    const mirror = await inspectCoreSkillMirror(repo, declaration.id, previous);
    let state = 'current';
    let reason = '';
    let desired = null;
    let updateNeeded = false;
    let blocked = false;
    let replaceMirrorDrift = false;
    if (!source || source.state !== 'ready') {
      state = source?.state || 'missing';
      reason = source?.reason || 'skill source was not discovered';
      blocked = true;
    } else {
      desired = publicCoreSkillSnapshot(source.selected.tree);
      if (isContained(paths.library, source.selected.tree.sourceRoot)) {
        state = 'source-feedback-loop';
        reason = 'device source resolves inside the repository mirror';
        blocked = true;
      } else {
        const resumable = mirrorCanResumeFromSource(mirror, source.selected.tree);
        if (!mirror.safeToWrite && !resumable) {
          state = 'mirror-drifted';
          reason = 'repository mirror contains changed or unmanaged files';
          const explicitlySelected = options.allowReviewedMirrorDrift === true
            && selectedSkillId === declaration.id
            && options.scheduled !== true;
          if (explicitlySelected && mirror.state === 'drifted' && mirror.issues.length === 0) {
            replaceMirrorDrift = true;
            updateNeeded = true;
            reason = 'explicit reviewed mirror drift replacement requested';
          } else {
            blocked = true;
          }
        } else {
          if (resumable && !mirror.safeToWrite) mirror.safeToWrite = true;
          const snapshotCurrent = sameSnapshot(previous, desired);
          const mirrorComplete = mirror.state === 'current';
          updateNeeded = !snapshotCurrent || !mirrorComplete;
          if (updateNeeded) {
            state = previous ? (mirrorComplete ? 'stale' : 'incomplete') : 'missing';
            reason = previous
              ? (mirrorComplete ? 'device source differs from the repository snapshot' : 'repository mirror is incomplete')
              : 'repository snapshot has not been created';
          }
        }
      }
    }
    internal.push({ declaration, source, previous, mirror, desired, state, reason, updateNeeded, blocked, replaceMirrorDrift });
  }

  const summary = {
    declared: internal.length,
    current: internal.filter((item) => item.state === 'current').length,
    updates: internal.filter((item) => item.updateNeeded).length,
    blocked: internal.filter((item) => item.blocked).length,
    orphanedSnapshots: orphanedSnapshots.length,
    unmanagedLibraryEntries: libraryRoot.unexpected.length,
  };
  const status = summary.blocked || summary.orphanedSnapshots || summary.unmanagedLibraryEntries
    ? 'fail'
    : summary.updates
      ? 'stale'
      : 'pass';
  return {
    repo,
    manifest,
    snapshot,
    paths,
    internal,
    public: {
      schemaVersion: 1,
      command: 'status',
      status,
      mirrorOnly: true,
      invocationSource: 'device-default',
      selection: selectedSkillId ? { skillId: selectedSkillId } : null,
      repo,
      manifestPath: normalizeRel(path.relative(repo, paths.manifest)),
      snapshotPath: normalizeRel(path.relative(repo, paths.snapshot)),
      summary,
      orphanedSnapshots,
      unmanagedLibraryEntries: libraryRoot.unexpected,
      skills: internal.map((item) => ({
        id: item.declaration.id,
        state: item.state,
        reason: item.reason,
        mirrorPath: item.mirror.relativeRoot,
        mirror: {
          state: item.mirror.state,
          changed: item.mirror.changed,
          missing: item.mirror.missing,
          extra: item.mirror.extra,
          issues: item.mirror.issues,
        },
        source: publicSource(item.source || { state: 'missing', reason: 'not discovered', candidates: [] }),
        ...(item.replaceMirrorDrift ? {
          replacement: {
            requested: true,
            path: item.mirror.relativeRoot,
            changed: [...item.mirror.changed],
            extra: [...item.mirror.extra],
          },
        } : {}),
        snapshot: item.previous ? {
          digest: item.previous.digest,
          fileCount: item.previous.fileCount,
          byteCount: item.previous.byteCount,
        } : null,
      })),
    },
  };
}

export async function buildCoreSkillsStatus(options = {}) {
  return (await buildPlan(options)).public;
}

export async function commandSkillsCoreStatus(options, context) {
  const result = await buildCoreSkillsStatus(options);
  context.output(result, options, (data) => {
    console.log(`Core skills library: ${data.status}`);
    console.log(`Declared: ${data.summary.declared}; current: ${data.summary.current}; updates: ${data.summary.updates}; blocked: ${data.summary.blocked}`);
  });
  return result;
}

function syncResult(plan, mode, actions = []) {
  return {
    ...plan.public,
    command: 'sync',
    status: plan.public.status === 'fail' ? 'fail' : 'pass',
    syncState: plan.public.status,
    mode,
    scheduled: false,
    actions,
  };
}

async function applyPlan(options) {
  const preflight = await buildPlan(options, { write: true });
  const lockPath = defaultLockPath(preflight.repo, options);
  return withFileLock(lockPath, async () => {
    const plan = await buildPlan(options, { write: true });
    const nextById = new Map(plan.snapshot.skills.map((entry) => [entry.id, entry]));
    const actions = [];
    let appliedSkills = 0;
    for (const item of plan.internal) {
      if (item.blocked || !item.updateNeeded) continue;
      if (item.replaceMirrorDrift) actions.push(replacementAction(item));
      const applied = await applyCoreSkillMirror(
        plan.repo,
        item.source.selected.tree,
        item.replaceMirrorDrift ? replacementSnapshot(item) : item.previous,
        item.replaceMirrorDrift ? { ...item.mirror, safeToWrite: true } : item.mirror,
      );
      nextById.set(item.declaration.id, applied.entry);
      appliedSkills += 1;
      actions.push(...applied.actions);
    }
    if (appliedSkills || !plan.snapshot.exists) {
      const snapshotWrite = await writeCoreSkillsSnapshot(plan.repo, [...nextById.values()]);
      if (snapshotWrite.changed) {
        actions.push({ action: 'update-snapshot', path: normalizeRel(path.relative(plan.repo, snapshotWrite.path)) });
      }
    }
    const verified = await buildPlan({ ...options, allowReviewedMirrorDrift: false }, { write: true });
    const mode = actions.length ? 'applied' : verified.public.status === 'pass' ? 'current' : 'blocked';
    const result = syncResult(verified, mode, actions);
    result.scheduled = options.scheduled === true;
    return result;
  });
}

export async function commandSkillsCoreSync(options, context) {
  assertReplaceMirrorDriftSelection(options);
  const planOptions = replaceMirrorDriftRequested(options)
    ? { ...options, allowReviewedMirrorDrift: true }
    : options;
  let result;
  if (options.apply === true) {
    result = await applyPlan(planOptions);
  } else {
    const plan = await buildPlan(planOptions, { write: true });
    const actions = plan.internal.filter((item) => item.replaceMirrorDrift).map(replacementAction);
    result = syncResult(plan, plan.public.summary.updates ? 'dry-run' : plan.public.status === 'pass' ? 'current' : 'blocked', actions);
    result.scheduled = options.scheduled === true;
  }
  context.output(result, options, (data) => {
    console.log(`Core skills sync: ${data.mode} (${data.status})`);
    console.log(`Current: ${data.summary.current}; updates: ${data.summary.updates}; blocked: ${data.summary.blocked}`);
  });
  return result;
}

export async function commandSkillsCoreResolve(options, context) {
  const id = String(options.skill || '').trim();
  if (!id) throw new Error('skills core resolve requires --skill <id>');
  const repo = await resolveCoreSkillsRepository(options);
  const [manifest, snapshot] = await Promise.all([
    readCoreSkillsManifest(repo),
    readCoreSkillsSnapshot(repo),
  ]);
  if (!manifest.skills.some((entry) => entry.id === id)) throw new Error(`Skill is not maintained by the core library: ${id}`);
  const snapshotEntry = snapshot.skills.find((entry) => entry.id === id);
  if (!snapshotEntry) throw new Error(`Core skill has no repository snapshot: ${id}`);
  const mirror = await inspectCoreSkillMirror(repo, id, snapshotEntry);
  if (mirror.state !== 'current') throw new Error(`Core skill mirror is not current and safe to read: ${id} (${mirror.state})`);
  const referencePath = path.join(mirror.root, 'SKILL.md');
  const includeBody = options.includeBody === true || options['include-body'] === true;
  const result = {
    schemaVersion: 1,
    status: 'pass',
    skillId: id,
    mirrorOnly: true,
    executionEligible: false,
    invocationSource: 'device-default',
    referencePath,
    digest: snapshotEntry.digest,
    skillMdDigest: snapshotEntry.skillMdDigest,
    fileCount: snapshotEntry.fileCount,
    byteCount: snapshotEntry.byteCount,
    ...(includeBody ? { body: await fs.readFile(referencePath, 'utf8') } : {}),
  };
  context.output(result, options, (data) => {
    console.log(`Core skill reference: ${data.skillId}`);
    console.log(`Mirror only: ${data.referencePath}`);
    console.log('Invoke the device-default skill, never this repository mirror.');
  });
  return result;
}
