#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectAbsorptionSource, renderAbsorptionSynthesis } from './design-lib/style-absorb.mjs';
import { loadDesignEvidenceBundle } from './design-lib/design-evidence.mjs';
import { buildStylePack } from './design-lib/design-preview.mjs';
import { inspectImageStyleSources, renderImageAnalysisChecklist } from './design-lib/image-style-intake.mjs';
import { attachImageStyleWorkspace, synthesizeImageStyleWorkspace, writePreparedImageStyleWorkspace } from './design-lib/image-style-reconstruction.mjs';
import { extractStyleEvidence, renderStyleDraft } from './design-lib/style-extract.mjs';
import { applyStyle, findStyles, inspectStyle, listStyles, publishStyle, rebuildCatalog, resolveStyle, validateStyle } from './design-lib/style-library.mjs';
import { buildAwesomeGptImage2Corpus, writeVisualCorpus } from './design-lib/visual-corpus.mjs';
import { composeVisualRecipe, loadVisualKnowledge, recommendVisualKnowledge, renderVisualComposition, visualDigest } from './design-lib/visual-knowledge.mjs';
import { compileVisualStylePreset, findVisualStylePresets, listVisualStylePresets, resolveVisualStylePreset, visualStylePresetDigest } from './design-lib/visual-style-presets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultLibrary = path.resolve(here, '..', 'design-hub/styles');
const defaultKnowledge = path.resolve(here, '..', 'design-hub/knowledge');

main();

function main() {
  try {
    const { command, flags } = parse(process.argv.slice(2));
    const library = path.resolve(flags.library ?? defaultLibrary);
    let result;

    if (command === 'knowledge') {
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge));
      result = {
        status: 'ok',
        knowledge: knowledge.root,
        taxonomy: Object.fromEntries(Object.entries(knowledge.taxonomy.dimensions).map(([key, values]) => [key, values.length])),
        recipes: knowledge.recipes.recipes.length,
        stylePresets: knowledge.presets.presets.length,
        corpusCases: knowledge.corpus?.records.length ?? 0,
        digests: {
          taxonomy: visualDigest(knowledge.taxonomy),
          recipes: visualDigest(knowledge.recipes),
          stylePresets: visualDigest(knowledge.presets),
          corpus: knowledge.corpus ? visualDigest(knowledge.corpus) : null,
        },
      };
    } else if (command === 'absorb-corpus') {
      if (!flags.source || !flags.revision) usageError('absorb-corpus requires --source <isolated-repository> and --revision <exact-commit>');
      const knowledgeRoot = path.resolve(flags.knowledge ?? defaultKnowledge);
      const knowledge = loadVisualKnowledge(knowledgeRoot, { includeCorpus: false });
      const document = buildAwesomeGptImage2Corpus({ sourceRoot: path.resolve(flags.source), revision: flags.revision, taxonomy: knowledge.taxonomy });
      const output = path.resolve(flags.out ?? path.join(knowledgeRoot, 'corpora', 'awesome-gpt-image-2.json'));
      const write = writeVisualCorpus({ document, output, apply: Boolean(flags.apply) });
      result = { status: write.status, source: document.source, rights: document.rights, summary: document.summary, templates: document.templates.length, output: write.output, sha256: write.sha256, bytes: write.bytes };
    } else if (command === 'recommend') {
      if (!flags.query) usageError('recommend requires --query <request>');
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge));
      result = {
        status: 'ok',
        ...recommendVisualKnowledge({
          query: flags.query,
          target: flags.target,
          taxonomy: knowledge.taxonomy,
          recipes: knowledge.recipes,
          presets: knowledge.presets,
          corpus: knowledge.corpus,
          limit: flags.limit ? Number(flags.limit) : undefined,
        }),
        styles: findStyles(library, flags.query).slice(0, flags.limit ? Number(flags.limit) : 8),
      };
    } else if (command === 'compose') {
      if (!flags.recipe || !flags.target || !flags.input) usageError('compose requires --recipe <id>, --target <image|ui|game-art>, and --input <context.json>');
      if (flags.style && flags.preset) usageError('compose accepts either --style <evidence-backed-style> or --preset <semantic-preset>, not both');
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge));
      let styleRecipe = null;
      if (flags.style) {
        const inspection = inspectStyle(library, flags.style);
        if (!inspection.valid) usageError(`style is invalid: ${inspection.errors.join('; ')}`);
        const fileKey = flags.target === 'image' ? 'imagePromptRecipe' : flags.target === 'ui' ? 'uiPromptRecipe' : 'gamePromptRecipe';
        if (!inspection.files[fileKey]) usageError(`style ${inspection.metadata.id} has no ${flags.target} prompt adapter`);
        styleRecipe = readJson(path.join(inspection.styleRoot, inspection.files[fileKey]), `${flags.target} style prompt recipe`);
      } else if (flags.preset) {
        styleRecipe = compileVisualStylePreset(resolveVisualStylePreset(knowledge.presets, flags.preset), flags.target);
      }
      const composition = composeVisualRecipe({
        recipeId: flags.recipe,
        target: flags.target,
        context: readJson(path.resolve(flags.input), 'visual composition input'),
        taxonomy: knowledge.taxonomy,
        recipes: knowledge.recipes,
        styleRecipe,
      });
      result = flags.out
        ? writeVisualComposition({ composition, output: path.resolve(flags.out), apply: Boolean(flags.apply) })
        : { status: 'composed', composition, rendered: renderVisualComposition(composition) };
    } else if (command === 'preset-list') {
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge), { includeCorpus: false });
      result = { status: 'ok', knowledge: knowledge.root, presets: listVisualStylePresets(knowledge.presets, { target: flags.target }) };
    } else if (command === 'preset-find') {
      if (!flags.query) usageError('preset-find requires --query <name-style-or-use-case>');
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge), { includeCorpus: false });
      result = { status: 'ok', knowledge: knowledge.root, query: flags.query, presets: findVisualStylePresets(knowledge.presets, flags.query, { target: flags.target, limit: flags.limit ? Number(flags.limit) : undefined }) };
    } else if (command === 'preset-show') {
      if (!flags.preset) usageError('preset-show requires --preset <id-or-name>');
      const knowledge = loadVisualKnowledge(path.resolve(flags.knowledge ?? defaultKnowledge), { includeCorpus: false });
      const preset = resolveVisualStylePreset(knowledge.presets, flags.preset);
      result = { status: 'ok', knowledge: knowledge.root, preset, digest: visualStylePresetDigest(preset), compiled: flags.target ? compileVisualStylePreset(preset, flags.target) : undefined };
    } else if (command === 'catalog') {
      result = rebuildCatalog(library, { apply: Boolean(flags.apply) });
    } else if (command === 'build') {
      if (!flags.style) usageError('build requires --style <id-or-path>');
      result = buildStylePack({ styleRoot: resolveStyle(library, flags.style), apply: Boolean(flags.apply) });
    } else if (command === 'absorb') {
      const source = array(flags.source);
      const id = flags.id;
      if (source.length > 1 || (!source.length && !flags.evidence) || !id) usageError('absorb requires --source <repo> and/or --evidence <bundle.json>, plus --id <kebab-case>');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) usageError('--id must be kebab-case');
      const report = inspectAbsorptionSource(source[0], {
        sourceLabel: flags['source-label'],
        sourceUrl: flags['source-url'],
        revision: flags.revision,
        rightsMode: flags['rights-mode'],
        evidenceBundle: flags.evidence ? loadDesignEvidenceBundle(path.resolve(flags.evidence)) : undefined,
      });
      const output = path.resolve(flags.out ?? path.join(process.cwd(), '.design-style-absorb', id));
      result = { status: flags.apply ? 'absorbed' : 'planned', id, output, report };
      if (flags.apply) {
        if (fs.existsSync(output) && fs.readdirSync(output).length > 0) usageError(`output directory is not empty: ${output}`);
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'absorption-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
        fs.writeFileSync(path.join(output, 'SYNTHESIS.md'), renderAbsorptionSynthesis(report, id), 'utf8');
      }
    } else if (command === 'absorb-image') {
      const sources = array(flags.source);
      const id = flags.id;
      if (sources.length === 0 || !id) usageError('absorb-image requires --source <file-or-directory> (repeatable) and --id <kebab-case>');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) usageError('--id must be kebab-case');
      const report = inspectImageStyleSources(sources, {
        sourceLabel: flags['source-label'], sourceUrl: flags['source-url'], revision: flags.revision, rightsMode: flags['rights-mode'],
      });
      const output = path.resolve(flags.out ?? path.join(process.cwd(), '.design-style-image-absorb', id));
      result = { status: flags.apply ? 'absorbed' : 'planned', id, output, report };
      if (flags.apply) {
        if (fs.existsSync(output) && fs.readdirSync(output).length > 0) usageError(`output directory is not empty: ${output}`);
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'image-source-manifest.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
        fs.writeFileSync(path.join(output, 'ANALYSIS.md'), renderImageAnalysisChecklist(report, id), 'utf8');
      }
    } else if (command === 'prepare-image') {
      if (!flags.manifest || !flags.id || !flags.name || !flags.description) usageError('prepare-image requires --manifest <private-intake.json>, --id, --name, and --description');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(flags.id)) usageError('--id must be kebab-case');
      const output = path.resolve(flags.out ?? path.join(process.cwd(), '.design-style-image-workspace', flags.id));
      result = writePreparedImageStyleWorkspace({
        intake: readJson(path.resolve(flags.manifest), 'private image intake manifest'),
        style: { id: flags.id, name: flags.name, description: flags.description },
        workspace: output,
        apply: Boolean(flags.apply),
      });
    } else if (command === 'synthesize-image') {
      if (!flags.workspace) usageError('synthesize-image requires --workspace <prepared-image-style-workspace>');
      result = synthesizeImageStyleWorkspace({ workspace: path.resolve(flags.workspace), apply: Boolean(flags.apply) });
    } else if (command === 'attach-image') {
      if (!flags.workspace || !flags.style) usageError('attach-image requires --workspace <synthesized-workspace> and --style <id-name-or-path>');
      result = attachImageStyleWorkspace({
        workspace: path.resolve(flags.workspace),
        styleRoot: resolveStyle(library, flags.style),
        apply: Boolean(flags.apply),
      });
    } else if (command === 'extract') {
      const sources = array(flags.source);
      const id = flags.id;
      if (sources.length === 0 || !id) usageError('extract requires --source <repo> (repeatable) and --id <kebab-case>');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) usageError('--id must be kebab-case');
      const evidence = extractStyleEvidence(sources, { exclude: array(flags.exclude) });
      const output = path.resolve(flags.out ?? path.join(process.cwd(), '.design-style-extract', id));
      result = { status: flags.apply ? 'extracted' : 'planned', id, output, evidence };
      if (flags.apply) {
        if (fs.existsSync(output) && fs.readdirSync(output).length > 0) usageError(`output directory is not empty: ${output}`);
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
        fs.writeFileSync(path.join(output, 'STYLE-DRAFT.md'), renderStyleDraft({ id, name: flags.name ?? id, evidence }), 'utf8');
      }
    } else if (command === 'list') {
      result = { status: 'ok', library, styles: listStyles(library) };
    } else if (command === 'find') {
      if (!flags.query) usageError('find requires --query <name-tag-or-use-case>');
      result = { status: 'ok', library, query: flags.query, styles: findStyles(library, flags.query) };
    } else if (command === 'show') {
      if (!flags.style) usageError('show requires --style <id-name-or-path>');
      const inspection = inspectStyle(library, flags.style);
      result = { status: inspection.valid ? 'valid' : 'invalid', ...inspection };
    } else if (command === 'validate') {
      if (!flags.style) usageError('validate requires --style <id-or-path>');
      const styleRoot = resolveStyle(library, flags.style);
      const validation = validateStyle(styleRoot, { expectedId: looksLikePath(flags.style) ? undefined : flags.style });
      result = { status: validation.valid ? 'valid' : 'invalid', styleRoot, ...validation };
    } else if (command === 'publish') {
      if (!flags.source) usageError('publish requires --source <reviewed-style-directory>');
      result = publishStyle({ sourceRoot: path.resolve(flags.source), libraryRoot: library, apply: Boolean(flags.apply) });
    } else if (command === 'apply') {
      if (!flags.style || !flags.repo) usageError('apply requires --style <id-or-path> and --repo <target>');
      result = applyStyle({ styleRoot: resolveStyle(library, flags.style), targetRoot: path.resolve(flags.repo), apply: Boolean(flags.apply) });
    } else {
      usageError('command must be knowledge, absorb-corpus, recommend, compose, preset-list, preset-find, preset-show, absorb, absorb-image, prepare-image, synthesize-image, attach-image, build, catalog, extract, list, find, show, validate, publish, or apply');
    }

    print(result, Boolean(flags.json));
    if (result.status === 'invalid' || result.status === 'conflict') process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`[design-style-library] ${error.message}\n`);
    process.exitCode = 1;
  }
}

function parse(argv) {
  const command = argv[0];
  const flags = {};
  for (let index = 1; index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith('--')) usageError(`unexpected argument: ${arg}`);
    const key = arg.slice(2);
    if (key === 'apply' || key === 'json') {
      flags[key] = true;
      continue;
    }
    const value = argv[++index];
    if (!value || value.startsWith('--')) usageError(`missing value for --${key}`);
    flags[key] = (key === 'source' || key === 'exclude') && flags[key] ? [...array(flags[key]), value] : value;
  }
  return { command, flags };
}

function array(value) {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function looksLikePath(value) {
  return path.isAbsolute(value) || value.includes('/') || value.includes('\\');
}

function print(result, json) {
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }
  process.stdout.write(`[design-style-library] ${result.status}\n`);
  if (result.id) process.stdout.write(`  style: ${result.id}\n`);
  if (result.output) process.stdout.write(`  output: ${result.output}\n`);
  if (result.styles) for (const style of result.styles) process.stdout.write(`  ${style.id}@${style.version} — ${style.name}\n`);
  if (result.presets) for (const preset of result.presets) process.stdout.write(`  ${preset.id} — ${preset.labels.en} / ${preset.labels.zh}\n`);
  if (result.errors) for (const error of result.errors) process.stdout.write(`  error: ${error}\n`);
  if (result.conflicts) for (const conflict of result.conflicts) process.stdout.write(`  conflict: ${conflict}\n`);
}

function usageError(message) {
  throw new Error(`${message}\nUsage: design-style-library.mjs <knowledge|absorb-corpus|recommend|compose|preset-list|preset-find|preset-show|absorb|absorb-image|prepare-image|synthesize-image|attach-image|build|catalog|extract|list|find|show|validate|publish|apply> [options]`);
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid ${label}: ${error.message}`);
  }
}

function writeVisualComposition({ composition, output, apply }) {
  const root = path.resolve(output);
  const files = {
    'composition.json': `${JSON.stringify(composition, null, 2)}\n`,
    'prompt.md': renderVisualComposition(composition),
  };
  const outputs = Object.fromEntries(Object.entries(files).map(([relative, content]) => [relative, {
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    bytes: Buffer.byteLength(content),
  }]));
  if (!apply) return { status: 'planned', output: root, outputs, composition };
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0) usageError(`composition output directory is not empty: ${root}`);
  fs.mkdirSync(root, { recursive: true });
  for (const [relative, content] of Object.entries(files)) fs.writeFileSync(path.join(root, relative), content, 'utf8');
  return { status: 'written', output: root, outputs, composition };
}
