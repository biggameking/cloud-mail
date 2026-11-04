// Cross-platform discovery, scoped evidence and approval boundaries.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describeSurfaceFile as i18nSurfaceIdentity } from './devrules-lib/i18n/source-scan.mjs';
import { describeSurfaceFile as sharedSurfaceIdentity } from './devrules-lib/product-surface/identity.mjs';
import {
  runUiCommand,
  writeJson,
  writeArtifact,
  prepareUiTask,
  baseRuntimeEvidence,
  fixture,
} from './ui-maintenance-test-support.mjs';

export async function testCrossPlatformUiEvidence(repo) {
  const fixtureFiles = {
    'package.json': JSON.stringify({ private: true, dependencies: { react: 'test-fixture', electron: 'test-fixture' } }),
    'pubspec.yaml': 'name: ui_fixture\n',
    'app/build.gradle': 'plugins { id "com.android.application" }\n',
    'docs/design-materials/system.md': '# Current project design authority\n',
    'src/components/Button.tsx': 'export function Button({ children }) { return <button>{children}</button>; }\n',
    'src/app/page.tsx': [
      'import { Button } from "../components/Button";',
      'export function Home() {',
      '  return <main style={{ background: "linear-gradient(red, blue)" }}>',
      '    <Button>Open</Button><p>API endpoint latency</p><button className="primary">Continue</button>',
      '  </main>;',
      '}',
      '',
    ].join('\n'),
    'src/app/settings/page.tsx': 'export const Settings = () => <main><h1>Settings</h1></main>;\n',
    'src/app/settings/profile/page.tsx': 'export const Profile = () => <main><h1>Profile</h1></main>;\n',
    'Sources/HomeScreen.swift': 'struct HomeScreen: View { var body: some View { Text("Home") } }\n',
    'app/src/main/java/com/example/HomeScreen.kt': '@Composable fun HomeScreen() { Text("Home") }\n',
    'lib/screens/home_screen.dart': 'class HomeScreen extends StatelessWidget { Widget build(context) => const Text("Home"); }\n',
  };
  for (const [relPath, content] of Object.entries(fixtureFiles)) {
    const target = path.join(repo, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  }
  await writeJson(path.join(repo, 'devrules/config.json'), {
    schemaVersion: 1,
    ui: {
      enabled: true,
      mode: 'project_native',
      sourceRoots: ['src', 'Sources', 'app', 'lib'],
      authorityPaths: ['docs/design-materials/system.md'],
      blockingRules: [],
    },
  });

  const first = await runUiCommand('surface', { repo, apply: true });
  const second = await runUiCommand('surface', { repo });
  assert.equal(first.surfaceDigest, second.surfaceDigest);
  const graph = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/product-surface-graph.json'), 'utf8'));
  for (const platform of ['web', 'desktop', 'apple', 'android', 'flutter']) {
    assert(graph.platforms.includes(platform), `cross-platform UI fixture must discover ${platform}`);
  }
  const nodeFor = (relPath) => graph.nodes.find((node) => node.sourcePaths.includes(relPath));
  const home = nodeFor('src/app/page.tsx');
  const settings = nodeFor('src/app/settings/page.tsx');
  const profile = nodeFor('src/app/settings/profile/page.tsx');
  const button = nodeFor('src/components/Button.tsx');
  assert(home && settings && profile && button);
  assert(nodeFor('Sources/HomeScreen.swift'));
  assert(nodeFor('app/src/main/java/com/example/HomeScreen.kt'));
  assert(nodeFor('lib/screens/home_screen.dart'));
  assert(graph.edges.some((edge) => edge.type === 'contains' && edge.from === settings.id && edge.to === profile.id));
  assert(graph.edges.some((edge) => edge.type === 'uses_component' && edge.from === home.id && edge.to === button.id));
  assert.deepEqual(sharedSurfaceIdentity('src/app/page.tsx'), i18nSurfaceIdentity('src/app/page.tsx'));
  assert.equal(home.id, sharedSurfaceIdentity('src/app/page.tsx').surfaceId);

  const guidanceOnly = await runUiCommand('validate', { repo });
  assert.equal(guidanceOnly.exitCode, 0);
  assert(guidanceOnly.guidance.some((item) => item.rule === 'decorative-gradient'));
  assert(guidanceOnly.guidance.some((item) => item.rule === 'implementation-detail-copy'));
  assert(guidanceOnly.guidance.some((item) => item.rule === 'surface-primary-task'));

  const configured = JSON.parse(await fs.readFile(path.join(repo, 'devrules/config.json'), 'utf8'));
  configured.ui.blockingRules = ['decorative-gradient'];
  await writeJson(path.join(repo, 'devrules/config.json'), configured);
  const promoted = await runUiCommand('validate', { repo });
  assert.equal(promoted.exitCode, 2);
  assert(promoted.blockers.some((item) => item.rule === 'decorative-gradient' && item.originalLevel === 'guidance'));

  configured.ui.blockingRules = [];
  configured.ui.maxFiles = 1;
  await writeJson(path.join(repo, 'devrules/config.json'), configured);
  const truncated = await runUiCommand('surface', { repo });
  assert.equal(truncated.exitCode, 2);
  assert(truncated.issues.some((item) => item.code === 'scan_file_limit_exceeded' && item.level === 'blocker'));

  configured.ui.maxFiles = 20000;
  await writeJson(path.join(repo, 'devrules/config.json'), configured);
  await prepareUiTask(repo);
  const baseEvidence = await baseRuntimeEvidence(repo);
  const visualArtifactSha = await writeArtifact(
    path.join(repo, 'artifacts/visual.png'),
    Buffer.from('bounded visual fixture'),
  );
  await writeJson(path.join(repo, 'visual-only.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'all_discovered_surfaces',
      surfaceIds: ['*'],
      basis: 'full_product_audit',
    },
    observations: [{
      dimension: 'visual',
      platform: 'web',
      surfaceIds: ['*'],
      state: 'primary-task',
      viewportOrDevice: '1280x800',
      appearance: 'light',
      locale: 'en',
      evidence: 'artifacts/visual.png',
      evidenceSha256: visualArtifactSha,
      method: 'rendered_capture',
      result: 'pass',
    }],
  });
  const visualDryRun = await runUiCommand('evidence', { repo, input: 'visual-only.json' });
  assert.equal(visualDryRun.exitCode, 0);
  await assert.rejects(fs.access(path.join(repo, 'devrules/reports/ui/runtime-evidence.json')));
  await runUiCommand('evidence', { repo, input: 'visual-only.json', apply: true });
  const screenshotApproval = await runUiCommand('approve', { repo });
  assert.equal(screenshotApproval.exitCode, 2);
  assert(screenshotApproval.errors.some((item) => item.code === 'missing_evidence_dimension' && item.dimension === 'interaction'));
  assert(screenshotApproval.errors.some((item) => item.code === 'missing_evidence_dimension' && item.dimension === 'accessibility'));

  await writeJson(path.join(repo, 'invalid-interaction-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'all_discovered_surfaces',
      surfaceIds: ['*'],
      basis: 'full_product_audit',
    },
    observations: [{
      dimension: 'interaction',
      platform: 'web',
      surfaceIds: ['*'],
      state: 'primary-task',
      viewportOrDevice: '1280x800',
      appearance: 'light',
      locale: 'en',
      evidence: 'artifacts/interaction.png',
      method: 'interaction_run',
      result: 'pass',
    }],
  });
  const invalidInteraction = await runUiCommand('evidence', { repo, input: 'invalid-interaction-evidence.json' });
  assert.equal(invalidInteraction.exitCode, 2);
  assert(invalidInteraction.errors.some((item) => item.code === 'screenshot_cannot_prove_nonvisual_dimension'));

  const referenceSha256 = await writeArtifact(
    path.join(repo, 'artifacts/reference.png'),
    Buffer.from('reference pixels'),
  );
  const currentSha256 = await writeArtifact(
    path.join(repo, 'artifacts/current.png'),
    Buffer.from('current pixels'),
  );
  const comparisonSha256 = await writeArtifact(
    path.join(repo, 'artifacts/comparison.png'),
    Buffer.from('comparison pixels'),
  );
  const verdictPath = path.join(repo, 'artifacts/visual-verdict.json');
  const verdict = {
    schemaVersion: 1,
    status: 'pass',
    bindings: {
      reference: referenceSha256,
      current: currentSha256,
      comparison: comparisonSha256,
    },
    scope: {
      surfaceIds: [home.id],
      state: 'primary-task',
      viewportOrDevice: '1280x800',
      appearance: 'light',
      locale: 'en',
    },
    contradictions: [],
    checks: {
      composition: 'pass',
      typography: 'pass',
      identity_assets: 'pass',
      material: 'pass',
      system_boundary: 'pass',
    },
    largestResidual: 'No material residual in the bounded fixture.',
    nextRepairHypothesis: 'None; keep the current bound evidence.',
  };
  const verdictContent = Buffer.from(`${JSON.stringify(verdict, null, 2)}\n`);
  const verdictSha256 = await writeArtifact(verdictPath, verdictContent);
  const focusedObservations = ['visual', 'interaction', 'accessibility'].map((dimension) => ({
    dimension,
    platform: 'web',
    surfaceIds: [home.id],
    state: 'primary-task',
    viewportOrDevice: '1280x800',
    appearance: 'light',
    locale: 'en',
    command: `npm test -- --focused-ui-${dimension}`,
    method: dimension === 'visual' ? 'visual_comparison' : dimension === 'interaction' ? 'interaction_run' : 'accessibility_run',
    ...(dimension === 'visual' ? {
      referenceEvidence: 'artifacts/reference.png',
      referenceSha256,
      currentEvidence: 'artifacts/current.png',
      currentSha256,
      diffEvidence: 'artifacts/comparison.png',
      diffSha256: comparisonSha256,
      verdictEvidence: 'artifacts/visual-verdict.json',
      verdictSha256,
    } : dimension === 'interaction' ? {
      evidence: 'artifacts/interaction.log',
      evidenceSha256: baseEvidence.artifacts.interactionSha,
    } : {
      evidence: 'artifacts/accessibility.json',
      evidenceSha256: baseEvidence.artifacts.accessibilitySha,
    }),
    result: 'pass',
    limitations: ['Only the declared affected surface was exercised.'],
  }));
  await prepareUiTask(repo, { surfaceIds: [home.id], states: ['primary-task'] });
  baseEvidence.criterionChecks.forEach((check) => {
    check.evidenceRefs = check.evidenceRefs.map((ref) => ref === 'artifacts/runtime.png' ? 'artifacts/current.png' : ref);
  });
  await writeJson(path.join(repo, 'focused-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'explicit',
      surfaceIds: [home.id],
      basis: 'affected_surface_change',
      notes: 'Focused regression coverage must not become a product-wide claim.',
    },
    observations: focusedObservations,
  });
  const contradictoryVerdict = {
    ...verdict,
    contradictions: ['Automated comparison and perceptual conclusion disagree.'],
  };
  const contradictoryContent = Buffer.from(`${JSON.stringify(contradictoryVerdict, null, 2)}\n`);
  const contradictorySha256 = await writeArtifact(verdictPath, contradictoryContent);
  await writeJson(path.join(repo, 'contradictory-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'explicit',
      surfaceIds: [home.id],
      basis: 'affected_surface_change',
    },
    observations: focusedObservations.map((item) => (
      item.dimension === 'visual' ? { ...item, verdictSha256: contradictorySha256 } : item
    )),
  });
  const contradictoryEvidence = await runUiCommand('evidence', {
    repo,
    input: 'contradictory-evidence.json',
  });
  assert.equal(contradictoryEvidence.exitCode, 2);
  assert(contradictoryEvidence.errors.some(({ code }) => code === 'visual_evidence_contradiction'));
  await writeArtifact(verdictPath, verdictContent);
  const focusedEvidence = await runUiCommand('evidence', {
    repo,
    input: 'focused-evidence.json',
    apply: true,
  });
  assert.equal(focusedEvidence.exitCode, 0);
  assert.equal(focusedEvidence.scope.coverageMode, 'explicit');
  const focusedApproval = await runUiCommand('approve', { repo, apply: true });
  assert.equal(focusedApproval.exitCode, 0, JSON.stringify(focusedApproval.errors));
  assert.equal(focusedApproval.status, 'ready_with_guidance');
  assert.deepEqual(focusedApproval.evidenceScope.surfaceIds, [home.id]);
  assert(focusedApproval.warnings.some((item) => item.code === 'focused_runtime_evidence_scope'));
  const focusedAudit = await runUiCommand('audit', { repo, stage: 'runtime' });
  assert.equal(focusedAudit.exitCode, 0);
  assert.equal(focusedAudit.status, 'ready_with_guidance');
  assert.deepEqual(focusedAudit.evidenceScope.surfaceIds, [home.id]);
  assert(focusedAudit.guidance.some((item) => item.code === 'focused_runtime_evidence_scope'));

  await writeJson(path.join(repo, 'legacy-unscoped-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    observations: focusedObservations,
  });
  const legacyEvidence = await runUiCommand('evidence', {
    repo,
    input: 'legacy-unscoped-evidence.json',
    apply: true,
  });
  assert.equal(legacyEvidence.exitCode, 0);
  assert.equal(legacyEvidence.scope.coverageMode, 'all_discovered_surfaces');
  assert.equal(legacyEvidence.scope.legacyDefault, true);
  const legacyApproval = await runUiCommand('approve', { repo });
  assert.equal(legacyApproval.exitCode, 2);
  assert(legacyApproval.errors.some((item) => item.code === 'missing_evidence_surface_coverage'));

  await writeJson(path.join(repo, 'unknown-scope-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'explicit',
      surfaceIds: ['surface.screen.does-not-exist'],
      basis: 'affected_surface_change',
    },
    observations: focusedObservations,
  });
  const unknownScope = await runUiCommand('evidence', { repo, input: 'unknown-scope-evidence.json' });
  assert.equal(unknownScope.exitCode, 2);
  assert(unknownScope.errors.some((item) => item.code === 'unknown_evidence_scope_surface'));

  await writeJson(path.join(repo, 'invalid-wildcard-scope-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'explicit',
      surfaceIds: ['*'],
      basis: 'affected_surface_change',
    },
    observations: focusedObservations,
  });
  await assert.rejects(
    runUiCommand('evidence', { repo, input: 'invalid-wildcard-scope-evidence.json' }),
    /explicit evidence scope requires concrete surfaceIds/,
  );
  await writeJson(path.join(repo, 'malformed-scope-evidence.json'), {
    runtime: baseEvidence.runtime,
    coverage: baseEvidence.coverage,
    review: baseEvidence.review,
    constraintChecks: [],
    criterionChecks: baseEvidence.criterionChecks,
    scope: {
      coverageMode: 'explicit',
      surfaceIds: home.id,
      basis: 'affected_surface_change',
    },
    observations: focusedObservations,
  });
  const previousEvidence = await fs.readFile(path.join(repo, 'devrules/reports/ui/runtime-evidence.json'));
  const malformedScope = await runUiCommand('evidence', { repo, input: 'malformed-scope-evidence.json', apply: true });
  assert.equal(malformedScope.exitCode, 2);
  assert(malformedScope.errors.some((error) => error.code === 'ui_evidence_shape_invalid' && error.fields.includes('scope.surfaceIds')));
  assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui/runtime-evidence.json')), previousEvidence);

  await assert.rejects(
    runUiCommand('init', { repo, authority: ['../outside'] }),
    /repository-relative|escapes|malformed/,
  );
}
