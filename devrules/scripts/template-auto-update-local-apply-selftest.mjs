#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptRoot = path.dirname(fileURLToPath(import.meta.url));

import './devrules-lib/template-auto-update-refresh.mjs';

const refresh = await fs.readFile(path.join(scriptRoot, 'devrules-lib', 'template-auto-update-refresh.mjs'), 'utf8');
const core = await fs.readFile(path.join(scriptRoot, 'devrules-lib', 'template-auto-update-core.mjs'), 'utf8');
assert.equal((core.match(/await convergeProjects\(/g) || []).length, 1,
  'current-release retries must continue to converge local projects');
assert.equal((core.match(/await convergeInstalledTemplateProjects\(/g) || []).length, 1,
  'new-release activation must delegate project convergence to the installed candidate');
assert.equal((core.match(/syncRegisteredTemplateProjects\(/g) || []).length, 1,
  'local project convergence must remain reachable from the standard updater');
assert.doesNotMatch(core, /projectPublicationCapable|publication-capable settlement lane/,
  'local template apply must not depend on repository publication authority');
assert.match(refresh, /global-devrules\.mjs'\), \['install', '--apply'\]/,
  'released-template activation must run the global asset installer');
assert.match(core, /observeAndRecordDeviceCommits/,
  'template apply must observe and record device-local authority commits');
assert.match(core, /deviceCommitIntegration: 'observe-and-record-only'/,
  'device-local authority commit handling must remain non-mutating');

const globalInstaller = await fs.readFile(path.join(scriptRoot, 'global-devrules-core.mjs'), 'utf8');
assert.match(globalInstaller, /installCodex[\s\S]*planCodexSubagentProfiles\(TEMPLATE_ROOT, codexHome, actions\)/,
  'the release apply path must automatically converge applicable Luna subagent profiles');

const command = await fs.readFile(path.join(scriptRoot, 'devrules-lib', 'template-auto-update-command.mjs'), 'utf8');
assert.doesNotMatch(command, /git\s+(?:commit|push)|projectPublicationCapable/,
  'the standard CLI and scheduler apply locally without committing or pushing repositories');
assert.match(command, /device-commit-ledger/,
  'the CLI must allow the device-local commit ledger path to be read or overridden explicitly');
assert.doesNotMatch(command, /allProjects|activityProjects/,
  'the standard CLI and scheduler must not forward legacy project-selection overrides');

const selection = await fs.readFile(path.join(scriptRoot, 'devrules-lib', 'template-auto-update-project-selection.mjs'), 'utf8');
assert.doesNotMatch(selection, /discoverRepositories|readProjectActivity|readProjectActivityHookHealth|legacyAllSelection|legacyActivitySelection/,
  'automatic apply must resolve projects only from the global maintenance registry');

process.stdout.write('template auto-update local apply selftest: PASS\n');
