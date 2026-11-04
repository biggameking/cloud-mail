#!/usr/bin/env node
// devrules design subsystem self-test.
//
// Read-only: run from .selftest so design.config.json resolves like a real project.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { templateRoot, fixtureRoot, scripts, run, parseJsonOutput, hasRule, oneLine, assert } from './design-test-support.mjs';
import { runTemplatePropagationSelftest } from './design-template-propagation-tests.mjs';
import { runProductArchitectureContractSelftest, runDesignGovernanceActivationSelftest } from './design-governance-tests.mjs';

main();

function main() {
  assert(fs.existsSync(fixtureRoot), `Missing fixture directory: ${fixtureRoot}`);
  assert(fs.existsSync(path.join(fixtureRoot, 'DESIGN.md')), 'Missing .selftest/DESIGN.md');
  assert(fs.existsSync(path.join(fixtureRoot, 'design.config.json')), 'Missing .selftest/design.config.json');

  const sync = run('design-sync --check', [scripts.sync, '--check'], { expectStatus: 0 });
  const lint = run('design-lint local default', [scripts.lint], {
    expectStatus: 0,
    env: { ...process.env, PATH: '' },
  });
  assert(!lint.stdout.includes('官方 designmd CLI 不可用'), 'default design-lint must not invoke the package-on-demand CLI');
  const guard = run('design-guard --format json', [scripts.guard, '--format', 'json'], { expectStatus: 1 });

  const guardJson = parseJsonOutput(guard.stdout, 'design-guard JSON');
  const findings = guardJson.findings ?? [];

  assert(findings.length > 0, 'design-guard fixture should produce findings');
  assert(!findings.some((f) => f.file === 'src/Good.tsx'), 'Good.tsx should stay clean');
  assert(!findings.some((f) => f.snippet?.includes('#0F0F0F')), 'inline no-hex-color suppression did not apply');
  assert(!findings.some((f) => f.snippet?.includes('#ABCDEF')), 'allowlist no-hex-color suppression did not apply');
  assert(hasRule(findings, 'no-hex-color', '#FF5A01'), 'missing expected no-hex-color finding');
  assert(hasRule(findings, 'no-tailwind-arbitrary-color', 'bg-[#123456]'), 'missing expected Tailwind arbitrary color finding');
  assert(hasRule(findings, 'no-tailwind-arbitrary-value', 'p-[13px]'), 'missing expected Tailwind arbitrary value finding');
  assert(hasRule(findings, 'no-inline-style-literal', 'rgb(1, 2, 3)'), 'missing expected inline style color finding');
  assert(hasRule(findings, 'no-unregistered-font', 'Comic Sans MS'), 'missing expected unregistered font finding');
  assert(hasRule(findings, 'no-placeholder-copy', '示例文本'), 'missing expected placeholder copy finding');
  assert(hasRule(findings, 'no-placeholder-copy', 'lorem ipsum'), 'missing expected lorem ipsum finding');
  assert(!findings.some((f) => f.rule === 'no-placeholder-copy' && f.severity !== 'error'), 'placeholder copy should be an error-level design gate');

  const propagation = runTemplatePropagationSelftest();
  const productArchitecture = runProductArchitectureContractSelftest();
  const governance = runDesignGovernanceActivationSelftest();
  const inventory = runInventorySelftest();
  const refactorState = runRefactorStateSelftest();
  const styleLibrary = runStyleLibrarySelftest();
  const designEvidence = run('design evidence bundle selftest', [scripts.designEvidenceSelftest], { expectStatus: 0, cwd: templateRoot });
  const styleAbsorption = run('design absorption engine selftest', [scripts.styleAbsorbSelftest], { expectStatus: 0, cwd: templateRoot });
  const imageIntake = run('design image intake selftest', [scripts.imageIntakeSelftest], { expectStatus: 0, cwd: templateRoot });
  const imageStyleEvaluation = run('design image style evaluation selftest', [scripts.imageStyleEvaluationSelftest], { expectStatus: 0, cwd: templateRoot });
  const uiReconstructionEvaluation = run('design UI reconstruction evaluation selftest', [scripts.uiReconstructionEvaluationSelftest], { expectStatus: 0, cwd: templateRoot });
  const visualStyleReconstruction = run('visual style reconstruction selftest', [scripts.visualStyleReconstructionSelftest], { expectStatus: 0, cwd: templateRoot });
  const visualKnowledge = run('design visual knowledge selftest', [scripts.visualKnowledgeSelftest], { expectStatus: 0, cwd: templateRoot });
  const styleCatalog = run('design style catalog selftest', [scripts.styleCatalogSelftest], { expectStatus: 0, cwd: templateRoot });
  const patternCatalog = run('design pattern catalog selftest', [scripts.patternCatalogSelftest], { expectStatus: 0, cwd: templateRoot });
  const patternLibrary = run('design pattern library selftest', [scripts.patternLibrarySelftest], { expectStatus: 0, cwd: templateRoot });
  const experience = [
    scripts.experienceContractSelftest,
    scripts.experienceAbsorbSelftest,
    scripts.experiencePreviewSelftest,
    scripts.experienceBundledSelftest,
    scripts.experienceLibrarySelftest,
    scripts.experienceRoutingSelftest,
  ].map((script) => run(path.basename(script), [script], { expectStatus: 0, cwd: templateRoot }));

  process.stdout.write([
    '[design-selftest] OK',
    `  sync: ${oneLine(sync.stdout)}`,
    `  lint: ${oneLine(lint.stdout)}`,
    `  guard: expected fixture findings (${guardJson.summary?.errors ?? 0} errors, ${guardJson.summary?.warnings ?? 0} warnings)`,
    `  propagation: ${propagation}`,
    `  product-architecture: ${productArchitecture}`,
    `  governance: ${governance}`,
    `  inventory: ${inventory}`,
    `  refactor-state: ${refactorState}`,
    `  style-library: ${styleLibrary}`,
    `  design-evidence: ${oneLine(designEvidence.stdout)}`,
    `  absorption-engine: ${oneLine(styleAbsorption.stdout)}`,
    `  image-intake: ${oneLine(imageIntake.stdout)}`,
    `  image-style-evaluation: ${oneLine(imageStyleEvaluation.stdout)}`,
    `  ui-reconstruction-evaluation: ${oneLine(uiReconstructionEvaluation.stdout)}`,
    `  visual-style-reconstruction: ${oneLine(visualStyleReconstruction.stdout)}`,
    `  visual-knowledge: ${oneLine(visualKnowledge.stdout)}`,
    `  style-catalog: ${oneLine(styleCatalog.stdout)}`,
    `  pattern-catalog: ${oneLine(patternCatalog.stdout)}`,
    `  pattern-library: ${oneLine(patternLibrary.stdout)}`,
    `  experience-engine: ${experience.map((result) => oneLine(result.stdout)).join(' | ')}`,
    '',
  ].join('\n'));
}

function runInventorySelftest() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-inventory-'));
  try {
    fs.mkdirSync(path.join(tempRoot, 'src', 'pages'), { recursive: true });
    fs.mkdirSync(path.join(tempRoot, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(tempRoot, 'ios'), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'src', 'pages', 'HomePage.tsx'), `
export function HomePage() {
  return <main style={{ color: '#ff0000', padding: 13 }}>
    <h1 className="text-[31px]">API 数据库缓存同步状态调试说明文字会把技术细节直接塞进 UI，导致用户看不懂当前页面应该做什么</h1>
    <button className="bg-[#123456] p-[13px]">确定</button>
  </main>;
}
`, 'utf8');
    fs.writeFileSync(path.join(tempRoot, 'src', 'components', 'AppButton.tsx'), `
export function AppButton({ children }) {
  return <button className="rounded-md bg-primary text-primary-foreground">{children}</button>;
}
`, 'utf8');
    fs.writeFileSync(path.join(tempRoot, 'ios', 'SettingsView.swift'), `
import SwiftUI
struct SettingsView: View {
  var body: some View {
    Text("This is a very long settings explanation that should become a compact empty or help state instead of a wall of interface copy for users.")
      .padding(13)
      .foregroundStyle(Color(red: 0.2, green: 0.3, blue: 0.4))
  }
}
`, 'utf8');

    const json = run('design-inventory --json', [scripts.inventory, '--root', tempRoot, '--json'], {
      expectStatus: 0,
      cwd: templateRoot,
    });
    const data = parseJsonOutput(json.stdout, 'design-inventory JSON');
    assert(data.filesScanned >= 3, 'design-inventory should scan web and Swift fixtures');
    assert(data.screenInventory.some((row) => row.file_path.includes('HomePage.tsx')), 'missing HomePage screen inventory');
    assert(data.componentInventory.some((row) => row.file_path.includes('AppButton.tsx')), 'missing AppButton component inventory');
    assert(data.designDebt.some((row) => row.issue_type === 'technical_ui_copy'), 'missing technical copy debt');
    assert(data.designDebt.some((row) => row.issue_type === 'tailwind_arbitrary_value'), 'missing Tailwind arbitrary value debt');

    const outDir = path.join(tempRoot, 'docs', 'ui-refactor');
    run('design-inventory --out --apply', [scripts.inventory, '--root', tempRoot, '--out', outDir, '--apply'], {
      expectStatus: 0,
      cwd: templateRoot,
    });
    assert(fs.existsSync(path.join(outDir, 'screen-inventory.md')), 'design-inventory did not write screen-inventory.md');
    assert(fs.existsSync(path.join(outDir, 'component-inventory.md')), 'design-inventory did not write component-inventory.md');
    assert(fs.existsSync(path.join(outDir, 'design-debt-report.md')), 'design-inventory did not write design-debt-report.md');

    return `scanned ${data.filesScanned} fixture files and wrote reports`;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function runRefactorStateSelftest() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-refactor-state-'));
  try {
    const docs = path.join(tempRoot, 'docs', 'ui-refactor');
    fs.mkdirSync(docs, { recursive: true });
    for (const file of ['repository-intake.md', 'screen-inventory.md', 'component-inventory.md']) {
      fs.writeFileSync(path.join(docs, file), `# ${file}\n`, 'utf8');
    }
    const validState = {
      project_name: 'fixture',
      mode: 'hybrid',
      current_phase: 'phase_01',
      completed_phases: ['phase_00'],
      blocked: false,
      blockers: [],
      risks: [],
      protected_paths: ['api/', 'database/'],
      artifacts: {
        phase_00: [
          'docs/ui-refactor/repository-intake.md',
          'docs/ui-refactor/screen-inventory.md',
          'docs/ui-refactor/component-inventory.md',
        ],
      },
    };
    const invalidState = {
      project_name: 'fixture',
      mode: 'big-bang',
      current_phase: 'phase_01',
      completed_phases: ['phase_03'],
      blocked: true,
      risks: [],
    };
    const validPath = path.join(tempRoot, 'valid-state.json');
    const invalidPath = path.join(tempRoot, 'invalid-state.json');
    fs.writeFileSync(validPath, JSON.stringify(validState, null, 2), 'utf8');
    fs.writeFileSync(invalidPath, JSON.stringify(invalidState, null, 2), 'utf8');

    const valid = run('design-refactor-state valid', [scripts.refactorState, '--root', tempRoot, '--state', validPath, '--check-files', '--json'], {
      expectStatus: 0,
      cwd: templateRoot,
    });
    const validJson = parseJsonOutput(valid.stdout, 'design-refactor-state valid JSON');
    assert(validJson.valid === true, 'valid refactor state should pass');

    const invalid = run('design-refactor-state invalid', [scripts.refactorState, '--root', tempRoot, '--state', invalidPath, '--json'], {
      expectStatus: 1,
      cwd: templateRoot,
    });
    const invalidJson = parseJsonOutput(invalid.stdout, 'design-refactor-state invalid JSON');
    assert(invalidJson.valid === false, 'invalid refactor state should fail');
    assert(invalidJson.errors.length >= 2, 'invalid refactor state should report multiple errors');

    return 'valid state passed; invalid state failed';
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function runStyleLibrarySelftest() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-style-library-'));
  try {
    const sourceA = path.join(tempRoot, 'source-a');
    const sourceB = path.join(tempRoot, 'source-b');
    for (const source of [sourceA, sourceB]) {
      fs.mkdirSync(path.join(source, 'src', 'pages', 'admin'), { recursive: true });
      fs.writeFileSync(path.join(source, 'src', 'page.astro'), `
<main class="grid grid-cols-12 border-y dark:bg-black">
  <h1 class="font-headline uppercase tracking-wider text-accent">Story</h1>
  <article class="font-body prose max-w-prose rounded-sm shadow-sm">Body</article>
  <div class="font-ui ticker">Latest</div>
</main>
`, 'utf8');
      fs.writeFileSync(path.join(source, 'src', 'styles.css'), `
body { font-family: "Source Serif 4", Georgia, serif; color: #1A1A1A; }
h1 { font-family: "Playfair Display", Georgia, serif; }
button { font-family: Inter, system-ui, sans-serif; border-radius: 4px; }
`, 'utf8');
      fs.writeFileSync(path.join(source, 'src', 'pages', 'admin', 'secret.astro'), '<div style="color:#ABCDEF">Admin only</div>\n', 'utf8');
    }

    const review = path.join(tempRoot, 'review');
    const extractArgs = [
      scripts.styleLibrary, 'extract',
      '--source', sourceA, '--source', sourceB,
      '--exclude', 'src/pages/admin',
      '--id', 'fixture-editorial', '--out', review, '--json',
    ];
    run('style extract dry-run', extractArgs, { expectStatus: 0, cwd: templateRoot });
    assert(!fs.existsSync(review), 'style extract dry-run must not create the review directory');
    const extracted = run('style extract apply', [...extractArgs, '--apply'], { expectStatus: 0, cwd: templateRoot });
    const extractJson = parseJsonOutput(extracted.stdout, 'style extract JSON');
    assert(extractJson.evidence.sourceCount === 2, 'style extraction should preserve both sources');
    assert(extractJson.evidence.commonSignals.includes('serif-headlines'), 'style extraction should find shared editorial signals');
    assert(!JSON.stringify(extractJson.evidence).includes('#ABCDEF'), 'excluded admin evidence leaked into extraction');
    assert(fs.existsSync(path.join(review, 'evidence.json')), 'style extraction did not write evidence.json');
    assert(fs.existsSync(path.join(review, 'STYLE-DRAFT.md')), 'style extraction did not write STYLE-DRAFT.md');

    const publishedLibrary = path.join(tempRoot, 'published-library');
    const publishedSource = path.join(templateRoot, 'design-hub/styles', 'signal-newsroom');
    const publishArgs = [scripts.styleLibrary, 'publish', '--source', publishedSource, '--library', publishedLibrary, '--json'];
    run('style publish dry-run', publishArgs, { expectStatus: 0, cwd: templateRoot });
    assert(!fs.existsSync(publishedLibrary), 'style publish dry-run must not create the library');
    run('style publish apply', [...publishArgs, '--apply'], { expectStatus: 0, cwd: templateRoot });
    assert(fs.existsSync(path.join(publishedLibrary, 'catalog.json')), 'style publish should generate catalog.json');
    run('style publish conflict', [...publishArgs, '--apply'], { expectStatus: 1, cwd: templateRoot });

    const listed = run('style list', [scripts.styleLibrary, 'list', '--json'], { expectStatus: 0, cwd: templateRoot });
    const listJson = parseJsonOutput(listed.stdout, 'style list JSON');
    assert(listJson.styles.some((style) => style.id === 'signal-newsroom'), 'style catalog should list signal-newsroom');
    run('style validate', [scripts.styleLibrary, 'validate', '--style', 'signal-newsroom', '--json'], { expectStatus: 0, cwd: templateRoot });

    const target = path.join(tempRoot, 'target');
    fs.mkdirSync(target, { recursive: true });
    const applyArgs = [scripts.styleLibrary, 'apply', '--style', 'signal-newsroom', '--repo', target, '--json'];
    run('style apply dry-run', applyArgs, { expectStatus: 0, cwd: templateRoot });
    assert(!fs.existsSync(path.join(target, 'DESIGN.md')), 'style apply dry-run must not write DESIGN.md');
    run('style apply', [...applyArgs, '--apply'], { expectStatus: 0, cwd: templateRoot });
    run('style apply idempotent', [...applyArgs, '--apply'], { expectStatus: 0, cwd: templateRoot });
    const localDesign = path.join(target, 'DESIGN.md');
    fs.writeFileSync(localDesign, fs.readFileSync(localDesign, 'utf8') + '\n<!-- local fork -->\n', 'utf8');
    run('style apply conflict', [...applyArgs, '--apply'], { expectStatus: 1, cwd: templateRoot });
    assert(fs.readFileSync(localDesign, 'utf8').includes('local fork'), 'style apply conflict overwrote local DESIGN.md');

    return 'extraction, publish, catalog, validation, idempotent apply, and conflict protection passed';
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}
