import fs from 'node:fs/promises';
import path from 'node:path';

// Test selection owns this conservative fallback classification. Dependency
// tracing is narrower; an unsupported source language must not become a no-op.
const EXECUTABLE_CHANGE = /\.(?:[cm]?[jt]s|[jt]sx|py|sh|bash|zsh|fish|ps1|bat|cmd|swift|rs|go|java|kt|kts|rb|php|c|h|cpp|hpp|vue|svelte|astro|html|css|scss|json|ya?ml|toml)$/i;
const SCRIPT_IMPORT_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
export const ADDITIONAL_SELFTEST_ENTRIES = Object.freeze([
  'integrations/book-to-skill/selftest.mjs',
]);

const HEAVY = /(?:apple-app-store-launch|design|devrules-sync|pi-goal|template-auto-update|global-devrules|dsh-integration)-selftest\.mjs$/;
const PROCESS = /(?:process|watchdog|scheduler|agent|dispatcher|simulator|emulator|ios-app-install|physical-device).*selftest\.mjs$/;
// The routing architecture corpus launches real hooks and records latency.
// Reserve the same capacity as other benchmarks instead of racing fast tests.
const BENCHMARK = /(?:performance|routing-architecture)-selftest\.mjs$/;
const FULL_CAPACITY = /dsh-integration-selftest\.mjs$/;
const FULL_ONLY = /(?:apple-app-store-launch|template-authority|design|skills-terminal|source-safety|batch-git-readiness|registry-runtime|template-sync-ownership|cursor-entry|model-game|git-publish-readiness|project-profile-preservation|skills-profile|code-health|routing-generative-probe)-selftest\.mjs$/;

// A project instance receives the reusable runtime, not the source repository's
// private release ledger, authoring history, or benchmark corpus. These tests
// intentionally validate those source-owned surfaces and therefore remain
// source-only in an installed project. Keep this list explicit and reviewable:
// a new test is never silently skipped just because it happens to mention a
// path that is absent from a projection.
const PROJECT_SOURCE_ONLY = Object.freeze({
  'scripts/operator-proxy-decision-hub-selftest.mjs': 'source system-map context is source-only',
  'scripts/design-hooks-selftest.mjs': 'source Design hook fixture is source-only',
  'scripts/design-ui-reconstruction-evaluation-selftest.mjs': 'source visual evaluation corpus is source-only',
  'scripts/external-source-operational-fit-selftest.mjs': 'source Agent and system-map context is source-only',
  'scripts/lifecycle-phase-handoff-selftest.mjs': 'source lifecycle decision history is source-only',
  'scripts/project-truth-continuity-selftest.mjs': 'source project truth is source-only',
  'scripts/intelligence-kernel-all-selftest.mjs': 'source intelligence-kernel corpus is source-only',
  'scripts/devrules-pr-branch-ledger-selftest.mjs': 'source PR ledger is source-only',
  'scripts/design-hub-intent-cli-selftest.mjs': 'source Design Hub intent fixture is source-only',
  'scripts/cloud-github-development-selftest.mjs': 'source cloud delivery evidence is source-only',
  'scripts/personal-data-records-selftest.mjs': 'personal data records are private source state',
  'scripts/codex-goal-native-compatibility-selftest.mjs': 'source goal benchmark evidence is source-only',
  'scripts/meaningful-testing-standard-flow-selftest.mjs': 'source testing contract fixtures are source-only',
  'scripts/prompt-governance-selftest.mjs': 'source Agent entry context is source-only',
  'scripts/git-topology-policy-selftest.mjs': 'source topology decision history is source-only',
  'scripts/devrules-lib/ui/work-product-premerge-audit-selftest.mjs': 'source delivery manifests are source-only',
  'scripts/experience-intake-data-contract-selftest.mjs': 'source experience decision history is source-only',
  'scripts/network-troubleshooting-selftest.mjs': 'source workrules system-map context is source-only',
  'scripts/devrules-lib/knowledge-compiler/module-selftest.mjs': 'source knowledge compiler fixtures are source-only',
  'scripts/short-story-docx-template-selftest.mjs': 'source content template coverage is source-only',
  'scripts/activation-health-selftest.mjs': 'source activation incident registry is source-only',
  'scripts/personal-data-manifest-selftest.mjs': 'personal data manifest is private source state',
  'scripts/intelligence-kernel-module-selftest.mjs': 'source intelligence-kernel acceptance docs are source-only',
  'scripts/design-hub-knowledge-cli-selftest.mjs': 'source Design Hub knowledge fixture is source-only',
  'scripts/visual-style-reconstruction-selftest.mjs': 'source visual evaluation corpus is source-only',
  'scripts/retrospective-selftest.mjs': 'source runtime configuration is source-only',
  'scripts/host-companion-process-audit-selftest.mjs': 'host companion policy is device configuration',
  'scripts/workrules-office-routing-selftest.mjs': 'source workrules acceptance docs are source-only',
  'scripts/delivery-validation-lanes-full-selftest.mjs': 'source validation-lane corpus is source-only',
  'scripts/pi-clean-room-diagnostic-selftest.mjs': 'source clean-room diagnostic reference is source-only',
  'scripts/agent-access-mode-authorization-selftest.mjs': 'developer access registry is private source state',
  'scripts/repository-self-model/user-communication-contract-selftest.mjs': 'source Agent and system-map context is source-only',
  'scripts/routing-surface-parity-selftest.mjs': 'source routing authority surface is source-only',
  'scripts/design-image-style-evaluation-selftest.mjs': 'source visual evaluation corpus is source-only',
  'scripts/project-truth-command-selftest.mjs': 'source project-truth assertions are source-only',
  'scripts/dashboard-snapshot-selftest.mjs': 'source snapshot runtime configuration is source-only',
  'scripts/design-visual-knowledge-selftest.mjs': 'source visual knowledge corpus is source-only',
  'scripts/design-hub-cli-selftest.mjs': 'source Design Hub CLI fixture is source-only',
  'scripts/repository-self-model/workrules-domain-selftest.mjs': 'source README and system-map context is source-only',
  'scripts/behavior-evaluation-contract-selftest.mjs': 'source behavior-evaluation corpus is source-only',
  'scripts/apple-signing-registry-selftest.mjs': 'source signing registry is device/private state',
  'scripts/workrules-office-procedures-selftest.mjs': 'source workrules acceptance docs are source-only',
  'scripts/intelligence-kernel-growth-inventory-selftest.mjs': 'source intelligence-kernel inventory is source-only',
  'scripts/design-hub-knowledge-real-catalog-selftest.mjs': 'source Design Hub catalog is source-only',
  'scripts/delivery-validation-lanes-phase4-selftest.mjs': 'source validation-lane phase-4 evidence is source-only',
});

const EXPLICIT_DEPENDENCIES = Object.freeze({
  // Hermes and WorkBuddy are executed by this existing aggregate, not as
  // additional discovery entries.
  'scripts/host-capability-contract-selftest.mjs': ['integrations/hermes-host/', 'integrations/workbuddy-host/'],
  // The CLI entry runs its dispatcher at module load and the legacy dispatcher
  // has no exports, so neither can be imported by a test: this aggregate
  // executes them as subprocesses instead, which the static import closure
  // cannot see. Undeclared, a one-line change to either file resets selection
  // to the entire suite. The help module needs no entry here because the
  // aggregate imports it directly.
  'scripts/cli-command-registry-selftest.mjs': ['scripts/devrules.mjs', 'scripts/devrules-legacy.mjs'],
  'integrations/book-to-skill/selftest.mjs': ['integrations/book-to-skill/'],
  'scripts/routing-catalog-selftest.mjs': ['routing/', 'hooks/hooks.json'],
  'scripts/routing-architecture-selftest.mjs': ['routing/', 'hooks/hooks.json'],
  'scripts/routing-surface-parity-selftest.mjs': ['routing/', 'hooks/hooks.json'],
  'scripts/workflow-critical-contracts-selftest.mjs': ['routing/', 'hooks/hooks.json'],
  'scripts/capability-module-engine-selftest.mjs': ['modules/', 'scripts/devrules-lib/modules/'],
  'scripts/capability-module-archetypes-selftest.mjs': ['modules/', 'scripts/devrules-lib/modules/', 'hooks/host-capability-contract.mjs', 'hooks/host-capability-profiles.mjs', 'hooks/host-capability-registry.mjs'],
  'scripts/capability-module-pi-parity-selftest.mjs': ['modules/', 'scripts/devrules-lib/modules/', 'scripts/devrules-lib/project-memory/', 'scripts/devrules-lib/goal/', 'hooks/host-capability-contract.mjs', 'hooks/host-capability-profiles.mjs', 'hooks/pi-module-', 'hooks/pi-global-extension-index.ts'],
  'scripts/capability-module-adoption-lifecycle-selftest.mjs': ['modules/', 'scripts/devrules-lib/modules/', 'scripts/devrules-lib/external-capability-', 'scripts/devrules-lib/capability-lifecycle-'],
  'scripts/module-command-selftest.mjs': ['modules/', 'scripts/devrules-lib/modules/', 'scripts/devrules-lib/module-command.mjs'],
  'scripts/ios-app-install-selftest.mjs': ['scripts/ios-app-install.mjs'],
  'scripts/ios-physical-device-profile-selftest.mjs': ['scripts/ios-physical-device-profile.mjs'],
  'scripts/global-devrules-selftest.mjs': ['templates/', 'hooks/'],
  'scripts/cursor-agent-integration-selftest.mjs': ['hooks/cursor-global-routing-hook.mjs', 'hooks/cursor-agent-global-orientation.mjs'],
  'scripts/devrules-sync-selftest.mjs': [
    'templates/', 'hooks/', 'template.json',
    'scripts/devrules.mjs', 'scripts/devrules-legacy.mjs',
    'scripts/devrules-lib/template-sync',
    'rules/update-convention.md', 'rules/shared-source-safety.md',
    'workflows/git-multi-device-sync', 'workflows/devrules-template-promotion.md',
  ],
  'scripts/design-selftest.mjs': [
    'design-', 'design-hub/', 'scripts/design-', 'scripts/design-lib/',
    'rules/design-agent-rules.md', 'workflows/design-',
  ],
  'scripts/governance-v3-selftest.mjs': ['rules/', 'workflows/', 'routing/'],
  // The truth ratchet reads every rules/workflows frontmatter and the compiled
  // gate registry at run time; no import edge exists for a changed declaration.
  'scripts/governance-truth-selftest.mjs': ['rules/', 'workflows/', 'hooks/gate-registry.json'],
  // The resident-entry budget and route read-cost ratchet measure the files a
  // route makes the Agent read, so any change to those bodies must rerun them.
  'scripts/activation-health-selftest.mjs': ['always-readme.md', 'routing/', 'rules/', 'workflows/', 'modules/'],
  'scripts/decision-reliability-selftest.mjs': [
    'always-readme.md',
    'rules/first-principles-development.md',
    'scripts/blocker-resolution-governance-selftest.mjs',
    'scripts/devrules-lib/agent-execution-contract.mjs',
    'scripts/agent-execution-contract-selftest.mjs',
    'scripts/devrules-lib/progress-convergence.mjs',
    'scripts/progress-convergence-selftest.mjs',
  ],
  'scripts/meaningful-testing-standard-flow-selftest.mjs': [
    'rules/meaningful-testing.md',
    'workflows/meaningful-testing.md',
    'rules/code-quality.md',
    'scripts/devrules-lib/test-evidence-',
    'scripts/devrules-lib/testing-command.mjs',
    'scripts/devrules-lib/template-sync-transaction.mjs',
    'scripts/test-evidence-audit.mjs',
    'scripts/test-evidence-audit-selftest.mjs',
    'scripts/testing-command-selftest.mjs',
    'scripts/template-sync-test-compatibility-selftest.mjs',
  ],
});

export function selftestProfile(file) {
  const resourceClass = BENCHMARK.test(file) ? 'benchmark' : HEAVY.test(file) ? 'heavy' : PROCESS.test(file) ? 'process' : 'hermetic';
  const exclusiveKeys = [];
  if (file.endsWith('run-selftests-selftest.mjs')) exclusiveKeys.push('parent-process-signals');
  if (file.includes('devrules-sync')) exclusiveKeys.push('git-fixture-farm');
  if (/(?:simulator|emulator)/.test(file)) exclusiveKeys.push('virtual-device-fixtures');
  if (resourceClass === 'benchmark') exclusiveKeys.push('performance-benchmark');
  return {
    resourceClass,
    isolation: 'owned-process-group',
    timeoutMs: file.endsWith('devrules-sync-selftest.mjs') ? 15 * 60_000 : 5 * 60_000,
    exclusiveKeys,
    weight: resourceClass === 'benchmark' || FULL_CAPACITY.test(file) ? 4 : resourceClass === 'heavy' ? 2 : 1,
    suite: resourceClass === 'benchmark' || resourceClass === 'heavy' || FULL_ONLY.test(file) ? 'full' : 'fast',
    dependencies: EXPLICIT_DEPENDENCIES[file] || [],
    projectScope: PROJECT_SOURCE_ONLY[file] ? 'source-only' : 'portable',
    projectScopeReason: PROJECT_SOURCE_ONLY[file] || '',
  };
}

export function auditSelftestCatalog(files) {
  const issues = [];
  const profiles = files.map((file) => ({ file, ...selftestProfile(file) }));
  for (const profile of profiles) {
    if (!['hermetic', 'process', 'heavy', 'benchmark'].includes(profile.resourceClass)) issues.push(`${profile.file}: invalid resourceClass`);
    if (!profile.isolation) issues.push(`${profile.file}: isolation is required`);
    if (!Number.isFinite(profile.timeoutMs) || profile.timeoutMs < 100) issues.push(`${profile.file}: timeoutMs is invalid`);
    if (!Array.isArray(profile.exclusiveKeys)) issues.push(`${profile.file}: exclusiveKeys must be an array`);
    if (!['portable', 'source-only'].includes(profile.projectScope)) issues.push(`${profile.file}: projectScope is invalid`);
    if (profile.projectScope === 'source-only' && !profile.projectScopeReason) issues.push(`${profile.file}: source-only tests need a reason`);
  }
  return { status: issues.length ? 'fail' : 'pass', profiles, issues };
}

export async function selectProjectSelftests(root, files) {
  const selected = [];
  const skipped = [];
  for (const file of files) {
    const profile = selftestProfile(file);
    if (profile.projectScope === 'source-only') {
      skipped.push({
        file,
        status: 'skipped',
        skipReason: 'source-only-selftest',
        skipDetails: profile.projectScopeReason,
        profile,
      });
      continue;
    }
    selected.push(file);
  }
  return { selected, skipped };
}

function importedSpecifiers(content) {
  return [...content.matchAll(/(?:import\s+(?:[^'";]+?\s+from\s+)?|export\s+[^'";]+?\s+from\s+|import\s*\()(['"])([^'"]+)\1/g)]
    .map((match) => match[2]);
}

async function dependencyClosure(root, entry, seen = new Set(), sources = new Map()) {
  const relative = entry.replaceAll(path.sep, '/');
  if (seen.has(relative)) return seen;
  seen.add(relative);
  if (!SCRIPT_IMPORT_SOURCE.test(relative)) return seen;
  const absolute = path.join(root, relative);
  if (!sources.has(relative)) sources.set(relative, await fs.readFile(absolute, 'utf8').catch(() => ''));
  const content = sources.get(relative);
  for (const specifier of importedSpecifiers(content)) {
    if (!specifier.startsWith('.')) continue;
    let resolved = path.relative(root, path.resolve(path.dirname(absolute), specifier)).replaceAll(path.sep, '/');
    if (!path.extname(resolved)) resolved += '.mjs';
    if (!resolved.startsWith('../')) await dependencyClosure(root, resolved, seen, sources);
  }
  return seen;
}

// Literal data references supplement imports and explicit dependencies.
// Markdown needs its repository path. For an existing document, indirect path
// constants/fixture writes do not consume its body: keep direct test references
// and helpers naming a reader API. Split/computed readers use explicit owners.
// Missing documents keep the broader path edges for deletion/rename coverage.
function referencesDataFile(closure, sources, changedFile, { entry, existingDocuments }) {
  if (SCRIPT_IMPORT_SOURCE.test(changedFile)) return false;
  const basename = path.posix.basename(changedFile);
  if (!/^[A-Za-z0-9][\w.-]*\.[A-Za-z0-9]+$/.test(basename)) return false;
  for (const file of closure) {
    const reference = changedFile.endsWith('.md') ? changedFile : basename;
    const content = sources.get(file);
    if (!content?.includes(reference)) continue;
    if (existingDocuments.has(changedFile) && file !== entry
      && !/\b(?:readFile(?:Sync)?|createReadStream|openSync)\b/.test(content)) continue;
    return true;
  }
  return false;
}

export async function selectAffectedSelftests(root, files, changedFiles) {
  const changed = [...new Set(changedFiles.map((file) => String(file).replaceAll(path.sep, '/').replace(/^\.\//, '')))].sort();
  if (!changed.length) return { mode: 'affected', files: [], changed, reason: 'no-changes', requiresExecution: false, uncoveredExecutableChanges: [] };
  const selected = [];
  const covered = new Set();
  const sources = new Map();
  const existingDocuments = new Set();
  for (const file of changed.filter((item) => item.endsWith('.md'))) {
    const stat = await fs.stat(path.join(root, file)).catch(() => null);
    if (stat?.isFile()) existingDocuments.add(file);
  }
  for (const file of files) {
    const closure = await dependencyClosure(root, file, new Set(), sources);
    const dependencies = selftestProfile(file).dependencies;
    const matches = changed.filter((item) => closure.has(item)
      || dependencies.some((prefix) => item === prefix || item.startsWith(prefix))
      || referencesDataFile(closure, sources, item, { entry: file, existingDocuments }));
    if (matches.length) {
      selected.push(file);
      for (const item of matches) covered.add(item);
    }
  }
  const generatedRoutingChange = changed.some((item) => item === 'hooks/hooks.json' || item.startsWith('routing/'));
  if (generatedRoutingChange) {
    for (const file of files.filter((item) => /(?:routing|workflow).*selftest\.mjs$/.test(item))) selected.push(file);
    for (const item of changed.filter((entry) => entry === 'hooks/hooks.json' || entry.startsWith('routing/'))) covered.add(item);
  }
  const uncoveredExecutableChanges = changed.filter((item) => (
    (EXECUTABLE_CHANGE.test(item) || /(?:^|\/)(?:Makefile|Dockerfile|Justfile)$/.test(item))
    && !covered.has(item)
  ));
  const unknownExecutableChange = uncoveredExecutableChanges.length > 0;
  return {
    mode: 'affected',
    files: unknownExecutableChange ? [...files] : [...new Set(selected)].sort(),
    changed,
    reason: unknownExecutableChange ? 'safe-full-fallback' : 'dependency-closure',
    requiresExecution: unknownExecutableChange || selected.length > 0,
    uncoveredExecutableChanges,
  };
}
