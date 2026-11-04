#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { inspectExperienceSource, renderExperienceSynthesis } from './design-lib/experience-absorb.mjs';
import { loadDesignEvidenceBundle } from './design-lib/design-evidence.mjs';
import { applyExperience, listExperiences, publishExperience, rebuildExperienceCatalog, resolveExperience, validateExperience } from './design-lib/experience-library.mjs';
import { buildExperiencePack } from './design-lib/experience-preview.mjs';
import { resolveStyle } from './design-lib/style-library.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const devrulesRoot = path.resolve(here, '..');
const defaultLibrary = path.join(devrulesRoot, 'design-hub/experience-packs');
const defaultStyles = path.join(devrulesRoot, 'design-hub/styles');

main();

function main() {
  try {
    const { command, flags } = parse(process.argv.slice(2));
    const library = path.resolve(flags.library ?? defaultLibrary);
    const styleLibrary = path.resolve(flags['style-library'] ?? defaultStyles);
    let result;
    if (command === 'list') {
      result = { status: 'ok', library, experiences: listExperiences(library) };
    } else if (command === 'catalog') {
      result = rebuildExperienceCatalog(library, { apply: Boolean(flags.apply) });
    } else if (command === 'validate') {
      requireFlag(flags, 'experience', 'validate');
      const root = resolveExperience(library, flags.experience);
      const validation = validateExperience(root, { expectedId: looksLikePath(flags.experience) ? undefined : flags.experience });
      result = { status: validation.valid ? 'valid' : 'invalid', experienceRoot: root, ...validation };
    } else if (command === 'build' || command === 'compose') {
      requireFlag(flags, 'experience', command);
      requireFlag(flags, 'style', command);
      if (command === 'compose') requireFlag(flags, 'out', command);
      const experienceRoot = resolveExperience(library, flags.experience);
      const outputRoot = command === 'compose' ? path.resolve(flags.out) : (flags.out ? path.resolve(flags.out) : undefined);
      result = buildExperiencePack({
        experienceRoot,
        styleRoot: resolveStyle(styleLibrary, flags.style),
        outputRoot,
        allowExternalOutput: command === 'compose',
        apply: Boolean(flags.apply),
      });
      if (command === 'compose' && result.status === 'built') result.status = 'composed';
    } else if (command === 'absorb') {
      if (!flags.source && !flags.evidence) usageError('absorb requires --source <repo> and/or --evidence <bundle.json>');
      requireFlag(flags, 'id', 'absorb');
      validateId(flags.id);
      const report = inspectExperienceSource(flags.source, {
        sourceLabel: flags['source-label'], sourceUrl: flags['source-url'], revision: flags.revision, rightsMode: flags['rights-mode'],
        evidenceBundle: flags.evidence ? loadDesignEvidenceBundle(path.resolve(flags.evidence)) : undefined,
      });
      const output = path.resolve(flags.out ?? path.join(process.cwd(), '.design-experience-absorb', flags.id));
      result = { status: flags.apply ? 'absorbed' : 'planned', id: flags.id, output, report };
      if (flags.apply) {
        if (fs.existsSync(output) && fs.readdirSync(output).length) usageError(`output directory is not empty: ${output}`);
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'absorption-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        fs.writeFileSync(path.join(output, 'SYNTHESIS.md'), renderExperienceSynthesis(report, flags.id), 'utf8');
      }
    } else if (command === 'publish') {
      requireFlag(flags, 'source', 'publish');
      result = publishExperience({ sourceRoot: path.resolve(flags.source), libraryRoot: library, apply: Boolean(flags.apply) });
    } else if (command === 'apply') {
      requireFlag(flags, 'experience', 'apply');
      requireFlag(flags, 'repo', 'apply');
      result = applyExperience({ experienceRoot: resolveExperience(library, flags.experience), targetRoot: path.resolve(flags.repo), apply: Boolean(flags.apply) });
    } else {
      usageError('command must be absorb, apply, build, catalog, compose, list, publish, or validate');
    }
    print(result, Boolean(flags.json));
    if (['invalid', 'conflict'].includes(result.status)) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`[design-experience-library] ${error.message}\n`);
    process.exitCode = 1;
  }
}

function parse(argv) {
  const command = argv[0];
  const flags = {};
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) usageError(`unexpected argument: ${token}`);
    const key = token.slice(2);
    if (key === 'apply' || key === 'json') { flags[key] = true; continue; }
    const value = argv[++index];
    if (!value || value.startsWith('--')) usageError(`missing value for --${key}`);
    flags[key] = value;
  }
  return { command, flags };
}

function requireFlag(flags, key, command) {
  if (!flags[key]) usageError(`${command} requires --${key} <value>`);
}

function validateId(id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) usageError('--id must be kebab-case');
}

function looksLikePath(value) {
  return path.isAbsolute(value) || value.includes('/') || value.includes('\\');
}

function print(result, json) {
  if (json) { process.stdout.write(`${JSON.stringify(result, null, 2)}\n`); return; }
  process.stdout.write(`[design-experience-library] ${result.status}\n`);
  if (result.id) process.stdout.write(`  experience: ${result.id}\n`);
  if (result.style) process.stdout.write(`  style: ${result.style}\n`);
  if (result.output) process.stdout.write(`  output: ${result.output}\n`);
  if (result.destination) process.stdout.write(`  destination: ${result.destination}\n`);
  if (result.experiences) for (const item of result.experiences) process.stdout.write(`  ${item.id}@${item.version} — ${item.name}\n`);
  if (result.errors) for (const error of result.errors) process.stdout.write(`  error: ${error}\n`);
  if (result.conflicts) for (const conflict of result.conflicts) process.stdout.write(`  conflict: ${conflict}\n`);
}

function usageError(message) {
  throw new Error(`${message}\nUsage: design-experience-library.mjs <absorb|apply|build|catalog|compose|list|publish|validate> [options]`);
}
