#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as projectTruth from './devrules-lib/project-truth-core.mjs';
import * as truthLedger from './devrules-lib/project-truth-ledger.mjs';
import * as contextEvidence from './devrules-lib/context-management/evidence.mjs';
import * as evidenceClassification from './devrules-lib/context-management/evidence-classification.mjs';
import * as preferences from './devrules-lib/design-hub/preference-resolution.mjs';
import * as preferencePromotion from './devrules-lib/design-hub/preference-promotion.mjs';
import * as repoInit from './devrules-lib/repo-init-audit-core.mjs';
import { REQUIRED_HOOKS } from './devrules-lib/repo-init-assets.mjs';
import * as repoInitialize from './devrules-lib/repo-initialize.mjs';
import * as repoScan from './devrules-lib/repo-scan.mjs';
import * as repoAudit from './devrules-lib/repo-content-audit.mjs';
import * as androidHeavy from './devrules-lib/android-heavy-runner.mjs';
import * as androidHeavyContract from './devrules-lib/android-heavy-contract.mjs';
import * as androidHeavyProcess from './devrules-lib/android-heavy-process.mjs';
import * as dashboard from './devrules-lib/dashboard-snapshot.mjs';
import * as dashboardContract from './devrules-lib/dashboard-contract.mjs';
import * as dashboardSources from './devrules-lib/dashboard-sources.mjs';
import * as dashboardActivity from './devrules-lib/dashboard-activity.mjs';
import * as dashboardResources from './devrules-lib/dashboard-resources.mjs';
import * as dashboardAlerts from './devrules-lib/dashboard-alerts.mjs';
import * as privatePilot from './design-hub-critique-private-pilot.mjs';
import * as privateSnapshot from './devrules-lib/design-hub/private-pilot-snapshot.mjs';
import * as privateFiles from './devrules-lib/design-hub/private-pilot-files.mjs';

import * as publishReadiness from './devrules-lib/git-publish-readiness.mjs';
import * as publishHost from './devrules-lib/git-publish-host.mjs';
import * as updater from './devrules-lib/template-auto-update-core.mjs';
import * as updateActivation from './devrules-lib/template-auto-update-activation.mjs';
import * as updateRefresh from './devrules-lib/template-auto-update-refresh.mjs';
import * as lifecycle from './devrules-lib/knowledge-compiler/lifecycle-observation.mjs';
import * as lifecycleSource from './devrules-lib/knowledge-compiler/lifecycle-source-observation.mjs';
import * as assurance from './devrules-lib/release-assurance.mjs';
import * as assuranceContract from './devrules-lib/release-assurance-contract.mjs';
import * as assurancePlan from './devrules-lib/release-assurance-plan.mjs';
import * as assuranceReceipt from './devrules-lib/release-assurance-receipt.mjs';
import * as assuranceEvidence from './devrules-lib/release-assurance-evidence.mjs';
import * as androidRegistry from './devrules-lib/android-emulator-lease-registry.mjs';
import * as androidContract from './devrules-lib/android-emulator-lease-contract.mjs';
import * as androidReconcile from './devrules-lib/android-emulator-lease-reconcile.mjs';
import * as retrospectiveSources from './devrules-lib/retrospective-sources.mjs';
import * as retrospectiveJsonl from './devrules-lib/retrospective-source-jsonl.mjs';
import * as retrospective from './devrules-lib/retrospective-command.mjs';
import * as retrospectiveQuery from './devrules-lib/retrospective-query.mjs';
import * as deviceAgent from './devrules-lib/device-maintenance-agent.mjs';
import * as deviceAgentSpec from './devrules-lib/device-maintenance-agent-spec.mjs';
import * as batch from './devrules-lib/batch-workspace.mjs';
import * as windowsPressure from './devrules-lib/windows-resource-pressure.mjs';
import * as windowsCaptureParser from './devrules-lib/windows-resource-capture-parser.mjs';
import * as batchReadiness from './devrules-lib/batch-readiness.mjs';
import * as goalMachine from './devrules-lib/goal/state-machine.mjs';
import * as goalCreators from './devrules-lib/goal/event-creators.mjs';
import * as sync from './devrules-lib/repo-template-sync.mjs';
import * as bundle from './devrules-lib/skills-bundle-authority.mjs';
import * as source from './devrules-lib/skills-bundle-source.mjs';
import * as bundleStatus from './devrules-lib/skills-bundle-status.mjs';
import * as bundleBootstrap from './devrules-lib/skills-bundle-bootstrap.mjs';
import * as bundleSync from './devrules-lib/skills-bundle-sync.mjs';
import * as directory from './devrules-lib/project-directory-contract.mjs';
import * as directoryLayout from './devrules-lib/project-directory-layout.mjs';
import * as directoryRuntime from './devrules-lib/project-directory-runtime.mjs';
import * as visual from './design-lib/visual-knowledge.mjs';
import * as visualContract from './design-lib/visual-knowledge-contract.mjs';
import * as dispatch from './devrules-lib/skills-dispatch-command.mjs';
import * as dispatchIndex from './devrules-lib/skills-dispatch-index.mjs';
import * as routeMigration from './devrules-lib/skills-route-migration.mjs';
import * as styleDna from './design-lib/style-dna.mjs';
import * as styleDnaContract from './design-lib/style-dna-contract.mjs';
import * as projectMemory from './devrules-lib/project-memory/projection.mjs';
import * as projectMemoryStorage from './devrules-lib/project-memory/storage.mjs';
import * as consistency from './devrules-lib/skills-consistency.mjs';
import * as observations from './devrules-lib/skills-observations.mjs';
import * as skillRegistry from './devrules-lib/skills-registry.mjs';
import * as skillScoring from './devrules-lib/skills-routing-score.mjs';
import * as simulatorRegistry from './devrules-lib/simulator-lease-registry.mjs';
import * as simulatorContract from './devrules-lib/simulator-lease-contract.mjs';
import * as simulatorReconcile from './devrules-lib/simulator-lease-reconcile.mjs';
import * as simulatorStorage from './devrules-lib/simulator-lease-storage.mjs';
import * as compiler from './devrules-lib/knowledge-compiler/contract.mjs';
import * as intake from './devrules-lib/knowledge-compiler/contract-intake.mjs';
import * as extraction from './devrules-lib/knowledge-compiler/contract-source.mjs';
import * as ir from './devrules-lib/knowledge-compiler/contract-ir.mjs';
import * as candidate from './devrules-lib/knowledge-compiler/contract-candidate.mjs';
import * as evaluation from './devrules-lib/knowledge-compiler/contract-evaluation.mjs';
import * as planner from './devrules-lib/knowledge-compiler/contract-planner.mjs';

// Preserve the public entrypoints, and make these source-reading checks visible
// to the catalog's import-based affected-test selection.
for (const [facade, implementation, names] of [
  [projectTruth, truthLedger, ['PROJECT_TRUTH_START', 'PROJECT_TRUTH_END', 'PROJECT_TRUTH_KINDS', 'PROJECT_TRUTH_AUTHORITIES', 'PROJECT_TRUTH_VERIFICATIONS', 'PROJECT_TRUTH_STATES', 'PROJECT_TRUTH_FRESHNESS', 'normalizeProjectTruthEntry', 'validateProjectTruthEntry', 'parseProjectTruthLedger', 'renderProjectTruthLedger']],
  [contextEvidence, evidenceClassification, ['buildContextEvidenceToolCallIndex', 'classifyContextEvidence', 'contextEvidenceOutcome']],
  [preferences, preferencePromotion, ['planPreferencePromotion']],
  [repoInit, repoInitialize, ['initializeRepo']],
  [repoInit, repoScan, ['scanRepo']],
  [repoInit, repoAudit, ['auditRepo', 'isSharedTemplateRoot']],
  [androidHeavy, androidHeavyContract, ['ANDROID_HEAVY_OPERATIONS', 'ANDROID_HEAVY_LANE', 'ANDROID_HEAVY_QUEUED_EXIT', 'DEFAULT_ANDROID_HEAVY_HEARTBEAT_SECONDS']],
  [androidHeavy, androidHeavyProcess, ['executeAndroidHeavyChild']],
  [dashboard, dashboardContract, ['DASHBOARD_SNAPSHOT_SCHEMA_VERSION', 'ATTEMPT_KEY_PREFIX_LENGTH', 'DASHBOARD_THRESHOLD_DEFAULTS', 'DASHBOARD_TUNING', 'attemptKeyPrefix', 'terminalAttemptMetrics', 'dashboardThresholds']],
  [dashboard, dashboardSources, Object.keys(dashboardSources)],
  [dashboard, dashboardActivity, Object.keys(dashboardActivity)],
  [dashboard, dashboardResources, Object.keys(dashboardResources)],
  [dashboard, dashboardAlerts, Object.keys(dashboardAlerts)],
  [privatePilot, privateSnapshot, Object.keys(privateSnapshot)],
  [privatePilot, privateFiles, ['PrivatePilotError']],
  [publishReadiness, publishHost, ['inspectCommitIdentity', 'runGhWithTransportRetry', 'inspectGitHubHost']],
  [updater, updateActivation, ['activationRefreshDisposition']],
  [updater, updateRefresh, ['refreshInstalledMaintenanceAgent', 'refreshInstalledAutoUpdateAgent', 'refreshConfiguredRetrospectiveAgent']],
  [lifecycle, lifecycleSource, ['buildSourceSnapshot', 'compareObservedSourceSet', 'validateSourceDriftObservation']],
  [assurance, assuranceContract, ['ASSURANCE_TRACKS', 'canonicalJson', 'assuranceFingerprint', 'createAssurancePlan']],
  [assurance, assurancePlan, ['auditAssurancePlan']],
  [assurance, assuranceReceipt, ['validateAssuranceReceipt']],
  [assurance, assuranceEvidence, ['validateAssuranceReceiptEvidence']],
  [androidRegistry, androidContract, ['ANDROID_EMULATOR_LEASE_SCHEMA_VERSION', 'ANDROID_EMULATOR_LEASE_STATES', 'migrateAndroidEmulatorLeaseRegistry']],
  [androidRegistry, androidReconcile, ['reconcileAndroidEmulatorLeaseRegistry', 'reconcileAndroidEmulatorLeases', 'reconcileAndroidEmulatorLease', 'planAndroidEmulatorLeaseReconcile', 'planAndroidEmulatorLeaseReconciliation']],
  [retrospectiveSources, retrospectiveJsonl, ['parseJsonl', 'recoverInterleavedJsonRecords']],
  [retrospective, retrospectiveQuery, Object.keys(retrospectiveQuery)],
  [deviceAgent, deviceAgentSpec, Object.keys(deviceAgentSpec)],
  [skillRegistry, skillScoring, ['scoreSkillForQuery', 'selectRecommendationCandidates']],
  [simulatorRegistry, simulatorContract, ['SIMULATOR_LEASE_SCHEMA_VERSION', 'SIMULATOR_LEASE_STATES', 'migrateSimulatorLeaseRegistry']],
  [simulatorRegistry, simulatorReconcile, ['reconcileSimulatorLeaseRegistry']],
  [simulatorRegistry, simulatorStorage, ['defaultSimulatorLeaseFile', 'readSimulatorLeaseRegistry']],
  [batch, batchReadiness, ['DEFAULT_SCAN_CONCURRENCY', 'commandBatchReadiness', 'commandBatchApplyReady']],
  [goalMachine, goalCreators, Object.keys(goalCreators)],
  [windowsPressure, windowsCaptureParser, ['parseWindowsResourceCapture']],
  [batch, sync, ['summarizeActions', 'syncTemplateRepo']],
  [bundle, source, ['readMaintainedSkillsBundle', 'readVerifiedMaintainedSkillsBundle', 'readSkillsBundleAuthorityPolicy']],
  [bundle, bundleStatus, ['buildSkillsBundleStatus', 'commandSkillsBundleStatus']],
  [bundle, bundleBootstrap, ['commandSkillsBundleBootstrap']],
  [bundle, bundleSync, ['commandSkillsBundleSync']],
  [directory, directoryLayout, ['loadProjectDirectoryCatalog', 'detectProjectDirectoryProfile', 'resolveProjectDirectoryContract', 'guardProjectDirectoryPath', 'scanProjectDirectoryViolations']],
  [directory, directoryRuntime, ['computeProjectExecutionFingerprint', 'checkProjectExecutionCache', 'recordProjectExecutionCache', 'evaluateDirectoryContractPromotion', 'recordDirectoryContractObservation', 'planDirectoryRuntimeGc']],
  [visual, visualContract, ['validateVisualTaxonomy', 'validateVisualRecipeCatalog', 'validateVisualReferenceCorpus', 'visualDigest', 'stableStringify']],
  [dispatch, dispatchIndex, ['buildSkillsDispatchIndex']],
  [dispatch, routeMigration, ['commandSkillsRouteMigrate', 'removeLegacyRouteFrontmatter', 'splitRouteAlternations']],
  [styleDna, styleDnaContract, ['validateStyleDna', 'validateStyleObservation', 'canonicalDigest', 'stableStringify']],
  [projectMemory, projectMemoryStorage, ['discoverProjectMemory', 'projectMemoryPrivatePaths']],
  [consistency, observations, ['buildAuthoritySnapshot', 'catalogDigestForSkills', 'recordSkillsObservation']],
]) {
  for (const name of names) assert.equal(facade[name], implementation[name], `${name}: public entrypoint must retain the implementation`);
}
for (const family of [intake, extraction, ir, candidate, evaluation, planner]) {
  for (const [name, implementation] of Object.entries(family)) {
    assert.equal(compiler[name], implementation, `${name}: compiler facade must retain its family owner`);
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// These existing entrypoints must not lead back into one another through
// lower-level readers or single-repository operations. Include literal dynamic
// imports, so deferring an import cannot disguise the same dependency cycle.
const entries = [
  'scripts/verification-plan.mjs',
  'scripts/global-devrules-core.mjs',
  'scripts/idle-resource-maintenance.mjs',
  'scripts/devrules-lib/design-hub/retrieval.mjs',
  'scripts/devrules-lib/project-truth-core.mjs',
  'scripts/devrules-lib/context-management/evidence.mjs',
  'scripts/devrules-lib/design-hub/preference-store.mjs',
  'scripts/devrules-lib/design-hub/preference-resolution.mjs',
  'scripts/devrules-lib/repo-init-audit-core.mjs',
  'scripts/devrules-lib/android-heavy-runner.mjs',
  'scripts/devrules-lib/ui/surface-graph.mjs',
  'scripts/devrules-lib/dashboard-snapshot.mjs',
  'scripts/design-hub-critique-private-pilot.mjs',
  'scripts/devrules-lib/git-publish-readiness.mjs',
  'scripts/devrules-lib/template-auto-update-core.mjs',
  'scripts/devrules-lib/knowledge-compiler/lifecycle-observation.mjs',
  'scripts/devrules-lib/release-assurance.mjs',
  'scripts/devrules-lib/android-emulator-lease-registry.mjs',
  'scripts/devrules-lib/retrospective-command.mjs',
  'scripts/devrules-lib/device-maintenance-agent.mjs',
  'scripts/devrules-lib/windows-resource-pressure.mjs',
  'scripts/devrules-lib/goal/index.mjs',
  'scripts/devrules-lib/skills-registry.mjs',
  'scripts/devrules-lib/simulator-lease-registry.mjs',
  'scripts/devrules-lib/knowledge-compiler/contract.mjs',
  'scripts/devrules-lib/batch-workspace.mjs',
  'scripts/devrules-lib/skills-authority.mjs',
  'scripts/devrules-lib/skills-bundle-authority.mjs',
  'scripts/devrules-lib/project-directory-contract.mjs',
  'scripts/design-lib/visual-knowledge.mjs',
  'scripts/devrules-lib/skills-dispatch-command.mjs',
  'scripts/design-lib/style-dna.mjs',
  'scripts/devrules-lib/project-memory/projection.mjs',
  'scripts/devrules-lib/design-hub/adapter-contract.mjs',
  'scripts/devrules-lib/skills-consistency.mjs',
  'scripts/devrules-lib/skills-profiles.mjs',
];
const graph = new Map();
async function visit(file) {
  if (graph.has(file)) return;
  const content = await fs.readFile(path.join(root, file), 'utf8');
  const dependencies = [];
  graph.set(file, dependencies);
  const imports = content.matchAll(/(?:import\s+(?:[^'";]+?\s+from\s+)?|export\s+[^'";]+?\s+from\s+|import\s*\()(['"])([^'"]+)\1/g);
  for (const [, , specifier] of imports) {
    if (!specifier.startsWith('.')) continue;
    const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    if (!dependency.endsWith('.mjs') || dependency.startsWith('../')) continue;
    dependencies.push(dependency);
    await visit(dependency);
  }
}
for (const entry of entries) await visit(entry);

const indices = new Map();
const low = new Map();
const stack = [];
const active = new Set();
const cycles = [];
function connect(file) {
  indices.set(file, indices.size);
  low.set(file, indices.get(file));
  stack.push(file);
  active.add(file);
  for (const dependency of graph.get(file)) {
    if (!indices.has(dependency)) {
      connect(dependency);
      low.set(file, Math.min(low.get(file), low.get(dependency)));
    } else if (active.has(dependency)) {
      low.set(file, Math.min(low.get(file), indices.get(dependency)));
    }
  }
  if (low.get(file) !== indices.get(file)) return;
  const component = [];
  let member;
  do {
    member = stack.pop();
    active.delete(member);
    component.push(member);
  } while (member !== file);
  if (component.length > 1 || graph.get(file).includes(file)) cycles.push(component.sort());
}
for (const file of graph.keys()) if (!indices.has(file)) connect(file);
assert.deepEqual(cycles, [], `shared library dependency cycles:\n${JSON.stringify(cycles, null, 2)}`);

// Adoption copy-set closure guard: every hooks file that copied devrules-lib
// code imports (directly or transitively) must be listed in REQUIRED_HOOKS,
// otherwise 'devrules init' builds project instances that crash at first
// audit with a missing-module error (v5.79.0 regression). The template repo's
// own hooks/ directory is the import-resolution source.
{
  const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const hooksSource = path.join(templateRoot, 'hooks');
  const libSource = path.join(templateRoot, 'scripts', 'devrules-lib');
  const parseImports = (text) => [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const importedHooks = new Set();
  const walk = async (dir) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.mjs')) {
        const text = await fs.readFile(full, 'utf8');
        for (const spec of parseImports(text)) {
          const match = spec.match(/^(?:\.\.\/)+hooks\/([a-zA-Z0-9._/-]+)$/);
          if (match) importedHooks.add(match[1]);
        }
      }
    }
  };
  await walk(libSource);
  const closure = new Set();
  const stack = [...importedHooks];
  while (stack.length) {
    const name = stack.pop();
    if (closure.has(name)) continue;
    const full = path.join(hooksSource, name);
    let text;
    try { text = await fs.readFile(full, 'utf8'); } catch { continue; }
    closure.add(name);
    for (const spec of parseImports(text)) {
      const match = spec.match(/^\.\/([a-zA-Z0-9._/-]+)$/);
      if (match) stack.push(match[1]);
    }
  }
  const missingFromRequired = [...closure].filter((name) => !REQUIRED_HOOKS.includes(name));
  assert.deepEqual(missingFromRequired, [],
    `hooks files imported by devrules-lib but absent from REQUIRED_HOOKS (project instances would fail at audit):\n${missingFromRequired.join('\n')}`);
}
console.log(`library dependency boundaries selftest: PASS (${graph.size} reachable modules)`);
