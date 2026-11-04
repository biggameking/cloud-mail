import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { experienceSourceFiles, validateExperience } from './experience-library.mjs';
import { validateStyle } from './style-library.mjs';

export function buildExperiencePack({ experienceRoot, styleRoot, outputRoot, apply, allowExternalOutput = false }) {
  const root = path.resolve(experienceRoot);
  const destination = path.resolve(outputRoot ?? path.join(root, 'dist'));
  const experience = validateExperience(root, { sourceOnly: true });
  if (!experience.valid) return { status: 'invalid', target: 'experience', ...experience };
  const style = validateStyle(path.resolve(styleRoot));
  if (!style.valid) return { status: 'invalid', target: 'style', ...style };
  if (style.schemaVersion !== 2) return { status: 'invalid', target: 'style', errors: ['Experience Pack preview requires Design Pack v2'] };
  const outputMode = isContained(root, destination) ? 'pack' : 'composition';
  if (outputMode === 'composition' && !allowExternalOutput) throw new Error('Experience Pack build output must stay inside the experience root');

  const metadata = experience.metadata;
  const catalog = readJson(path.join(root, experience.files.catalog));
  const scenarios = experience.scenarios.map((item) => ({
    ...readJson(path.join(root, item.file)),
    file: item.file,
  })).sort((a, b) => a.id.localeCompare(b.id));
  const variables = fs.readFileSync(path.join(path.resolve(styleRoot), style.files.css), 'utf8');
  const css = renderExperienceCss();
  const behaviorDigest = digestExperience(root, experience);
  const designDigest = digestStyle(path.resolve(styleRoot), style);
  const blueprint = buildBlueprint(metadata, catalog, scenarios, behaviorDigest, style.metadata, designDigest);
  const blueprintErrors = validateUiBlueprint(blueprint);
  if (blueprintErrors.length) return { status: 'invalid', target: 'blueprint', errors: blueprintErrors };
  const outputContent = {
    'variables.css': variables,
    'experience.css': css,
    'blueprint.json': `${JSON.stringify(blueprint, null, 2)}\n`,
  };
  for (const scenario of scenarios) outputContent[`scenarios/${scenario.id}.html`] = renderScenario(metadata, catalog, scenario, behaviorDigest, style.metadata);

  const artifactBase = outputMode === 'pack' ? root : destination;
  const artifacts = Object.fromEntries(Object.entries(outputContent).sort(([a], [b]) => a.localeCompare(b)).map(([relative, content]) => [
    slash(path.relative(artifactBase, path.join(destination, relative))), sha256(content),
  ]));
  const sources = Object.fromEntries(experienceSourceFiles(root, experience).map((relative) => [relative, fileHash(path.join(root, relative))]));
  const manifest = {
    schemaVersion: 1,
    generatedBy: 'devrules-experience-pack@1',
    experience: metadata.id,
    experienceVersion: metadata.version,
    outputMode,
    behaviorDigest,
    designStyle: { id: style.metadata.id, version: style.metadata.version, digest: designDigest },
    sources,
    artifacts,
  };
  outputContent['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;

  const outputs = Object.fromEntries(Object.entries(outputContent).sort(([a], [b]) => a.localeCompare(b)).map(([relative, content]) => [relative, {
    path: slash(path.relative(artifactBase, path.join(destination, relative))), hash: sha256(content), bytes: Buffer.byteLength(content),
  }]));
  if (!apply) return { status: 'planned', id: metadata.id, style: style.metadata.id, destination, behaviorDigest, outputs, manifest };
  const expectedFiles = new Set(Object.keys(outputContent).map((relative) => slash(relative)));
  if (outputMode === 'composition' && fs.existsSync(destination)) {
    const existing = listFiles(destination);
    const unexpected = existing.filter((relative) => !expectedFiles.has(relative));
    const conflicts = existing.filter((relative) => expectedFiles.has(relative) && fs.readFileSync(path.join(destination, relative), 'utf8') !== outputContent[relative]);
    if (unexpected.length || conflicts.length) return { status: 'conflict', id: metadata.id, destination, conflicts, unexpected };
  }
  for (const [relative, content] of Object.entries(outputContent)) {
    const target = path.join(destination, relative);
    if (!isContained(destination, target)) throw new Error(`generated output escapes destination: ${relative}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    atomicWrite(target, content);
  }
  return { status: 'built', id: metadata.id, style: style.metadata.id, destination, behaviorDigest, outputs, manifest };
}

export function validateUiBlueprint(blueprint) {
  const errors = [];
  if (!blueprint || blueprint.schemaVersion !== 1 || blueprint.format !== 'devrules-ui-blueprint') errors.push('UI Blueprint must use schemaVersion 1 and devrules-ui-blueprint format');
  if (!blueprint?.experience?.id || !blueprint.experience.version || !blueprint.experience.behaviorDigest) errors.push('UI Blueprint requires experience identity, version, and behavior digest');
  if (!blueprint?.designStyle?.id || !blueprint.designStyle.version || !blueprint.designStyle.digest) errors.push('UI Blueprint requires Design Pack identity, version, and digest');
  if (!blueprint?.surfaceContract?.entrySurface || !Array.isArray(blueprint.surfaceContract.surfaces) || !blueprint.surfaceContract.surfaces.length) errors.push('UI Blueprint requires a Surface Contract');
  if (!Array.isArray(blueprint?.stateModel?.states) || !Array.isArray(blueprint?.stateModel?.transitions)) errors.push('UI Blueprint requires states and transitions');
  if (!Array.isArray(blueprint?.componentCatalog?.components) || !Array.isArray(blueprint?.componentCatalog?.actions) || !Array.isArray(blueprint?.componentCatalog?.renderers)) errors.push('UI Blueprint requires component, action, and renderer catalogs');
  if (!Array.isArray(blueprint?.scenarios) || !blueprint.scenarios.length) errors.push('UI Blueprint requires scenarios');
  if (!Array.isArray(blueprint?.evidenceRequirements) || !['visual', 'interaction', 'accessibility', 'state-coverage', 'rights'].every((item) => blueprint.evidenceRequirements.includes(item))) errors.push('UI Blueprint requires independent evidence categories');
  return errors;
}

function buildBlueprint(metadata, catalog, scenarios, behaviorDigest, style, designDigest) {
  return {
    schemaVersion: 1,
    format: 'devrules-ui-blueprint',
    experience: { id: metadata.id, version: metadata.version, layout: metadata.layout, behaviorDigest },
    designStyle: { id: style.id, version: style.version, digest: designDigest },
    platforms: metadata.platforms,
    surfaceContract: metadata.surfaceContract,
    stateModel: metadata.stateModel,
    componentCatalog: {
      components: catalog.components.map((item) => item.id),
      actions: catalog.actions.map((item) => ({ id: item.id, risk: item.risk, confirmation: item.confirmation })),
      renderers: catalog.renderers.map((item) => ({ id: item.id, accepts: item.accepts })),
    },
    scenarios: scenarios.map((item) => ({ id: item.id, kind: item.kind, surface: item.surface, reducedMotion: item.reducedMotion })),
    evidenceRequirements: ['visual', 'interaction', 'accessibility', 'state-coverage', 'rights'],
  };
}

function renderScenario(metadata, catalog, scenario, behaviorDigest, style) {
  const finalState = scenario.steps.at(-1).state;
  const surface = metadata.surfaceContract.surfaces.find((item) => item.id === scenario.surface);
  const nav = metadata.surfaceContract.surfaces.map((item) => `<li${item.id === scenario.surface ? ' aria-current="page"' : ''}><span>${escapeHtml(item.role)}</span><small>${escapeHtml(item.id)}</small></li>`).join('');
  const timeline = scenario.steps.map((step, index) => `<li data-state="${escapeAttribute(step.state)}"${index === scenario.steps.length - 1 ? ' aria-current="step"' : ''}>
          <span class="step-index">${String(index + 1).padStart(2, '0')}</span>
          <div><strong>${escapeHtml(step.statusText)}</strong><small>${escapeHtml(step.actor)} · ${escapeHtml(step.state)}</small></div>
          <span class="state-mark" aria-hidden="true"></span>
        </li>`).join('\n');
  const finalStep = scenario.steps.at(-1);
  const components = catalog.components.slice(0, 4).map((item) => `<span class="catalog-chip">${escapeHtml(item.id)}</span>`).join('');
  const layoutBody = renderLayout(metadata.layout, scenario, finalStep, catalog);
  return `<!doctype html>
<html lang="en" data-reduced-motion="${scenario.reducedMotion ? 'true' : 'false'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(scenario.title)} — ${escapeHtml(metadata.name)}</title>
  <link rel="stylesheet" href="../variables.css">
  <link rel="stylesheet" href="../experience.css">
</head>
<body>
  <a class="skip-link" href="#scenario-main">Skip to scenario</a>
  <main id="scenario-main" class="experience-shell layout-${escapeAttribute(metadata.layout)}" data-experience="${escapeAttribute(metadata.id)}" data-state="${escapeAttribute(finalState)}" data-behavior-digest="${escapeAttribute(behaviorDigest)}">
    <header class="topbar">
      <div><p class="eyebrow">${scenario.synthetic ? 'Synthetic acceptance fixture' : 'Product evidence'}</p><h1>${escapeHtml(metadata.name)}</h1></div>
      <div class="topbar-meta"><span class="status-pill">${escapeHtml(finalState)}</span><span>${escapeHtml(style.name)}</span></div>
    </header>
    <div class="workspace-grid">
      <nav class="rail" aria-label="Experience surfaces"><p class="rail-label">Surfaces</p><ul>${nav}</ul><div class="catalog-list" aria-label="Allowed components">${components}</div></nav>
      <section class="work-area" aria-labelledby="scenario-title">
        <div class="scenario-heading"><div><p class="eyebrow">${escapeHtml(scenario.kind)}</p><h2 id="scenario-title">${escapeHtml(scenario.title)}</h2><p>${escapeHtml(surface.role)} · ${scenario.viewport.width} × ${scenario.viewport.height}</p></div><span class="motion-label">${scenario.reducedMotion ? 'Reduced motion' : 'Standard motion'}</span></div>
        ${layoutBody}
      </section>
      <aside class="timeline-panel" aria-label="State timeline"><div class="panel-heading"><p class="eyebrow">Run trace</p><h2>Observable states</h2></div><ol class="timeline" aria-live="polite">${timeline}</ol></aside>
    </div>
  </main>
</body>
</html>
`;
}

function renderLayout(layout, scenario, finalStep, catalog) {
  const action = finalStep.action ? catalog.actions.find((item) => item.id === finalStep.action) : null;
  const renderer = finalStep.renderer ? catalog.renderers.find((item) => item.id === finalStep.renderer) : null;
  const approval = action ? `<section class="focus-card approval-card"><p class="eyebrow">Decision required</p><h3>${escapeHtml(action.id)}</h3><p>Risk: ${escapeHtml(action.risk)} · confirmation: ${escapeHtml(action.confirmation)}</p><div class="button-row"><button type="button" disabled>Confirm</button><button type="button" class="secondary" disabled>Decline</button></div></section>` : '';
  const artifact = renderer ? `<section class="focus-card artifact-card"><p class="eyebrow">Artifact renderer</p><h3>${escapeHtml(renderer.id)}</h3><p>${escapeHtml(renderer.accepts.join(', '))}</p><div class="artifact-preview"><span></span><span></span><span></span></div></section>` : '';
  const final = `<section class="focus-card state-card"><p class="eyebrow">Current state</p><h3>${escapeHtml(finalStep.state)}</h3><p>${escapeHtml(finalStep.statusText)}</p></section>`;
  if (layout === 'canvas') return `<div class="canvas-layout"><section class="canvas"><div class="canvas-toolbar"><span>Shared canvas</span><span>Selection synced</span></div><div class="canvas-object"><span>01</span><h3>Contextual working surface</h3><p>The copilot reads the selected object without taking over the product.</p></div></section><div class="focus-stack">${final}${approval}${artifact}</div></div>`;
  if (layout === 'queue') return `<div class="queue-layout"><section class="queue-list"><p class="eyebrow">Review queue</p>${scenario.steps.slice(-3).map((step) => `<article><span class="state-mark"></span><div><strong>${escapeHtml(step.statusText)}</strong><small>${escapeHtml(step.state)}</small></div></article>`).join('')}</section><div class="focus-stack">${approval || final}${artifact}</div></div>`;
  if (layout === 'dashboard') return `<div class="dashboard-layout"><section class="metric-grid"><article><span>Allowed components</span><strong>${catalog.components.length}</strong></article><article><span>Guarded actions</span><strong>${catalog.actions.filter((item) => item.confirmation !== 'never').length}</strong></article><article><span>Scenario steps</span><strong>${scenario.steps.length}</strong></article></section><div class="focus-stack">${final}${approval}${artifact}</div></div>`;
  if (layout === 'trace') return `<div class="trace-layout"><section class="browser-frame"><div class="browser-bar"><span></span><span></span><span></span><p>Observable workspace</p></div><div class="comparison"><article><small>Before action</small><div class="screen-placeholder"></div></article><article><small>After action</small><div class="screen-placeholder changed"></div></article></div></section><div class="focus-stack">${artifact || final}${approval}</div></div>`;
  if (layout === 'studio') return `<div class="studio-layout"><section class="stage-board">${['Brief', 'Direction', 'System', 'Artifact', 'Critique', 'Handoff'].map((stage, index) => `<article${index === Math.min(scenario.steps.length - 1, 5) ? ' aria-current="step"' : ''}><span>${String(index + 1).padStart(2, '0')}</span><strong>${stage}</strong></article>`).join('')}</section><div class="focus-stack">${artifact || final}${approval}</div></div>`;
  if (layout === 'narrative') return `<div class="narrative-layout"><section class="chapter-strip" aria-label="Narrative checkpoints">${scenario.steps.slice(0, 5).map((step, index) => `<article${index === Math.min(scenario.steps.length - 1, 4) ? ' aria-current="step"' : ''}><span>${String(index + 1).padStart(2, '0')}</span><div><small>${escapeHtml(step.state)}</small><strong>${escapeHtml(step.statusText)}</strong></div></article>`).join('')}</section><div class="focus-stack">${final}${approval}${artifact}</div></div>`;
  return `<div class="operator-layout"><section class="plan-card"><p class="eyebrow">Execution plan</p><h3>Understand → act → verify</h3><ul><li>Preserve user control</li><li>Expose tool and recovery state</li><li>Bind deliverables to evidence</li></ul></section><div class="focus-stack">${final}${approval}${artifact}</div></div>`;
}

function renderExperienceCss() {
  return `/* AUTO-GENERATED by devrules Experience Pack — DO NOT EDIT. */
* { box-sizing: border-box; }
html { background: var(--color-background); color: var(--color-foreground); font-family: var(--font-body-md-family); }
body { margin: 0; background: var(--color-background); color: var(--color-foreground); }
button { font: inherit; }
.skip-link { position: fixed; left: var(--space-md); top: var(--space-md); z-index: 20; transform: translateY(-180%); padding: var(--space-sm) var(--space-md); background: var(--color-primary); color: var(--color-primary-foreground); border-radius: var(--rounded-md); }
.skip-link:focus { transform: translateY(0); }
.experience-shell { width: min(96rem, calc(100% - var(--space-xl))); margin: var(--space-lg) auto; border: var(--border-thin) solid var(--color-border); border-radius: var(--rounded-lg); background: var(--color-card); box-shadow: var(--elevation-card); overflow: hidden; }
.topbar { display: flex; justify-content: space-between; gap: var(--space-lg); align-items: center; padding: var(--space-lg) var(--space-xl); border-bottom: var(--border-thin) solid var(--color-border); }
.topbar h1, .scenario-heading h2, .panel-heading h2, .focus-card h3, .plan-card h3 { margin: 0; }
.eyebrow, .rail-label { margin: 0 0 var(--space-xs); color: var(--color-accent); font-family: var(--font-label-md-family); font-size: var(--font-label-md-size); font-weight: var(--font-label-md-weight); letter-spacing: var(--font-label-md-letter-spacing); text-transform: uppercase; }
.topbar-meta, .button-row, .catalog-list { display: flex; flex-wrap: wrap; gap: var(--space-sm); align-items: center; }
.status-pill, .motion-label, .catalog-chip { display: inline-flex; padding: var(--space-xs) var(--space-sm); border-radius: var(--rounded-full); background: var(--color-muted); color: var(--color-muted-foreground); font-size: var(--font-label-md-size); }
.status-pill { background: var(--color-accent); color: var(--color-accent-foreground); }
.workspace-grid { display: grid; grid-template-columns: minmax(11rem, .7fr) minmax(24rem, 2.3fr) minmax(17rem, 1fr); min-height: 45rem; }
.rail, .timeline-panel { padding: var(--space-lg); background: var(--color-background); }
.rail { border-right: var(--border-thin) solid var(--color-border); }
.timeline-panel { border-left: var(--border-thin) solid var(--color-border); }
.rail ul, .timeline, .plan-card ul { list-style: none; padding: 0; margin: 0; }
.rail li { display: grid; gap: var(--space-xs); padding: var(--space-md); margin-bottom: var(--space-xs); border-radius: var(--rounded-md); color: var(--color-muted-foreground); }
.rail li[aria-current="page"] { background: var(--color-muted); color: var(--color-foreground); }
.rail small, .timeline small, .queue-list small, .scenario-heading p { color: var(--color-muted-foreground); }
.catalog-list { margin-top: var(--space-xl); }
.work-area { min-width: 0; padding: var(--space-xl); }
.scenario-heading { display: flex; justify-content: space-between; gap: var(--space-lg); align-items: start; margin-bottom: var(--space-xl); }
.operator-layout, .canvas-layout, .queue-layout, .trace-layout, .studio-layout, .dashboard-layout, .narrative-layout { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(15rem, .8fr); gap: var(--space-md); }
.focus-stack { display: grid; align-content: start; gap: var(--space-md); }
.focus-card, .plan-card, .queue-list, .browser-frame, .stage-board, .canvas, .metric-grid article { padding: var(--space-lg); border: var(--border-thin) solid var(--color-border); border-radius: var(--rounded-lg); background: var(--color-background); }
.focus-card p, .plan-card li { color: var(--color-muted-foreground); }
.button-row button { min-height: var(--control-height); padding: 0 var(--space-md); border: 0; border-radius: var(--rounded-md); background: var(--color-primary); color: var(--color-primary-foreground); opacity: .72; }
.button-row .secondary { background: var(--color-secondary); color: var(--color-secondary-foreground); }
.artifact-preview { display: grid; gap: var(--space-xs); padding: var(--space-md); background: var(--color-muted); border-radius: var(--rounded-md); }
.artifact-preview span { display: block; height: .6rem; border-radius: var(--rounded-full); background: var(--color-border); }.artifact-preview span:nth-child(2) { width: 76%; }.artifact-preview span:nth-child(3) { width: 48%; }
.timeline { display: grid; gap: var(--space-xs); margin-top: var(--space-lg); }
.timeline li { display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-sm); align-items: center; padding: var(--space-sm); border-radius: var(--rounded-md); color: var(--color-muted-foreground); }
.timeline li[aria-current="step"] { background: var(--color-muted); color: var(--color-foreground); }
.timeline li div { display: grid; gap: var(--space-xs); }
.step-index { font-variant-numeric: tabular-nums; color: var(--color-muted-foreground); }
.state-mark { width: var(--status-size); height: var(--status-size); border-radius: var(--rounded-full); background: var(--color-accent); }
.plan-card li { padding: var(--space-sm) 0; border-bottom: var(--border-thin) solid var(--color-border); }
.canvas { min-height: 30rem; display: grid; align-content: space-between; background: var(--color-muted); }
.canvas-toolbar, .browser-bar { display: flex; justify-content: space-between; gap: var(--space-sm); color: var(--color-muted-foreground); }
.canvas-object { width: min(25rem, 82%); margin: auto; padding: var(--space-xl); border-radius: var(--rounded-lg); background: var(--color-card); box-shadow: var(--elevation-card); }
.queue-list { display: grid; align-content: start; gap: var(--space-sm); }.queue-list article { display: grid; grid-template-columns: auto 1fr; gap: var(--space-sm); align-items: center; padding: var(--space-md); background: var(--color-muted); border-radius: var(--rounded-md); }.queue-list article div { display: grid; }
.metric-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-md); }.metric-grid article { display: grid; gap: var(--space-sm); }.metric-grid strong { font-size: var(--font-display-size); }
.browser-bar { justify-content: start; align-items: center; border-bottom: var(--border-thin) solid var(--color-border); padding-bottom: var(--space-md); }.browser-bar span { width: var(--status-size); height: var(--status-size); border-radius: var(--rounded-full); background: var(--color-border); }.browser-bar p { margin: 0 auto; }
.comparison { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-md); padding-top: var(--space-md); }.screen-placeholder { min-height: 18rem; margin-top: var(--space-xs); border-radius: var(--rounded-md); background: linear-gradient(135deg, var(--color-muted), var(--color-background)); border: var(--border-thin) solid var(--color-border); }.screen-placeholder.changed { border-color: var(--color-accent); }
.stage-board { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-sm); }.stage-board article { display: grid; gap: var(--space-sm); padding: var(--space-md); border-radius: var(--rounded-md); background: var(--color-muted); }.stage-board article[aria-current="step"] { background: var(--color-accent); color: var(--color-accent-foreground); }
.chapter-strip { display: grid; gap: var(--space-sm); padding-left: var(--space-lg); border-left: var(--border-emphasis) solid var(--color-accent); }.chapter-strip article { display: grid; grid-template-columns: auto 1fr; gap: var(--space-md); padding: var(--space-lg); border-bottom: var(--border-thin) solid var(--color-border); }.chapter-strip article div { display: grid; gap: var(--space-xs); }.chapter-strip article small, .chapter-strip article span { color: var(--color-muted-foreground); }.chapter-strip article[aria-current="step"] { background: var(--color-muted); }
@media (max-width: 70rem) { .workspace-grid { grid-template-columns: 10rem 1fr; }.timeline-panel { grid-column: 1 / -1; border-left: 0; border-top: var(--border-thin) solid var(--color-border); }.timeline { grid-template-columns: repeat(3, 1fr); } }
@media (max-width: 48rem) { .experience-shell { width: calc(100% - var(--space-md)); margin: var(--space-sm) auto; }.topbar, .scenario-heading { align-items: start; flex-direction: column; }.workspace-grid, .operator-layout, .canvas-layout, .queue-layout, .trace-layout, .studio-layout, .dashboard-layout, .narrative-layout { grid-template-columns: 1fr; }.rail { border-right: 0; border-bottom: var(--border-thin) solid var(--color-border); }.rail ul { display: flex; overflow-x: auto; }.rail li { min-width: 10rem; }.timeline { grid-template-columns: 1fr; }.metric-grid, .comparison, .stage-board { grid-template-columns: 1fr; }.chapter-strip { padding-left: var(--space-md); } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { scroll-behavior: auto !important; transition-duration: 0ms !important; animation-duration: 0ms !important; } }
html[data-reduced-motion="true"] *, html[data-reduced-motion="true"] *::before, html[data-reduced-motion="true"] *::after { transition: none !important; animation: none !important; }
`;
}

function digestExperience(root, validation) {
  const hash = crypto.createHash('sha256');
  for (const relative of experienceSourceFiles(root, validation)) {
    hash.update(`${relative}\0`);
    hash.update(fs.readFileSync(path.join(root, relative)));
  }
  return hash.digest('hex');
}

function digestStyle(root, validation) {
  const hash = crypto.createHash('sha256');
  for (const relative of ['style.json', validation.files.design, validation.files.tokens, validation.files.manifest].filter(Boolean).sort()) {
    hash.update(`${relative}\0`);
    hash.update(fs.readFileSync(path.join(root, relative)));
  }
  return hash.digest('hex');
}

function isContained(root, output) {
  const delta = path.relative(root, output);
  return delta !== '..' && !delta.startsWith(`..${path.sep}`) && !path.isAbsolute(delta);
}

function listFiles(root) {
  const output = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) output.push(slash(path.relative(root, full)));
    }
  };
  visit(root);
  return output;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function atomicWrite(file, content) {
  const staging = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(staging, content, 'utf8');
  fs.renameSync(staging, file);
}

function fileHash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function slash(value) {
  return value.split(path.sep).join('/');
}
