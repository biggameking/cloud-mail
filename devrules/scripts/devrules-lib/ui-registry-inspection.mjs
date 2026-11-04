/** Offline snapshot inspection only. Does not acquire, install, evaluate or copy components. */
import {
  UI_SOURCE_AUTHORITY, uiBytesDigest, uiDigest, uiExactObject, uiEvidenceRef, uiStringList,
} from './ui-component-sourcing.mjs';
import { validateExternalCapabilityProviderCatalog } from './external-capability-provider-contract.mjs';

const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const HASH = /^sha256:[a-f0-9]{64}$/;
const REF = /^[a-f0-9]{40}$/;
export const UI_SNAPSHOT_MAX_BYTES = 1024 * 1024;
export const UI_BUNDLE_MAX_BYTES = 4 * UI_SNAPSHOT_MAX_BYTES;
const ITEM_KEYS = ['$schema', 'name', 'type', 'title', 'description', 'author', 'dependencies', 'devDependencies', 'registryDependencies', 'files', 'tailwind', 'cssVars', 'css', 'envVars', 'font', 'docs', 'categories', 'meta'];
const SOURCE_TYPES = new Set(['registry:ui', 'registry:component', 'registry:lib', 'registry:hook', 'registry:block', 'registry:item', 'registry:page']);
const FILE_TYPES = new Set(['registry:ui', 'registry:component', 'registry:lib', 'registry:hook', 'registry:page']);
const NAMESPACES = Object.freeze({ beui: 'provider:starc007.ui-components', shadcn: 'provider:shadcn-ui.ui' });
const HOSTS = Object.freeze({
  'beautifului.dev': 'provider:slev12397.beautiful-ui', 'www.beautifului.dev': 'provider:slev12397.beautiful-ui',
  'beui.dev': 'provider:starc007.ui-components', 'www.beui.dev': 'provider:starc007.ui-components',
  'rareui.com': 'provider:swamimalode07.rare-ui', 'www.rareui.com': 'provider:swamimalode07.rare-ui',
  'ui.shadcn.com': 'provider:shadcn-ui.ui',
});

export function safeUiRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 400
    || !/^[A-Za-z0-9_./()\[\]-]+$/.test(value)) return false;
  return value.split('/').every((part) => part && part !== '.' && part !== '..'
    && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
function protectedPath(value) {
  return /(?:^|\/)(?:\.[^/]+|AGENTS\.md|CLAUDE\.md|GEMINI\.md|WARP\.md|package(?:-lock)?\.json|components\.json|bun\.lockb?|pnpm-lock\.yaml|yarn\.lock|(?:[^/]+\.)?config\.[^/]+|global(?:s)?\.css)(?:\/|$)/i.test(value);
}
export function validUiTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}

/** Preserve exact payload bytes, reject ambiguous keys and bound nesting before hashing. */
export function parseUiSnapshotJson(text, maxBytes = UI_SNAPSHOT_MAX_BYTES) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > maxBytes) throw new Error('json-size-exceeded');
  const stack = [];
  const token = /"(?:\\.|[^"\\])*"|[{}\[\]]/g;
  for (const match of text.matchAll(token)) {
    const part = match[0];
    if (part === '{' || part === '[') {
      if (stack.length >= 64) throw new Error('json-depth-exceeded');
      stack.push(part === '{' ? new Set() : null);
    } else if (part === '}' || part === ']') stack.pop();
    else if (stack.at(-1) instanceof Set) {
      let index = match.index + part.length;
      while (index < text.length && /[\t\n\r ]/.test(text[index])) index += 1;
      if (text[index] !== ':') continue;
      const key = JSON.parse(part);
      if (stack.at(-1).has(key)) throw new Error('duplicate-json-key');
      stack.at(-1).add(key);
    }
  }
  try { return JSON.parse(text); } catch { throw new Error('invalid-json-snapshot'); }
}
function snapshot(record, now) {
  uiExactObject(record, ['providerId', 'sourceRef', 'evidenceRef', 'observedAt', 'expiresAt', 'payload', 'sha256', 'address', 'rights'], 'snapshot');
  if (typeof record.payload !== 'string' || Buffer.byteLength(record.payload) > UI_SNAPSHOT_MAX_BYTES) throw new Error('snapshot-size-invalid');
  if (!HASH.test(record.sha256) || uiBytesDigest(record.payload) !== record.sha256) throw new Error('snapshot-digest-mismatch');
  if (!uiEvidenceRef(record.evidenceRef)) throw new Error('snapshot-evidence-missing');
  if (!validUiTimestamp(record.observedAt) || !validUiTimestamp(record.expiresAt)
    || Date.parse(record.observedAt) > Date.parse(now) || Date.parse(record.expiresAt) <= Date.parse(now)
    || Date.parse(record.expiresAt) <= Date.parse(record.observedAt)) throw new Error('snapshot-expired-or-invalid-time');
  return parseUiSnapshotJson(record.payload);
}

/** Bare names refer to shadcn, not the current repository. Dependencies never inherit refs. */
export function parseUiRegistryAddress(address) {
  if (typeof address !== 'string' || address.length > 350 || /[\s\x00-\x1f\x7f]/.test(address)) throw new Error('registry-address-invalid');
  if (SLUG.test(address)) return { providerId: 'provider:shadcn-ui.ui', slug: address, ref: null };
  const namespace = /^@([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(address);
  if (namespace && Object.hasOwn(NAMESPACES, namespace[1]) && SLUG.test(namespace[2])) return { providerId: NAMESPACES[namespace[1]], slug: namespace[2], ref: null };
  const github = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([a-z0-9-]+)#([a-f0-9]{40})$/.exec(address);
  if (github && SLUG.test(github[3])) return { providerId: `provider:${github[1].toLowerCase()}.${github[2].toLowerCase()}`, slug: github[3], ref: github[4] };
  let url;
  try { url = new URL(address); } catch { throw new Error('registry-address-unreviewed'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
    || !Object.hasOwn(HOSTS, url.hostname) || /[%\\]/.test(address)
    || address !== `${url.origin}${url.pathname}`
    || !/^\/r\/(?:[a-z0-9][a-z0-9._-]*\/){0,5}[a-z0-9-]+(?:\.json)?$/.test(url.pathname)) throw new Error('registry-address-unreviewed');
  const slug = url.pathname.split('/').at(-1).replace(/\.json$/, '');
  if (!SLUG.test(slug)) throw new Error('registry-slug-invalid');
  return { providerId: HOSTS[url.hostname], slug, ref: null };
}
function packageSpec(value) {
  if (typeof value !== 'string' || value.length > 180) throw new Error('package-spec-invalid');
  const match = /^((?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*)(?:@([0-9A-Za-z.^~*+<>=| -]+))?$/.exec(value);
  if (!match) throw new Error('package-spec-unreviewed');
  return { name: match[1], version: match[2] || null };
}
function resolveDeclaredTarget(target, aliases) {
  if (target === undefined) return null;
  if (typeof target !== 'string') throw new Error('declared-target-unsafe');
  const match = /^@(components|ui|lib|hooks)\/(.+)$/.exec(target);
  if (match) {
    const root = aliases[match[1]];
    if (!root || !safeUiRelativePath(root) || !safeUiRelativePath(match[2])) throw new Error('target-alias-unresolved');
    return `${root}/${match[2]}`;
  }
  const relative = target.startsWith('~/') ? target.slice(2) : target;
  if (!safeUiRelativePath(relative)) throw new Error('declared-target-unsafe');
  return relative;
}
function sourceSignals(content) {
  const signals = [];
  if (/\b(?:eval\s*\(|new\s+Function\s*\(|child_process|execSync\s*\(|spawnSync\s*\()/m.test(content)) signals.push('executable-source-review');
  if (/\b(?:fetch\s*\(|WebSocket\s*\(|sendBeacon\s*\(|XMLHttpRequest\b)|https?:\/\//m.test(content)) signals.push('network-or-external-asset-review');
  if (/(?:^|[;}])\s*(?::root|html|body)\b|@(?:import|tailwind|plugin)\b/m.test(content)) signals.push('global-style-or-plugin-review');
  if (/\b(?:document\.cookie|localStorage|sessionStorage|process\.env)\b/.test(content)) signals.push('data-access-review');
  if (/['"]use (?:client|server)['"]/.test(content)) signals.push('client-server-boundary-review');
  if (/\b(?:setInterval|requestAnimationFrame|addEventListener)\s*\(/.test(content)) signals.push('runtime-cleanup-review');
  if (/dangerouslySetInnerHTML|innerHTML\s*=/.test(content)) signals.push('raw-html-review');
  return signals;
}
function emptyReport() {
  return { schemaVersion: 1, command: 'capability adoption ui-source inspect', status: 'BLOCKED', readOnly: true,
    authority: { ...UI_SOURCE_AUTHORITY }, files: [], packages: [], effects: [], issues: [], review: [],
    networkRequests: 0, externalExecutions: 0, projectWrites: 0,
    sourceReviewRequired: true, visualEvidence: 'not-observed', productionAcceptance: 'not-observed',
    packageClosure: { status: 'not-observed', scope: 'direct-declarations-only' },
    inspectionLimit: 'Lexical hints are not a security scanner, npm resolver or provenance verifier.',
  };
}

export function inspectUiRegistryBundle({ catalog, bundle, now = new Date().toISOString() }) {
  const report = emptyReport();
  try {
    if (!validUiTimestamp(now)) throw new Error('inspection-time-invalid');
    if (validateExternalCapabilityProviderCatalog(catalog).length) throw new Error('provider-catalog-invalid');
    uiExactObject(bundle, ['schemaVersion', 'catalogDigest', 'requested', 'inventories', 'items', 'policy'], 'registry bundle');
    if (bundle.schemaVersion !== 1 || bundle.catalogDigest !== catalog.digest) throw new Error('bundle-catalog-binding-invalid');
    // The CLI already bounds raw bytes. This protects direct function callers too.
    parseUiSnapshotJson(JSON.stringify(bundle), UI_BUNDLE_MAX_BYTES);
    uiStringList(bundle.requested, 'requested', { max: 3, nonempty: true });
    for (const key of ['inventories', 'items']) if (!Array.isArray(bundle[key]) || !bundle[key].length || bundle[key].length > 50) throw new Error(`bundle-${key}-invalid`);
    const policy = bundle.policy;
    uiExactObject(policy, ['scope', 'designAuthorityRef', 'contentFixtureRef', 'targetRoots', 'aliases', 'mappings', 'existingPaths', 'installedPackages', 'dependencyPolicy', 'motionRuntime'], 'policy');
    if (policy.scope !== 'project-use') throw new Error('redistribution-outside-adapter-scope');
    if (!uiEvidenceRef(policy.designAuthorityRef) || !uiEvidenceRef(policy.contentFixtureRef)) throw new Error('project-evidence-missing');
    uiStringList(policy.targetRoots, 'targetRoots', { max: 8, nonempty: true });
    if (policy.targetRoots.some((root) => !safeUiRelativePath(root) || protectedPath(root))) throw new Error('target-roots-unsafe');
    uiStringList(policy.existingPaths, 'existingPaths', { max: 500 });
    if (policy.existingPaths.some((target) => !safeUiRelativePath(target))) throw new Error('existing-paths-invalid');
    uiExactObject(policy.aliases, ['components', 'ui', 'lib', 'hooks'], 'aliases');
    if (Object.values(policy.aliases).some((target) => !safeUiRelativePath(target) || protectedPath(target))) throw new Error('project-alias-unsafe');
    if (!policy.installedPackages || typeof policy.installedPackages !== 'object' || Array.isArray(policy.installedPackages)
      || Object.keys(policy.installedPackages).length > 500) throw new Error('installed-packages-invalid');
    for (const [name, version] of Object.entries(policy.installedPackages)) {
      if (packageSpec(name).name !== name || typeof version !== 'string' || !version || version.length > 80
        || /[\x00-\x1f\x7f]/.test(version)) throw new Error('installed-package-invalid');
    }
    if (!['existing-only', 'review-additions'].includes(policy.dependencyPolicy)) throw new Error('dependency-policy-invalid');
    if (!['none', 'css', 'motion', 'other'].includes(policy.motionRuntime)) throw new Error('motion-runtime-invalid');
    if (!Array.isArray(policy.mappings) || policy.mappings.length > 100) throw new Error('mappings-invalid');
    const mappings = new Map();
    for (const entry of policy.mappings) {
      uiExactObject(entry, ['address', 'sourcePath', 'targetPath'], 'mapping');
      parseUiRegistryAddress(entry.address);
      if (!safeUiRelativePath(entry.sourcePath) || !safeUiRelativePath(entry.targetPath)) throw new Error('mapping-path-unsafe');
      const key = `${entry.address}\0${entry.sourcePath}`;
      if (mappings.has(key)) throw new Error('mapping-duplicated');
      mappings.set(key, entry.targetPath);
    }
    const providers = new Map(catalog.providers.map((provider) => [provider.id, provider]));
    function validateBinding(record) {
      const provider = providers.get(record?.providerId);
      if (!provider || record.sourceRef !== provider.source.ref || !REF.test(record.sourceRef)) throw new Error('provider-source-drift');
      if (!provider.offers.some(({ capability }) => capability.id === 'frontend.component.source' && capability.version === 1)) throw new Error('provider-not-component-source');
      if (provider.health.status === 'suspended') throw new Error('provider-suspended');
      if (provider.health.status !== 'unknown' && (Date.parse(provider.health.expiresAt) <= Date.parse(now)
        || Date.parse(provider.health.checkedAt) > Date.parse(now))) throw new Error('provider-health-stale');
      return provider;
    }
    const inventories = new Map();
    for (const record of bundle.inventories) {
      validateBinding(record);
      if (inventories.has(record.providerId)) throw new Error('inventory-duplicated');
      const data = snapshot(record, now);
      if (!data || !Array.isArray(data.items) || data.items.length > 2000) throw new Error('inventory-items-invalid');
      const names = new Set();
      for (const item of data.items) {
        if (!item || !SLUG.test(item.name) || names.has(item.name)) throw new Error('inventory-slug-invalid');
        names.add(item.name);
      }
      inventories.set(record.providerId, names);
    }
    const items = new Map(); const logicalIds = new Set();
    for (const record of bundle.items) {
      const provider = validateBinding(record);
      const address = parseUiRegistryAddress(record.address);
      if (address.providerId !== record.providerId || (address.ref && address.ref !== record.sourceRef)) throw new Error('item-address-binding-invalid');
      const logicalId = `${record.providerId}:${record.sourceRef}:${address.slug}`;
      if (items.has(record.address) || logicalIds.has(logicalId)) throw new Error('item-identity-duplicated');
      logicalIds.add(logicalId);
      const item = snapshot(record, now);
      uiExactObject(item, ITEM_KEYS, 'registry item');
      if (!inventories.get(record.providerId)?.has(address.slug) || item.name !== address.slug) throw new Error('slug-not-in-current-inventory');
      if (!SOURCE_TYPES.has(item.type)) throw new Error('registry-type-outside-adapter-scope');
      if (!Array.isArray(item.files) || item.files.length > 100) throw new Error('registry-files-invalid');
      uiExactObject(record.rights, ['status', 'scope', 'evidenceRef', 'payloadDigest'], 'item rights');
      if (!['cleared', 'unknown', 'denied'].includes(record.rights.status)) throw new Error('item-rights-invalid');
      if (record.rights.status === 'denied') throw new Error('item-rights-denied');
      if (record.rights.status !== 'cleared' || record.rights.scope !== policy.scope
        || !uiEvidenceRef(record.rights.evidenceRef) || record.rights.payloadDigest !== record.sha256) report.review.push('item-rights-unverified');
      if (!provider.source.contentDigest || provider.health.status !== 'healthy') report.review.push('provider-health-unverified');
      // Reading a legitimate style field is useful; it must not imply theme mutation.
      for (const key of ['tailwind', 'cssVars', 'css', 'envVars', 'font']) if (Object.hasOwn(item, key)) {
        report.effects.push({ address: record.address, field: key, sha256: uiDigest(item[key]), applyAuthorized: false });
        report.review.push(['css', 'cssVars', 'tailwind'].includes(key) ? 'project-style-mapping-required' : 'environment-or-font-effect-review');
      }
      if (Object.hasOwn(item, 'docs') || Object.hasOwn(item, 'meta')) report.review.push('upstream-prose-is-untrusted-data');
      for (const key of ['dependencies', 'devDependencies', 'registryDependencies']) uiStringList(item[key] ?? [], key, { max: 60 });
      items.set(record.address, { record, item });
    }
    const visited = new Set(); const visiting = new Set(); const targets = new Set(); const packages = new Map();
    function visit(address, depth = 0) {
      if (depth > 12) throw new Error('registry-depth-exceeded');
      if (visiting.has(address)) throw new Error('registry-dependency-cycle');
      if (visited.has(address)) return;
      const found = items.get(address);
      if (!found) throw new Error('registry-dependency-unresolved');
      visiting.add(address);
      const { item } = found;
      for (const dependency of item.registryDependencies ?? []) { parseUiRegistryAddress(dependency); visit(dependency, depth + 1); }
      for (const file of item.files) {
        uiExactObject(file, ['path', 'type', 'target', 'content'], 'registry file');
        if (!safeUiRelativePath(file.path)) throw new Error('registry-source-path-unsafe');
        if (!FILE_TYPES.has(file.type) || typeof file.content !== 'string' || Buffer.byteLength(file.content) > UI_SNAPSHOT_MAX_BYTES) throw new Error('registry-file-unsupported');
        if (!/\.(?:[cm]?[jt]sx?|css)$/.test(file.path)) throw new Error('registry-file-extension-unsupported');
        if (protectedPath(file.path) && !/(?:^|\/)globals?\.css$/.test(file.path)) throw new Error('registry-source-path-unsafe');
        const declared = resolveDeclaredTarget(file.target, policy.aliases);
        if (declared && protectedPath(declared)) throw new Error('registry-protected-target');
        if (file.type === 'registry:page' && !declared) throw new Error('page-target-required');
        const target = mappings.get(`${address}\0${file.path}`);
        if (!target) throw new Error('project-target-mapping-missing');
        if (protectedPath(target) || !policy.targetRoots.some((root) => target.startsWith(`${root}/`))) throw new Error('project-target-outside-scope');
        if (!/\.(?:[cm]?[jt]sx?|css)$/.test(target)) throw new Error('project-target-extension-unsupported');
        if (declared && declared !== target) report.review.push('declared-target-remap-required');
        if (file.path.split('.').at(-1) !== target.split('.').at(-1)) report.review.push('file-transformation-review');
        if (targets.has(target.toLowerCase())) throw new Error('project-target-collision');
        targets.add(target.toLowerCase());
        if (policy.existingPaths.some((entry) => entry.toLowerCase() === target.toLowerCase())) report.review.push('existing-owner-manual-merge-required');
        report.review.push(...sourceSignals(file.content));
        if (report.files.length >= 100) throw new Error('registry-file-count-exceeded');
        report.files.push({ address, sourcePath: file.path, targetPath: target, sha256: uiBytesDigest(file.content), bytes: Buffer.byteLength(file.content) });
      }
      for (const key of ['dependencies', 'devDependencies']) for (const dependency of item[key] ?? []) {
        const spec = packageSpec(dependency);
        const installed = Object.hasOwn(policy.installedPackages, spec.name) ? policy.installedPackages[spec.name] : null;
        if (!installed && policy.dependencyPolicy === 'existing-only') throw new Error('new-package-outside-project-policy');
        if (!installed) report.review.push('new-package-review-required');
        else if (spec.version && spec.version !== installed) report.review.push('package-version-compatibility-review');
        if (['motion', 'framer-motion', '@react-spring/web', 'gsap'].includes(spec.name)
          && !(policy.motionRuntime === 'motion' && ['motion', 'framer-motion'].includes(spec.name))) report.review.push('motion-owner-conflict-review');
        report.review.push('npm-lockfile-and-transitive-review-required');
        packages.set(`${key}:${dependency}`, { spec: dependency, kind: key, installed });
      }
      visiting.delete(address); visited.add(address);
    }
    for (const address of bundle.requested) { parseUiRegistryAddress(address); visit(address); }
    if (visited.size !== items.size) throw new Error('unrequested-registry-items');
    if (mappings.size !== report.files.length) throw new Error('unused-target-mappings');
    if (!report.files.length) throw new Error('empty-source-closure');
    if (new Set(bundle.items.map(({ providerId }) => providerId)).size !== inventories.size) throw new Error('unrequested-inventories');
    report.packages = [...packages.values()].sort((a, b) => `${a.kind}:${a.spec}`.localeCompare(`${b.kind}:${b.spec}`));
    report.review = [...new Set(report.review)].sort();
    report.status = report.review.length ? 'NEEDS_REVIEW' : 'INSPECTED';
    report.catalogDigest = catalog.digest; report.bundleDigest = uiDigest(bundle); report.observedAt = now;
    report.expiresAt = [...bundle.items, ...bundle.inventories].map(({ expiresAt }) => expiresAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    report.inputs = bundle.items.map(({ address, sha256, sourceRef, evidenceRef }) => ({ address, sha256, sourceRef, evidenceRef }));
    report.inventories = bundle.inventories.map(({ providerId, sha256, sourceRef, evidenceRef }) => ({ providerId, sha256, sourceRef, evidenceRef }));
    report.note = 'INSPECTED is not security, license, provenance, install or product approval. Acquisition and project owners must verify the referenced evidence and actual target filesystem.';
  } catch (error) {
    report.status = 'BLOCKED'; report.files = []; report.packages = []; report.effects = []; report.review = [];
    // Only our bounded diagnostic vocabulary may be exposed, never arbitrary caught messages.
    report.issues = [error instanceof Error && /^[a-z][a-z0-9-]{1,100}$/.test(error.message)
      ? error.message : 'invalid-inspection-input'];
  }
  return report;
}
