#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, 'design-style-library.mjs');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-absorb-'));

try {
  const source = path.join(tempRoot, 'upstream');
  write(path.join(source, 'LICENSE'), 'Synthetic fixture license.\n');
  for (const name of ['alpha', 'beta']) {
    write(path.join(source, name, 'DESIGN.md'), `# ${name}\n`);
    write(path.join(source, name, 'tokens.json'), '{"color":"#123456"}\n');
    write(path.join(source, name, 'variables.css'), ':root { --color-accent: #123456; }\n');
    write(path.join(source, name, 'preview.html'), '<style>.card{color:var(--color-accent)}</style><main>Fixture</main>\n');
  }
  write(path.join(source, 'alpha', 'Theme.swift'), `import SwiftUI
public struct FixtureCard: View {
  public var body: some View { Text("Fixture").font(.body).padding(16).background(.regularMaterial).clipShape(RoundedRectangle(cornerRadius: 16)).shadow(radius: 8).animation(.spring(), value: true) }
}
#Preview { FixtureCard() }
let semanticTheme = Color.cc.primary
`);
  write(path.join(source, 'alpha', 'Aurora.metal'), '[[ stitchable ]] half4 fixtureAurora(float2 position) { return half4(1); }\n');
  write(path.join(source, 'ignored', 'node_modules', 'package.css'), ':root{--leak:red}\n');
  const before = snapshot(source);
  const review = path.join(tempRoot, 'review');
  const absorbArgs = [
    cli, 'absorb', '--source', source, '--source-url', 'https://example.test/design-source?secret=removed',
    '--revision', 'abc12345', '--id', 'fixture-absorbed', '--out', review, '--json',
  ];
  const dryRun = run(absorbArgs, 0);
  const dryJson = JSON.parse(dryRun.stdout);
  assert(dryJson.report.metrics.designDocuments === 2, 'absorb should count design documents');
  assert(dryJson.report.metrics.cssCustomProperties === 2, 'absorb should count CSS custom properties');
  assert(dryJson.report.metrics.uiSourceFiles === 1, 'absorb should inspect native UI source files');
  assert(dryJson.report.metrics.shaderFiles === 1, 'absorb should inspect shader files');
  assert(dryJson.report.metrics.componentDeclarations === 1, 'absorb should detect native component declarations');
  assert(dryJson.report.metrics.previewDeclarations === 1, 'absorb should detect native preview declarations');
  assert(dryJson.report.designSignals.some((item) => item.id === 'semantic-theme'), 'absorb should retain semantic theme evidence');
  assert(dryJson.report.designSignals.some((item) => item.id === 'procedural-effects'), 'absorb should retain shader/effect evidence');
  assert(dryJson.report.frameworks.some((item) => item.id === 'swiftui'), 'absorb should identify SwiftUI');
  assert(dryJson.report.frameworks.some((item) => item.id === 'metal-shaders'), 'absorb should identify Metal shaders');
  assert(dryJson.report.evidenceSurfaces.some((item) => item.path === 'alpha' && item.roles.includes('theme-source') && item.roles.includes('shader-effects')), 'absorb should preserve native evidence surfaces');
  assert(dryJson.report.packageCandidates.length === 2, 'absorb should identify both package candidates');
  assert(dryJson.report.rights.reviewRequired === true, 'license discovery must not bypass rights review');
  assert(!JSON.stringify(dryJson.report).includes(source), 'report leaked an absolute source path');
  assert(!JSON.stringify(dryJson.report).includes('secret=removed'), 'report leaked URL query parameters');
  assert(!fs.existsSync(review), 'absorb dry-run created output');
  assert(snapshot(source) === before, 'absorb dry-run mutated source');

  run([...absorbArgs, '--apply'], 0);
  assert(fs.existsSync(path.join(review, 'absorption-report.json')), 'absorb apply did not write report');
  assert(fs.existsSync(path.join(review, 'SYNTHESIS.md')), 'absorb apply did not write synthesis checklist');
  assert(fs.readFileSync(path.join(review, 'SYNTHESIS.md'), 'utf8').includes('ownership: shared'), 'absorb synthesis omitted managed Markdown ownership');
  assert(fs.readdirSync(review).sort().join(',') === 'SYNTHESIS.md,absorption-report.json', 'absorb copied unexpected source files');
  assert(snapshot(source) === before, 'absorb apply mutated source');
  run([...absorbArgs, '--apply'], 1);

  const pack = path.join(tempRoot, 'fixture-pack');
  writeV2Pack(pack);
  const buildArgs = [cli, 'build', '--style', pack, '--json'];
  const plannedBuild = JSON.parse(run(buildArgs, 0).stdout);
  assert(!JSON.stringify(plannedBuild.manifest).includes('generatedAt'), 'v2 manifest contains a wall-clock timestamp');
  assert(!fs.existsSync(path.join(pack, 'dist')), 'v2 build dry-run wrote generated output');
  run([...buildArgs, '--apply'], 0);
  assert(fs.readFileSync(path.join(pack, 'dist', 'preview-dark.html'), 'utf8').includes('<html lang="en" class="dark">'), 'v2 build omitted the dark preview token scope');
  const firstBuild = snapshot(path.join(pack, 'dist'));
  run([...buildArgs, '--apply'], 0);
  assert(snapshot(path.join(pack, 'dist')) === firstBuild, 'v2 build is not byte-deterministic');
  run([cli, 'validate', '--style', pack, '--json'], 0);
  fs.appendFileSync(path.join(pack, 'dist', 'preview.css'), '\n/* stale */\n');
  run([cli, 'validate', '--style', pack, '--json'], 1);
  run([...buildArgs, '--apply'], 0);
  run([cli, 'validate', '--style', pack, '--json'], 0);

  const library = path.join(tempRoot, 'library');
  const publishArgs = [cli, 'publish', '--source', pack, '--library', library, '--json'];
  run(publishArgs, 0);
  assert(!fs.existsSync(library), 'v2 publish dry-run wrote library');
  run([...publishArgs, '--apply'], 0);
  assert(!fs.existsSync(path.join(library, 'fixture-pack', 'PRIVATE-NOTE.txt')), 'publisher copied an undeclared file');
  const catalog = JSON.parse(fs.readFileSync(path.join(library, 'catalog.json'), 'utf8'));
  assert(catalog.schemaVersion === 2, 'catalog was not upgraded to schema 2');
  assert(catalog.styles[0].tokenFormat === 'dtcg-2025.10', 'catalog omitted v2 token format');
  assert(catalog.styles[0].rightsMode === 'original', 'catalog omitted v2 rights mode');

  const target = path.join(tempRoot, 'target');
  fs.mkdirSync(target, { recursive: true });
  const applyArgs = [cli, 'apply', '--style', path.join(library, 'fixture-pack'), '--repo', target, '--json'];
  run([...applyArgs, '--apply'], 0);
  assert(fs.existsSync(path.join(target, 'design.tokens.json')), 'v2 apply omitted DTCG tokens');
  run([...applyArgs, '--apply'], 0);
  fs.appendFileSync(path.join(target, 'design.tokens.json'), '\n');
  run([...applyArgs, '--apply'], 1);

  process.stdout.write('[design-absorb-selftest] OK — read-only intake, rights gate, v2 validation, whitelisted publication, catalog, apply, idempotence, and conflict protection passed\n');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

function writeV2Pack(root) {
  write(path.join(root, 'style.json'), JSON.stringify({
    schemaVersion: 2,
    format: 'devrules-design-pack',
    tokenFormat: 'dtcg-2025.10',
    id: 'fixture-pack',
    name: 'Fixture Pack',
    version: '2.0.0',
    status: 'published',
    description: 'Synthetic Design Pack v2 fixture.',
    tags: ['fixture'],
    suitableFor: ['selftests'],
    notFor: ['production'],
    rights: { mode: 'original', assetPolicy: 'no-external-assets' },
    sources: [{ name: 'selftest', revision: 'fixture-v1' }],
    files: {
      design: 'DESIGN.md', tokens: 'design.tokens.json', evidence: 'evidence.json', application: 'application.md',
      previewRecipe: 'preview/recipe.json', css: 'dist/variables.css', resolvedTokens: 'dist/resolved.tokens.json',
      previewCss: 'dist/preview.css', preview: 'dist/preview.html', previewDark: 'dist/preview-dark.html', manifest: 'dist/manifest.json',
    },
  }, null, 2) + '\n');
  write(path.join(root, 'DESIGN.md'), `---
ownership: shared
version: 2.0.0
name: Fixture Pack
description: Synthetic fixture
tokenSource: design.tokens.json
---

# Fixture Pack

## Overview
Fixture overview.

## Colors
Use semantic colors.

## Typography
Use semantic typography.

## Components
Use semantic components.

## Do's and Don'ts
Do test. Don't ship.
`);
  const dimension = (value, unit = 'px') => ({ $type: 'dimension', $value: { value, unit } });
  const color = (components) => ({ $type: 'color', $value: { colorSpace: 'srgb', components } });
  const typography = (size, weight, lineHeight, family = ['Arial', 'sans-serif']) => ({
    $type: 'typography',
    $value: { fontFamily: family, fontSize: { value: size, unit: 'px' }, fontWeight: weight, lineHeight },
  });
  write(path.join(root, 'design.tokens.json'), JSON.stringify({
    colors: {
      background: color([1, 1, 1]), foreground: color([0.08, 0.09, 0.11]), card: color([0.98, 0.98, 0.98]),
      'card-foreground': { $type: 'color', $value: '{colors.foreground}' }, primary: color([0.1, 0.2, 0.7]),
      'primary-foreground': color([1, 1, 1]), secondary: color([0.9, 0.92, 0.96]),
      'secondary-foreground': { $type: 'color', $value: '{colors.foreground}' }, muted: color([0.94, 0.94, 0.95]),
      'muted-foreground': color([0.35, 0.37, 0.42]), accent: color([0.9, 0.2, 0.25]),
      'accent-foreground': color([1, 1, 1]), border: color([0.8, 0.82, 0.86]), input: color([0.65, 0.68, 0.74]), ring: color([0.1, 0.2, 0.7]),
    },
    spacing: { none: dimension(0), xs: dimension(4), sm: dimension(8), md: dimension(16), lg: dimension(24), xl: dimension(32), '2xl': dimension(64) },
    rounded: { md: dimension(8), lg: dimension(16), full: dimension(9999) },
    typography: { display: typography(48, 700, 1.05), h2: typography(30, 700, 1.2), h3: typography(20, 700, 1.3), 'body-md': typography(16, 400, 1.6), 'label-md': { ...typography(12, 700, 1.2), $value: { ...typography(12, 700, 1.2).$value, letterSpacing: { value: 1, unit: 'px' } } } },
    layout: { content: dimension(1120), reading: dimension(720), 'hero-min': dimension(520), form: dimension(640), 'feature-columns': { $type: 'string', $value: '2fr 1fr' } },
    border: { thin: dimension(1), focus: dimension(2), emphasis: dimension(4) },
    control: { height: dimension(44) }, swatch: { height: dimension(180) }, progress: { height: dimension(8) }, check: { size: dimension(18) }, status: { size: dimension(10) },
    motion: { fast: { $type: 'duration', $value: { value: 160, unit: 'ms' } }, none: { $type: 'duration', $value: { value: 0, unit: 'ms' } }, ease: { $type: 'cubicBezier', $value: [0.2, 0.8, 0.2, 1] }, lift: dimension(-2) },
    elevation: { card: { $type: 'shadow', $value: { color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.1 }, offsetX: { value: 0, unit: 'px' }, offsetY: { value: 8, unit: 'px' }, blur: { value: 24, unit: 'px' }, spread: { value: 0, unit: 'px' } } } },
  }, null, 2) + '\n');
  write(path.join(root, 'evidence.json'), JSON.stringify({ schemaVersion: 2, sources: [{ name: 'selftest', revision: 'fixture-v1' }] }, null, 2) + '\n');
  write(path.join(root, 'application.md'), '# Application\n\nFixture only.\n');
  write(path.join(root, 'preview', 'recipe.json'), JSON.stringify({ schemaVersion: 1, title: 'Fixture', sections: ['hero'] }, null, 2) + '\n');
  write(path.join(root, 'PRIVATE-NOTE.txt'), 'must not publish\n');
}

function run(args, expectedStatus) {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (result.status !== expectedStatus) {
    throw new Error(`command exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  }
  return result;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function snapshot(root) {
  const rows = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else rows.push(`${path.relative(root, full)}:${fs.readFileSync(full).toString('base64')}`);
    }
  };
  visit(root);
  return rows.join('\n');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
