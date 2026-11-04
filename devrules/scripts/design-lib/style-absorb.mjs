import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { summarizeDesignEvidenceBundle, validateDesignEvidenceBundle } from './design-evidence.mjs';

const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.next', '.nuxt', '.output', '.turbo', '.venv', 'build', 'coverage',
  'dist', 'node_modules', 'out', 'target', 'vendor',
]);
const RELEVANT_EXTENSIONS = new Set([
  '.css', '.dart', '.html', '.htm', '.java', '.js', '.json', '.jsx', '.kt', '.kts',
  '.less', '.md', '.mdx', '.metal', '.mjs', '.sass', '.scss', '.svelte', '.svg',
  '.swift', '.toml', '.ts', '.tsx', '.vue', '.yaml', '.yml',
]);
const UI_SOURCE_EXTENSIONS = new Set([
  '.dart', '.java', '.js', '.jsx', '.kt', '.kts', '.mjs', '.svelte', '.swift', '.ts', '.tsx', '.vue',
]);
const SIGNAL_EXTENSIONS = new Set([
  ...UI_SOURCE_EXTENSIONS, '.css', '.html', '.htm', '.less', '.md', '.mdx', '.metal', '.sass', '.scss',
]);
const SHADER_EXTENSIONS = new Set(['.metal']);
const LICENSE_NAMES = /^(?:licen[cs]e|copying|notice)(?:\.[a-z0-9]+)?$/i;
const MAX_FILES = 10_000;
const MAX_FILE_BYTES = 2_000_000;
const EVIDENCE_SAMPLE_LIMIT = 64;
const SCHEMA_REFERENCE_HOSTS = new Set(['www.w3.org']);
const COMPONENT_DECLARATION = /\b(?:public\s+|internal\s+|private\s+)?struct\s+[A-Z][A-Za-z0-9_]*(?:\s*<[^>{}\n]+>)?\s*:\s*(?:View|Layout|ViewModifier)\b|@Composable\s+(?:public\s+)?fun\s+[A-Z][A-Za-z0-9_]*|\bclass\s+[A-Z][A-Za-z0-9_]*\s+extends\s+(?:React\.)?(?:Component|PureComponent)\b/g;
const PREVIEW_DECLARATION = /#Preview\b|\bPreviewProvider\b|@Preview\b|\bstoriesOf\s*\(|\.stories\.[cm]?[jt]sx?\b/g;
const DESIGN_SIGNALS = [
  signal('semantic-theme', /(?:\b(?:design[-_ ]?tokens?|theme|palette)\b|\b(?:Color|Font|CGFloat)\.cc\b|\bCC(?:Colors|Spacing|Radius|Motion|Typography)\b|var\(\s*--[a-z0-9_-]+)/i),
  signal('typography-system', /(?:\bfont(?:Family|Size|Weight)?\b|\.font\s*\(|\btypography\b|line[-_ ]?height|letter[-_ ]?spacing)/i),
  signal('spacing-and-shape', /(?:\bspacing\b|\.padding\s*\(|corner[-_ ]?radius|\.clipShape\s*\(|border[-_ ]?radius|\.stroke(?:Border)?\s*\()/i),
  signal('surface-and-depth', /(?:\.shadow\s*\(|box-shadow|\.blur\s*\(|backdrop-filter|\bmaterial\b|glass[-_ ]?effect|neumorph|\.overlay\s*[({]|\.background\s*[({])/i),
  signal('motion-system', /(?:\banimation\b|\.transition\s*\(|\bwithAnimation\b|\bspring\s*\(|keyframe|TimelineView|repeatForever|prefers-reduced-motion)/i),
  signal('scroll-choreography', /(?:ScrollTrigger|scrollTimeline|animation-timeline|scroll-linked|useScroll|lenis|locomotive[-_ ]?scroll)/i),
  signal('text-choreography', /(?:SplitText|split[-_ ]?(?:text|type)|per[-_ ]character|text[-_ ]reveal|stagger(?:From|To)?)/i),
  signal('spatial-and-immersive', /(?:\bthree\b|three\.js|WebGL|WebGPU|GLSL|fragmentShader|vertexShader|react[-_ ]three[-_ ]fiber)/i),
  signal('page-transition', /(?:view-transition|page[-_ ]transition|route[-_ ]transition|barba\.|swup\b)/i),
  signal('procedural-effects', /(?:\bShader\b|ShaderLibrary|\.visualEffect\s*\{|\.colorEffect\s*\(|\.layerEffect\s*\(|\.distortionEffect\s*\(|\bCanvas\s*\{|fragment\s+half4|\[\[\s*stitchable\s*\]\])/i),
  signal('component-catalog', /(?:\bstruct\s+[A-Z][A-Za-z0-9_]*(?:\s*<[^>{}\n]+>)?\s*:\s*(?:View|Layout|ViewModifier)\b|@Composable\b|\bReact\.(?:FC|Component)\b|\bWidget\s+build\s*\()/i),
  signal('presentation-and-feedback', /(?:presentationDetents|UISheetPresentationController|\.sheet\s*\(|\btoast\b|\balert\b|\bskeleton\b|\bloading\b|\bdisabled\b|\bfocus(?:ed|State)?\b)/i),
  signal('adaptive-appearance', /(?:colorScheme|userInterfaceStyle|prefers-color-scheme|dark[-_ ]?mode|light[-_ ]?mode|\badaptive\s*\()/i),
  signal('interaction-feedback', /(?:sensoryFeedback|UIImpactFeedbackGenerator|\bhaptics?\b|press(?:ed|Style)|hover|pointerInput)/i),
  signal('accessibility', /(?:accessibility(?:Label|Hint|Value|Hidden|Identifier)?|contentDescription|semantics\s*\{|aria-[a-z-]+)/i),
  signal('preview-fixtures', PREVIEW_DECLARATION),
];
const FRAMEWORK_SIGNALS = [
  framework('swiftui', /\bimport\s+SwiftUI\b/i),
  framework('uikit', /\bimport\s+UIKit\b/i),
  framework('jetpack-compose', /\bimport\s+androidx\.compose\b|@Composable\b/i),
  framework('flutter', /\bimport\s+['"]package:flutter\//i),
  framework('react-native', /\bfrom\s+['"]react-native['"]|\brequire\s*\(\s*['"]react-native['"]/i),
  framework('react', /\bfrom\s+['"]react['"]|\bReact\.(?:FC|Component)\b/i),
  framework('gsap', /\bgsap\.(?:to|from|fromTo|timeline)|\bScrollTrigger\b/i),
  framework('three-js', /\bfrom\s+['"]three['"]|\bTHREE\.[A-Z]|react[-_ ]three[-_ ]fiber/i),
  framework('web-css', /(?:^|\n)\s*(?:@media|:root|\.[a-z][a-z0-9_-]*\s*\{)/i, ['.css', '.less', '.sass', '.scss']),
];

export function inspectAbsorptionSource(sourcePath, options = {}) {
  const evidenceBundle = options.evidenceBundle ?? null;
  if (evidenceBundle) validateDesignEvidenceBundle(evidenceBundle);
  if (!sourcePath && !evidenceBundle) throw new Error('absorption requires a source directory or design evidence bundle');
  const root = sourcePath ? path.resolve(sourcePath) : null;
  if (root && (!fs.existsSync(root) || !fs.statSync(root).isDirectory())) throw new Error(`absorption source is not a directory: ${sourcePath}`);

  const sourceLabel = safeLabel(options.sourceLabel ?? evidenceBundle?.source.label ?? path.basename(root));
  const files = root ? collectRelevantFiles(root) : [];
  const metrics = {
    relevantFiles: files.length,
    designDocuments: 0,
    tokenDocuments: 0,
    cssFiles: 0,
    cssCustomProperties: 0,
    htmlPreviews: 0,
    htmlInlineStyleBlocks: 0,
    htmlScriptBlocks: 0,
    remoteReferences: 0,
    schemaReferences: 0,
    rasterAssets: 0,
    vectorAssets: 0,
    uiSourceFiles: 0,
    shaderFiles: 0,
    componentDeclarations: 0,
    previewDeclarations: 0,
    designSignalCategories: 0,
  };
  const packages = new Map();
  const signalMap = new Map(DESIGN_SIGNALS.map((item) => [item.id, { id: item.id, occurrences: 0, fileCount: 0, files: [] }]));
  const frameworkMap = new Map(FRAMEWORK_SIGNALS.map((item) => [item.id, { id: item.id, occurrences: 0, fileCount: 0, files: [] }]));
  const remoteHosts = new Set();
  const licenseFiles = [];
  const fingerprints = [];

  for (const file of files) {
    const relative = slash(path.relative(root, file));
    const extension = path.extname(file).toLowerCase();
    const name = path.basename(file);
    const stat = fs.statSync(file);
    const content = stat.size <= MAX_FILE_BYTES && isTextExtension(extension)
      ? fs.readFileSync(file, 'utf8')
      : '';
    const signalContent = SIGNAL_EXTENSIONS.has(extension) ? content : '';
    fingerprints.push(`${relative}:${stat.size}:${sha256(content || `${stat.size}`)}`);

    if (LICENSE_NAMES.test(name) && path.dirname(relative) === '.') licenseFiles.push(relative);
    if (/^design(?:[-_.].+)?\.md$/i.test(name)) metrics.designDocuments += 1;
    if (/(?:token|variable|theme)s?\.json$/i.test(name)) metrics.tokenDocuments += 1;
    if (extension === '.css' || extension === '.scss' || extension === '.sass' || extension === '.less') {
      metrics.cssFiles += 1;
      metrics.cssCustomProperties += countMatches(content, /--[a-z0-9_-]+\s*:/gi);
    }
    if (extension === '.html' || extension === '.htm') {
      metrics.htmlPreviews += /(?:preview|demo|index)/i.test(name) ? 1 : 0;
      metrics.htmlInlineStyleBlocks += countMatches(content, /<style\b/gi);
      metrics.htmlScriptBlocks += countMatches(content, /<script\b/gi);
    }
    if (extension === '.svg') metrics.vectorAssets += 1;
    if (/\.(?:avif|gif|jpe?g|png|webp)$/i.test(name)) metrics.rasterAssets += 1;
    if (UI_SOURCE_EXTENSIONS.has(extension)) metrics.uiSourceFiles += 1;
    if (SHADER_EXTENSIONS.has(extension)) metrics.shaderFiles += 1;

    const componentDeclarations = countMatches(signalContent, COMPONENT_DECLARATION);
    const previewDeclarations = countMatches(signalContent, PREVIEW_DECLARATION);
    metrics.componentDeclarations += componentDeclarations;
    metrics.previewDeclarations += previewDeclarations;

    for (const match of content.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?:[/'"\s)>]|$)/gi)) {
      const host = match[1].toLowerCase();
      if (SCHEMA_REFERENCE_HOSTS.has(host)) metrics.schemaReferences += 1;
      else {
        metrics.remoteReferences += 1;
        remoteHosts.add(host);
      }
    }

    const searchable = signalContent ? `${relative}\n${signalContent.slice(0, 400_000)}` : '';
    const matchedSignals = [];
    for (const definition of DESIGN_SIGNALS) {
      const occurrences = countMatches(searchable, new RegExp(definition.pattern.source, 'gi'));
      if (!occurrences) continue;
      const finding = signalMap.get(definition.id);
      finding.occurrences += occurrences;
      finding.fileCount += 1;
      if (finding.files.length < EVIDENCE_SAMPLE_LIMIT) finding.files.push(relative);
      matchedSignals.push(definition.id);
    }
    for (const definition of FRAMEWORK_SIGNALS) {
      if (definition.extensions && !definition.extensions.has(extension)) continue;
      const occurrences = countMatches(signalContent, new RegExp(definition.pattern.source, 'gi'));
      if (!occurrences) continue;
      const finding = frameworkMap.get(definition.id);
      finding.occurrences += occurrences;
      finding.fileCount += 1;
      if (finding.files.length < EVIDENCE_SAMPLE_LIMIT) finding.files.push(relative);
    }
    if (extension === '.metal') {
      const finding = frameworkMap.get('metal-shaders') ?? { id: 'metal-shaders', occurrences: 0, fileCount: 0, files: [] };
      finding.occurrences += 1;
      finding.fileCount += 1;
      if (finding.files.length < EVIDENCE_SAMPLE_LIMIT) finding.files.push(relative);
      frameworkMap.set('metal-shaders', finding);
    }

    const directory = slash(path.dirname(relative));
    const candidate = packages.get(directory) ?? { path: directory, files: new Set(), sourceFiles: 0, sampleFiles: [] };
    if (/^design(?:[-_.].+)?\.md$/i.test(name)) candidate.files.add('design');
    if (/(?:token|variable|theme)s?\.json$/i.test(name)) candidate.files.add('tokens');
    if (/^(?:preview|demo|index)\.html?$/i.test(name)) candidate.files.add('preview');
    if (/^(?:variables|tokens|theme)\.css$/i.test(name)) candidate.files.add('css');
    if (UI_SOURCE_EXTENSIONS.has(extension)) {
      candidate.sourceFiles += 1;
      if (candidate.sampleFiles.length < 8) candidate.sampleFiles.push(relative);
    }
    if (componentDeclarations > 0) candidate.files.add('components');
    if (previewDeclarations > 0) candidate.files.add('preview-source');
    if (SHADER_EXTENSIONS.has(extension)) candidate.files.add('shader-effects');
    if (matchedSignals.includes('semantic-theme')) candidate.files.add('theme-source');
    if (matchedSignals.includes('procedural-effects')) candidate.files.add('visual-effects');
    packages.set(directory, candidate);
  }

  const packageCandidates = [...packages.values()]
    .map((entry) => ({ ...entry, files: [...entry.files].sort(), sampleFiles: [...new Set(entry.sampleFiles)].sort() }))
    .filter((entry) => entry.files.length >= 2)
    .sort((a, b) => a.path.localeCompare(b.path));
  const evidenceSurfaces = [...packages.values()]
    .map((entry) => ({ path: entry.path, roles: [...entry.files].sort(), sourceFiles: entry.sourceFiles, sampleFiles: [...new Set(entry.sampleFiles)].sort() }))
    .filter((entry) => entry.roles.length > 0)
    .sort((a, b) => a.path.localeCompare(b.path));
  const designSignals = [...signalMap.values()]
    .filter((item) => item.occurrences > 0)
    .map((item) => ({ ...item, files: [...new Set(item.files)].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const frameworks = [...frameworkMap.values()]
    .filter((item) => item.occurrences > 0)
    .map((item) => ({ ...item, files: [...new Set(item.files)].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  metrics.designSignalCategories = designSignals.length;
  const dynamicEvidence = evidenceBundle ? summarizeDesignEvidenceBundle(evidenceBundle) : null;

  return {
    schemaVersion: 1,
    generatedBy: 'devrules design-style-library absorb',
    source: {
      label: sourceLabel,
      url: sanitizeUrl(options.sourceUrl ?? evidenceBundle?.source.canonicalUrl),
      revision: sanitizeRevision(options.revision ?? evidenceBundle?.source.revision),
      fingerprint: sha256(fingerprints.length ? fingerprints.sort().join('\n') : `evidence:${dynamicEvidence.receiptRef}`),
    },
    rights: {
      requestedMode: normalizeRightsMode(options.rightsMode ?? evidenceBundle?.source.rightsMode),
      licenseFiles,
      reviewRequired: true,
      conclusion: 'License discovery is evidence only. Human review is required before copying source bytes, assets, trademarks, or brand identity.',
    },
    safety: {
      sourceExecution: false,
      sourceMutation: false,
      symlinksFollowed: false,
      fileLimit: MAX_FILES,
      perFileByteLimit: MAX_FILE_BYTES,
    },
    metrics,
    packageCandidates,
    evidenceSurfaces,
    designSignals,
    frameworks,
    dynamicEvidence,
    remoteHosts: [...remoteHosts].sort(),
    synthesis: {
      mode: 'independent-authorship',
      requiredOutputs: ['style.json', 'DESIGN.md', 'design.tokens.json', 'evidence.json', 'application.md', 'preview/recipe.json'],
      prohibited: ['source asset copying without explicit rights', 'brand impersonation', 'product copy or customer data', 'executing source scripts'],
    },
  };
}

export function renderAbsorptionSynthesis(report, id) {
  const candidates = report.packageCandidates
    .map((entry) => `- \`${entry.path}\`: ${entry.files.join(', ')}`)
    .join('\n');
  const signals = report.designSignals
    .map((entry) => `- \`${entry.id}\`: ${entry.occurrences} signal(s) across ${entry.fileCount} evidence file(s)`)
    .join('\n');
  const frameworks = report.frameworks.map((entry) => `\`${entry.id}\``).join(', ');
  const dynamic = report.dynamicEvidence
    ? `- Observations: ${report.dynamicEvidence.observationCount}\n- State steps: ${report.dynamicEvidence.sequenceStepCount}\n- Triggers: ${Object.keys(report.dynamicEvidence.triggers).join(', ')}\n- Motion properties: ${Object.keys(report.dynamicEvidence.motionProperties).join(', ') || 'none'}\n- Reduced-motion and narrow fallbacks: required for every observation`
    : '- No browser-observation bundle supplied.';
  return `---\n` +
    `description: Clean-room design absorption synthesis for ${id}.\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: advisory\n` +
    `decision_owner: devrules\n` +
    `side_effects: none\n` +
    `---\n\n` +
    `# Design source synthesis: ${id}\n\n` +
    `- Source label: \`${report.source.label}\`\n` +
    `- Source revision: \`${report.source.revision ?? 'not-recorded'}\`\n` +
    `- Rights mode: \`${report.rights.requestedMode}\` (review required)\n` +
    `- Generation mode: independent authorship; this intake copied no source files or assets.\n\n` +
    `## Intake summary\n\n` +
    `- Relevant files: ${report.metrics.relevantFiles}\n` +
    `- Design documents: ${report.metrics.designDocuments}\n` +
    `- Token documents: ${report.metrics.tokenDocuments}\n` +
    `- CSS custom property declarations: ${report.metrics.cssCustomProperties}\n` +
    `- HTML previews: ${report.metrics.htmlPreviews}\n` +
    `- Native/UI source files: ${report.metrics.uiSourceFiles}\n` +
    `- Shader files: ${report.metrics.shaderFiles}\n` +
    `- Component declarations: ${report.metrics.componentDeclarations}\n` +
    `- Preview declarations: ${report.metrics.previewDeclarations}\n` +
    `- Remote references: ${report.metrics.remoteReferences}\n\n` +
    `## Framework evidence\n\n${frameworks || '- No framework signals found.'}\n\n` +
    `## Design signals\n\n${signals || '- No design-system signals found.'}\n\n` +
    `## Dynamic observation evidence\n\n${dynamic}\n\n` +
    `## Candidate packages\n\n${candidates || '- No mechanically complete package candidates found.'}\n\n` +
    `## Required synthesis decisions\n\n` +
    `- [ ] Record exact source URL and immutable revision in evidence.json.\n` +
    `- [ ] Complete a license, trademark, asset, font, and privacy review.\n` +
    `- [ ] Separate portable visual principles from brand identity and implementation accidents.\n` +
    `- [ ] Author original semantic DTCG tokens and a complete DESIGN.md contract.\n` +
    `- [ ] Build an offline deterministic preview using representative product fixtures.\n` +
    `- [ ] Validate, visually review, then publish through the style-library lifecycle.\n`;
}

function signal(id, pattern) {
  return { id, pattern };
}

function framework(id, pattern, extensions = null) {
  return { id, pattern, extensions: extensions ? new Set(extensions) : null };
}

function collectRelevantFiles(root) {
  const output = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name)) visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (!RELEVANT_EXTENSIONS.has(extension) && !LICENSE_NAMES.test(entry.name) && !/\.(?:avif|gif|jpe?g|png|webp)$/i.test(entry.name)) continue;
      output.push(full);
      if (output.length > MAX_FILES) throw new Error(`absorption source exceeds ${MAX_FILES} relevant files`);
    }
  };
  visit(root);
  return output;
}

function normalizeRightsMode(value = 'reference-only') {
  const modes = new Set(['reference-only', 'licensed-reuse', 'original']);
  if (!modes.has(value)) throw new Error(`unsupported rights mode: ${value}`);
  return value;
}

function sanitizeUrl(value) {
  if (!value) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('source URL must be a valid http(s) URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('source URL must use http or https');
  parsed.username = '';
  parsed.password = '';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

function sanitizeRevision(value) {
  if (!value) return null;
  if (!/^[A-Za-z0-9._/-]{4,128}$/.test(value)) throw new Error('revision contains unsupported characters');
  return value;
}

function safeLabel(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'source';
}

function isTextExtension(extension) {
  return RELEVANT_EXTENSIONS.has(extension);
}

function countMatches(content, pattern) {
  return [...content.matchAll(pattern)].length;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function slash(value) {
  return value.split(path.sep).join('/');
}
