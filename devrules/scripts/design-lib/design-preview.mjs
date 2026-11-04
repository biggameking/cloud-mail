import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { styleManifestSourceKeys, styleReconstructionEnabled, validateStyle } from './style-library.mjs';
import { renderStylePrompt } from './style-prompts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const syncScript = path.resolve(here, '..', 'design-sync.mjs');
const ALLOWED_SECTIONS = new Set(['hero', 'principles', 'tokens', 'components', 'form', 'article', 'dashboard', 'storyboard']);

export function buildStylePack({ styleRoot, apply }) {
  const root = path.resolve(styleRoot);
  const validation = validateStyle(root, { sourceOnly: true });
  if (!validation.valid) return { status: 'invalid', ...validation };
  if (validation.schemaVersion !== 2) {
    return { status: 'invalid', errors: ['build requires a Design Pack v2 style'], metadata: validation.metadata };
  }

  const metadata = validation.metadata;
  const recipe = readRecipe(path.join(root, validation.files.previewRecipe));
  const temporary = fs.mkdtempSync(path.join(root, '.design-build-'));
  try {
    const sync = spawnSync(process.execPath, [syncScript, '--design', path.join(root, validation.files.design), '--out', temporary, '--format', 'json'], {
      cwd: path.resolve(here, '..', '..'),
      encoding: 'utf8',
      windowsHide: true,
    });
    if (sync.status !== 0) throw new Error(`design-sync failed: ${sync.stderr || sync.stdout}`);

    const variables = fs.readFileSync(path.join(temporary, 'design-tokens.css'), 'utf8');
    const resolvedTokens = fs.readFileSync(path.join(temporary, 'design-tokens.json'), 'utf8');
    const authoredCss = validation.files.previewSource
      ? fs.readFileSync(path.join(root, validation.files.previewSource), 'utf8')
      : '';
    validateAuthoredCss(authoredCss);
    const previewCss = renderPreviewCss(authoredCss);
    const outputContent = {
      css: variables,
      resolvedTokens,
      previewCss,
      preview: renderPreviewHtml(metadata, recipe),
    };
    if (metadata.files.previewDark) {
      outputContent.previewDark = renderPreviewHtml(metadata, recipe, { appearance: 'dark' });
    }
    if (styleReconstructionEnabled(metadata)) {
      const imageRecipe = JSON.parse(fs.readFileSync(path.join(root, validation.files.imagePromptRecipe), 'utf8'));
      const uiRecipe = JSON.parse(fs.readFileSync(path.join(root, validation.files.uiPromptRecipe), 'utf8'));
      outputContent.promptImage = renderStylePrompt(imageRecipe);
      outputContent.promptUi = renderStylePrompt(uiRecipe);
      if (validation.metadata.capabilities.imageStyleReconstruction === 'devrules-style-dna@2') {
        const gameRecipe = JSON.parse(fs.readFileSync(path.join(root, validation.files.gamePromptRecipe), 'utf8'));
        outputContent.promptGame = renderStylePrompt(gameRecipe);
      }
    }
    const manifest = createManifest(root, validation, outputContent);
    outputContent.manifest = JSON.stringify(manifest, null, 2) + '\n';

    const outputs = Object.fromEntries(Object.entries(outputContent).map(([key, content]) => [key, {
      path: metadata.files[key],
      hash: sha256(content),
      bytes: Buffer.byteLength(content),
    }]));
    if (!apply) return { status: 'planned', id: metadata.id, outputs, manifest };

    for (const [key, content] of Object.entries(outputContent)) {
      const target = containedOutput(root, metadata.files[key]);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const staging = `${target}.tmp-${process.pid}`;
      fs.writeFileSync(staging, content, 'utf8');
      fs.renameSync(staging, target);
    }
    return { status: 'built', id: metadata.id, outputs, manifest };
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function readRecipe(file) {
  let recipe;
  try {
    recipe = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid preview recipe: ${error.message}`);
  }
  if (recipe.schemaVersion !== 1 || !recipe.title || !Array.isArray(recipe.sections) || recipe.sections.length === 0) {
    throw new Error('preview recipe requires schemaVersion 1, title, and non-empty sections');
  }
  for (const section of recipe.sections) {
    const type = typeof section === 'string' ? section : section?.type;
    if (!ALLOWED_SECTIONS.has(type)) throw new Error(`unsupported preview section: ${type ?? '<missing>'}`);
    if (type === 'storyboard') {
      if (!Array.isArray(section.frames) || section.frames.length < 2 || section.frames.length > 6) throw new Error('storyboard preview requires 2-6 frames');
      for (const frame of section.frames) {
        if (!frame?.state || !frame?.headline || !frame?.copy) throw new Error('each storyboard frame requires state, headline, and copy');
      }
    }
  }
  return recipe;
}

function renderPreviewHtml(metadata, recipe, { appearance = 'light' } = {}) {
  const sections = recipe.sections.map((section) => {
    const item = typeof section === 'string' ? { type: section } : section;
    return renderSection(item.type, item);
  }).join('\n');
  const darkClass = appearance === 'dark' ? ' class="dark"' : '';
  return `<!doctype html>
<html lang="${escapeAttribute(recipe.language ?? 'en')}"${darkClass}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(recipe.title)} — ${escapeHtml(metadata.name)}</title>
  <link rel="stylesheet" href="./variables.css">
  <link rel="stylesheet" href="./preview.css">
</head>
<body>
  <main class="preview-shell" data-style="${escapeAttribute(metadata.id)}" data-appearance="${escapeAttribute(appearance)}">
${sections}
  </main>
</body>
</html>
`;
}

function renderSection(type, item) {
  const title = escapeHtml(item.title ?? defaultTitle(type));
  if (type === 'hero') return `    <section class="hero preview-section">
      <p class="eyebrow">${escapeHtml(item.eyebrow ?? 'Design system preview')}</p>
      <h1 class="typo-display">${escapeHtml(item.headline ?? 'A clear visual language for useful products.')}</h1>
      <p class="hero-copy typo-body-md">${escapeHtml(item.copy ?? 'Typography, color, rhythm, components, and states rendered from one semantic token source.')}</p>
      <div class="actions"><button class="button primary">Primary action</button><button class="button secondary">Secondary</button></div>
    </section>`;
  if (type === 'principles') return `    <section class="preview-section"><div class="section-heading"><p class="eyebrow">Direction</p><h2 class="typo-h2">${title}</h2></div>
      <div class="card-grid"><article class="card"><span class="index">01</span><h3 class="typo-h3">Purposeful hierarchy</h3><p>Every layer has a job and a clear reading order.</p></article><article class="card"><span class="index">02</span><h3 class="typo-h3">Semantic restraint</h3><p>Reusable roles replace one-off visual values.</p></article><article class="card accent-card"><span class="index">03</span><h3 class="typo-h3">Visible feedback</h3><p>States stay legible, accessible, and consistent.</p></article></div>
    </section>`;
  if (type === 'tokens') return `    <section class="preview-section"><div class="section-heading"><p class="eyebrow">Foundations</p><h2 class="typo-h2">${title}</h2></div>
      <div class="swatches"><div class="swatch primary-swatch"><span>Primary</span></div><div class="swatch accent-swatch"><span>Accent</span></div><div class="swatch muted-swatch"><span>Muted</span></div><div class="swatch foreground-swatch"><span>Ink</span></div></div>
    </section>`;
  if (type === 'components') return `    <section class="preview-section"><div class="section-heading"><p class="eyebrow">Interface</p><h2 class="typo-h2">${title}</h2></div>
      <div class="component-board"><article class="feature-card"><span class="badge">New</span><h3 class="typo-h2">A component with a point of view.</h3><p>Surface, border, radius, type, and action roles all come from the pack.</p><a href="#preview-form">Explore the system <span aria-hidden="true">→</span></a></article><aside class="metric-card"><p class="eyebrow">Completion</p><strong>84%</strong><div class="progress"><span></span></div><p>Four of five system checks are ready.</p></aside></div>
    </section>`;
  if (type === 'form') return `    <section class="preview-section" id="preview-form"><div class="section-heading"><p class="eyebrow">States</p><h2 class="typo-h2">${title}</h2></div>
      <form class="form-card"><label>Email address<input type="email" value="hello@example.com"></label><label>Project type<select><option>Product interface</option></select></label><label class="checkbox"><input type="checkbox" checked> Include accessibility review</label><div class="actions"><button class="button primary" type="button">Create brief</button><button class="button ghost" type="button">Cancel</button></div></form>
    </section>`;
  if (type === 'article') return `    <section class="preview-section article-section"><div class="section-heading"><p class="eyebrow">Reading</p><h2 class="typo-h2">${title}</h2></div><article class="article"><p class="lede">A design system becomes useful when its decisions survive real content, varied density, and imperfect data.</p><p>Templates are executable starting points, not screenshots. They combine intent with semantic constraints so a project can adopt a coherent direction without inheriting another product's identity.</p><blockquote>Consistency is strongest when the reason and the implementation travel together.</blockquote></article></section>`;
  if (type === 'dashboard') return `    <section class="preview-section"><div class="section-heading"><p class="eyebrow">Data surface</p><h2 class="typo-h2">${title}</h2></div><div class="dashboard"><div class="metric"><span>Active projects</span><strong>18</strong><small>+12% this month</small></div><div class="metric"><span>Review coverage</span><strong>96%</strong><small>Across core surfaces</small></div><div class="activity"><span class="status-dot"></span><div><strong>Template review complete</strong><small>Visual and accessibility evidence attached</small></div><time>Now</time></div></div></section>`;
  if (type === 'storyboard') return `    <section class="preview-section storyboard-section" data-preview-mode="inert-storyboard"><div class="section-heading"><p class="eyebrow">Motion language</p><h2 class="typo-h2">${title}</h2><p class="storyboard-note">${escapeHtml(item.copy ?? 'Static checkpoints preserve the intended sequence without requiring animation.')}</p></div><ol class="storyboard">${item.frames.map((frame, index) => `<li class="story-frame" data-state="${escapeAttribute(frame.state)}"><div class="story-frame-visual"><span class="story-index">${String(index + 1).padStart(2, '0')}</span><span class="story-line"></span><span class="story-block"></span></div><div><p class="eyebrow">${escapeHtml(frame.state)}</p><h3 class="typo-h3">${escapeHtml(frame.headline)}</h3><p>${escapeHtml(frame.copy)}</p></div></li>`).join('')}</ol><p class="fallback-note"><strong>Fallback:</strong> ${escapeHtml(item.fallback ?? 'Keep the final legible state and preserve document order when motion is reduced.')}</p></section>`;
  throw new Error(`unsupported preview section: ${type}`);
}

function renderPreviewCss(authoredCss) {
  return `/* AUTO-GENERATED by devrules design preview — DO NOT EDIT. */
* { box-sizing: border-box; }
html { background: var(--color-background); color: var(--color-foreground); font-family: var(--font-body-md-family); }
body { margin: var(--space-none); background: var(--color-background); color: var(--color-foreground); }
button, input, select { font: inherit; }
button, a, input, select { outline-color: var(--color-ring); }
.preview-shell { width: min(var(--layout-content), calc(100% - var(--space-xl))); margin-inline: auto; padding-block: var(--space-2xl); }
.preview-section { padding-block: var(--space-2xl); border-bottom: var(--border-thin) solid var(--color-border); }
.hero { display: grid; gap: var(--space-lg); min-height: var(--layout-hero-min); align-content: center; }
.hero h1 { max-width: var(--layout-reading); margin: var(--space-none); }
.hero-copy, .lede { max-width: var(--layout-reading); color: var(--color-muted-foreground); }
.eyebrow { margin: var(--space-none); color: var(--color-accent); font-family: var(--font-label-md-family); font-size: var(--font-label-md-size); font-weight: var(--font-label-md-weight); line-height: var(--font-label-md-line-height); letter-spacing: var(--font-label-md-letter-spacing); text-transform: uppercase; }
.actions { display: flex; flex-wrap: wrap; gap: var(--space-sm); }
.button { min-height: var(--control-height); padding-inline: var(--space-lg); border: var(--border-thin) solid transparent; border-radius: var(--rounded-md); cursor: pointer; transition: transform var(--motion-fast) var(--motion-ease), background var(--motion-fast) var(--motion-ease); }
.button:hover { transform: translateY(var(--motion-lift)); }
.button:focus-visible, input:focus-visible, select:focus-visible, a:focus-visible { outline: var(--border-focus) solid var(--color-ring); outline-offset: var(--border-focus); }
.primary { background: var(--color-primary); color: var(--color-primary-foreground); }
.secondary { background: var(--color-secondary); color: var(--color-secondary-foreground); border-color: var(--color-border); }
.ghost { background: transparent; color: var(--color-foreground); border-color: var(--color-border); }
.section-heading { display: grid; gap: var(--space-xs); margin-bottom: var(--space-xl); }
.section-heading h2, .card h3, .feature-card h3 { margin: var(--space-none); }
.card-grid, .swatches { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-md); }
.card { padding: var(--space-lg); background: var(--color-card); color: var(--color-card-foreground); border: var(--border-thin) solid var(--color-border); border-radius: var(--rounded-lg); box-shadow: var(--elevation-card); }
.card p, .feature-card p, .metric-card p, .metric small, .activity small { color: var(--color-muted-foreground); }
.accent-card { border-color: var(--color-accent); }
.index, .badge { display: inline-flex; width: fit-content; margin-bottom: var(--space-lg); padding: var(--space-xs) var(--space-sm); border-radius: var(--rounded-full); background: var(--color-muted); color: var(--color-muted-foreground); font-size: var(--font-label-md-size); }
.swatches { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.swatch { display: flex; min-height: var(--swatch-height); align-items: end; padding: var(--space-md); border-radius: var(--rounded-lg); border: var(--border-thin) solid var(--color-border); }
.primary-swatch { background: var(--color-primary); color: var(--color-primary-foreground); }.accent-swatch { background: var(--color-accent); color: var(--color-accent-foreground); }.muted-swatch { background: var(--color-muted); color: var(--color-muted-foreground); }.foreground-swatch { background: var(--color-foreground); color: var(--color-background); }
.component-board { display: grid; grid-template-columns: var(--layout-feature-columns); gap: var(--space-md); }
.feature-card, .metric-card, .form-card, .metric, .activity { padding: var(--space-xl); border: var(--border-thin) solid var(--color-border); border-radius: var(--rounded-lg); background: var(--color-card); box-shadow: var(--elevation-card); }
.feature-card a { color: var(--color-accent); font-weight: var(--font-label-md-weight); }
.metric-card strong, .metric strong { display: block; margin-block: var(--space-sm); font-size: var(--font-display-size); line-height: var(--font-display-line-height); }
.progress { height: var(--progress-height); overflow: hidden; border-radius: var(--rounded-full); background: var(--color-muted); }.progress span { display: block; width: 84%; height: 100%; background: var(--color-accent); }
.form-card { display: grid; gap: var(--space-md); max-width: var(--layout-form); }
.form-card label { display: grid; gap: var(--space-xs); font-family: var(--font-label-md-family); font-weight: var(--font-label-md-weight); }
.form-card input, .form-card select { width: 100%; min-height: var(--control-height); padding-inline: var(--space-md); color: var(--color-foreground); background: var(--color-background); border: var(--border-thin) solid var(--color-input); border-radius: var(--rounded-md); }
.form-card .checkbox { display: flex; grid-template-columns: none; flex-direction: row; align-items: center; }
.form-card .checkbox input { width: var(--check-size); min-height: var(--check-size); accent-color: var(--color-accent); }
.article { max-width: var(--layout-reading); font-size: var(--font-body-md-size); line-height: var(--font-body-md-line-height); }.article blockquote { margin-inline: var(--space-none); padding-left: var(--space-lg); border-left: var(--border-emphasis) solid var(--color-accent); font-family: var(--font-h3-family); font-size: var(--font-h3-size); line-height: var(--font-h3-line-height); }
.dashboard { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-md); }.activity { grid-column: 1 / -1; display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-md); align-items: center; }.activity div { display: grid; }.activity time { color: var(--color-muted-foreground); }.status-dot { width: var(--status-size); height: var(--status-size); border-radius: var(--rounded-full); background: var(--color-accent); }
.storyboard-note, .fallback-note, .story-frame p { color: var(--color-muted-foreground); }.storyboard { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-md); padding: 0; list-style: none; }.story-frame { min-width: 0; padding: var(--space-lg); border: var(--border-thin) solid var(--color-border); border-radius: var(--rounded-lg); background: var(--color-card); }.story-frame h3 { margin-block: var(--space-md) var(--space-xs); }.story-frame-visual { position: relative; display: grid; min-height: var(--swatch-height); align-content: center; overflow: hidden; padding: var(--space-md); border-radius: var(--rounded-md); background: var(--color-muted); }.story-index { position: absolute; top: var(--space-sm); left: var(--space-sm); color: var(--color-muted-foreground); font-family: var(--font-label-md-family); }.story-line { width: 82%; height: var(--border-emphasis); background: var(--color-foreground); }.story-block { width: 48%; height: var(--space-xl); margin-top: var(--space-md); background: var(--color-accent); }.story-frame:nth-child(2) .story-line { width: 58%; filter: opacity(.52); }.story-frame:nth-child(2) .story-block { width: 72%; }.story-frame:nth-child(3) .story-line { width: 36%; filter: opacity(.28); }.story-frame:nth-child(3) .story-block { width: 92%; }.fallback-note { padding-left: var(--space-md); border-left: var(--border-emphasis) solid var(--color-accent); }
@media (max-width: 48rem) { .card-grid, .swatches, .component-board, .dashboard, .storyboard { grid-template-columns: 1fr; }.activity { grid-column: auto; }.preview-shell { width: min(var(--layout-content), calc(100% - var(--space-lg))); } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto; transition-duration: var(--motion-none); animation-duration: var(--motion-none); } }
${authoredCss ? `\n/* Pack-authored preview additions. */\n${authoredCss.trim()}\n` : ''}`;
}

function createManifest(root, validation, outputContent) {
  const sourceKeys = styleManifestSourceKeys(validation.metadata);
  const sources = {};
  for (const key of sourceKeys) {
    const relative = validation.files[key];
    if (!relative) continue;
    sources[relative] = sha256(fs.readFileSync(path.join(root, relative)));
  }
  const artifacts = {};
  for (const [key, content] of Object.entries(outputContent)) {
    artifacts[validation.metadata.files[key]] = sha256(content);
  }
  return {
    schemaVersion: 1,
    generatedBy: 'devrules-design-pack@2',
    style: validation.metadata.id,
    styleVersion: validation.metadata.version,
    tokenFormat: validation.metadata.tokenFormat,
    sources,
    artifacts,
  };
}

function validateAuthoredCss(css) {
  if (!css) return;
  if (/@import\b/i.test(css)) throw new Error('preview source CSS may not use @import');
  if (/url\(\s*['"]?https?:/i.test(css)) throw new Error('preview source CSS may not use remote URLs');
  if (/<\/?style\b/i.test(css)) throw new Error('preview source CSS must contain CSS only');
}

function containedOutput(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) throw new Error('generated output path must be relative');
  const output = path.resolve(root, relative);
  const delta = path.relative(root, output);
  if (delta === '..' || delta.startsWith(`..${path.sep}`)) throw new Error(`generated output escapes style root: ${relative}`);
  return output;
}

function defaultTitle(type) {
  return ({ principles: 'System principles', tokens: 'Semantic palette', components: 'Components in context', form: 'Form and interaction states', article: 'Long-form rhythm', dashboard: 'Operational clarity', storyboard: 'Interaction checkpoints' })[type] ?? 'Preview';
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}
