import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import {
  UI_SOURCE_AUTHORITY, planUiComponentSourcing, uiSourcingEarlyResult,
} from './ui-component-sourcing.mjs';
import {
  UI_BUNDLE_MAX_BYTES, inspectUiRegistryBundle, parseUiSnapshotJson, safeUiRelativePath,
} from './ui-registry-inspection.mjs';
import { readExternalCapabilityProviderCatalog } from './external-capability-provider-candidates.mjs';

export function uiComponentSourcingHelp() {
  return `node scripts/ui-component-sourcing.mjs

  plan --repo <project> --brief <json-file> [--input-root <directory>] [--json]
  inspect --repo <project> --bundle <json-file> [--input-root <directory>] [--json]
  --provider-catalog <devrules-relative-json>  Select a bounded catalog through the existing owner.
  --adoptions <json-file>                    Legacy observational array for plan, not execution authority.
  --now <ISO-time>                           Offline replay clock only, not a live-health attestation.

Without --input-root, relative inputs use the current working directory and
explicit absolute file paths remain supported. With --input-root, relative inputs
are resolved within that directory; all inputs are confined to it. No fetch, execution, installation,
project write or acceptance occurs. --apply and shell commands are unsupported.
`;
}
export function parseUiComponentSourcingArgs(argv) {
  const values = [...argv];
  const options = { action: 'help', repo: process.cwd(), inputRoot: null, brief: null,
    bundle: null, adoptions: null, providerCatalog: '', now: null, json: false };
  if (values[0] && !values[0].startsWith('-')) options.action = values.shift();
  const keys = { '--repo': 'repo', '--input-root': 'inputRoot', '--brief': 'brief', '--bundle': 'bundle',
    '--adoptions': 'adoptions', '--provider-catalog': 'providerCatalog', '--now': 'now' };
  const seen = new Set();
  while (values.length) {
    const token = values.shift();
    if (token === '--help' || token === '-h') { options.action = 'help'; continue; }
    if (token === '--json') { options.json = true; continue; }
    if (!Object.hasOwn(keys, token) || seen.has(token)) throw new Error('invalid-or-duplicate-option');
    const value = values.shift();
    if (!value || value.startsWith('-') || /[\x00-\x1f\x7f]/.test(value)) throw new Error('missing-or-invalid-option-value');
    options[keys[token]] = value; seen.add(token);
  }
  if (!['plan', 'inspect', 'help'].includes(options.action)) throw new Error('unknown-ui-source-action');
  if (options.action === 'plan' && (!options.brief || options.bundle)) throw new Error('plan-requires-only-brief');
  if (options.action === 'inspect' && (!options.bundle || options.brief || options.adoptions)) throw new Error('inspect-requires-only-bundle');
  if (options.now !== null) {
    if (!Number.isFinite(Date.parse(options.now))) throw new Error('invalid-replay-time');
    options.now = new Date(options.now).toISOString();
  }
  options.repo = path.resolve(options.repo);
  if (options.inputRoot !== null) options.inputRoot = path.resolve(options.inputRoot);
  return options;
}

function inputLocation(options, filename) {
  if (options.inputRoot !== null) {
    const relative = path.isAbsolute(filename) ? path.relative(options.inputRoot, filename) : filename;
    return { root: options.inputRoot, relative: relative.split(path.sep).join('/').replace(/^(?:\.\/)+/, '') };
  }
  const full = path.resolve(filename);
  // Explicit absolute input preserves the old public CLI without following child links.
  return path.isAbsolute(filename)
    ? { root: path.dirname(full), relative: path.basename(full) }
    : { root: process.cwd(), relative: filename.split(path.sep).join('/').replace(/^(?:\.\/)+/, '') };
}

/** Read a bounded regular JSON file under an explicitly selected root, without following links. */
export async function readUiSourcingInput(rootPath, relative, maxBytes = UI_BUNDLE_MAX_BYTES) {
  if (!safeUiRelativePath(relative) || !relative.endsWith('.json')) throw new Error('input-must-be-relative-json');
  let handle;
  try {
    const root = await fs.realpath(rootPath);
    if (!(await fs.stat(root)).isDirectory()) throw new Error('invalid-input-root');
    const segments = relative.split('/');
    let current = root;
    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('input-parent-is-not-canonical-directory');
    }
    const target = path.join(root, ...segments);
    const before = await fs.lstat(target);
    if (!before.isFile() || before.isSymbolicLink() || before.size > maxBytes) throw new Error('input-is-not-bounded-regular-file');
    handle = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    const opened = await handle.stat();
    if (!opened.isFile() || opened.size > maxBytes || opened.dev !== before.dev || opened.ino !== before.ino
      || await fs.realpath(target) !== target) throw new Error('input-changed-during-open');
    const buffer = Buffer.alloc(maxBytes + 1);
    let count = 0;
    while (count < buffer.length) {
      const { bytesRead } = await handle.read(buffer, count, buffer.length - count, count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    const after = await handle.stat();
    if (count > maxBytes || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) throw new Error('input-changed-or-exceeded-limit');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, count));
    return parseUiSnapshotJson(text, maxBytes);
  } catch (error) {
    // Host OS errors can include private paths. Only fixed diagnostic codes escape.
    if (error instanceof Error && /^[a-z][a-z0-9-]{1,100}$/.test(error.message)) throw error;
    throw new Error('input-unavailable-or-invalid');
  } finally { await handle?.close(); }
}

export async function runUiComponentSourcingCli(argv, io = {}, dependencies = {}) {
  const out = (text) => io.stdout?.(text);
  try {
    const options = parseUiComponentSourcingArgs(argv);
    if (options.action === 'help') { out(uiComponentSourcingHelp()); return { exitCode: 0 }; }
    const readInput = dependencies.readInput || readUiSourcingInput;
    const location = inputLocation(options, options.brief || options.bundle);
    const input = await readInput(location.root, location.relative,
      options.action === 'plan' ? 64 * 1024 : UI_BUNDLE_MAX_BYTES);
    let result;
    if (options.action === 'plan' && uiSourcingEarlyResult(input)) {
      result = planUiComponentSourcing({ brief: input });
    } else {
      const readCatalog = dependencies.readCatalog || readExternalCapabilityProviderCatalog;
      const { catalog } = await readCatalog(options.repo, options.providerCatalog);
      if (options.action === 'inspect') {
        result = inspectUiRegistryBundle({ catalog, bundle: input, now: options.now || dependencies.now?.() || new Date().toISOString() });
      } else {
        let adoption;
        if (options.adoptions) {
          const selected = inputLocation(options, options.adoptions);
          const records = await readInput(selected.root, selected.relative, UI_BUNDLE_MAX_BYTES);
          if (!Array.isArray(records) || records.length > 500) throw new Error('adoption-observation-array-invalid');
          adoption = { status: 'pass', adoptions: records };
        } else {
          // Default to the real project owner; explicit legacy arrays remain observations only.
          const readAdoption = dependencies.readAdoptionSnapshot || (await import('./external-capability-provider-command.mjs')).readExternalCapabilityAdoptionSnapshot;
          adoption = await readAdoption(options.repo);
        }
        result = adoption.status === 'blocked'
          ? { schemaVersion: 1, command: 'capability adoption ui-source plan', status: 'blocked', readOnly: true,
              candidates: [], adopted: [], reviewQueue: [], issues: ['project-adoption-authority-invalid'], authority: { ...UI_SOURCE_AUTHORITY } }
          : planUiComponentSourcing({ brief: input, catalog, adoptions: adoption.adoptions, now: options.now || dependencies.now?.() || new Date().toISOString() });
      }
    }
    if (options.adoptions) result.adoptionInput = 'explicit-observation-not-authority';
    if (options.now) result.clock = 'explicit-offline-replay-not-live-attestation';
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `UI source ${options.action}: ${result.status}; read-only, not installed or accepted.\n`);
    return { exitCode: ['blocked', 'BLOCKED'].includes(result.status) ? 1 : 0, result };
  } catch {
    io.stderr?.('ui-source error: invalid or unavailable input; inspect the scoped local files and documented schema.\n');
    return { exitCode: 1 };
  }
}
