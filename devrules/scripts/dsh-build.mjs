#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'scripts', 'devrules-lib');
const TARGET = path.join(ROOT, 'integrations', 'deepseek-harness', 'package', 'lib');
const FILES = [
  'goal/accounting.mjs',
  'goal/execution-transfer.mjs',
  'goal/autonomy-events.mjs',
  'goal/blocker-decision.mjs',
  'goal/constraint-admission.mjs',
  'goal/orchestrator-autonomy.mjs',
  'goal/continuation.mjs',
  'goal/contract.mjs',
  'goal/evidence-gate.mjs',
  'goal/index.mjs',
  'goal/managed-run.mjs',
  'goal/orchestrator.mjs',
  'goal/product-delta.mjs',
  'goal/progress-guard.mjs',
  'goal/replay.mjs',
  'goal/state-machine.mjs',
  'goal/state-machine-support.mjs',
  'goal/event-creators.mjs',
  'goal/strict-claims.mjs',
  'goal/tool-visibility.mjs',
  'goal/ui-acceptance.mjs',
  'goal/waiting.mjs',
  'orchestration/contract.mjs',
  'orchestration/graph.mjs',
  'orchestration/index.mjs',
  'orchestration/runtime.mjs',
  'orchestration/runtime-support.mjs',
  'orchestration/schema.mjs',
  'orchestration/store.mjs',
  'orchestration/workspace.mjs',
  'progress-convergence.mjs',
  'safe-files.mjs',
];

await fs.rm(TARGET, { recursive: true, force: true });
for (const relativePath of FILES) {
  const source = path.join(SOURCE, relativePath);
  const target = path.join(TARGET, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, await fs.readFile(source, 'utf8'), 'utf8');
}
// Global hooks share the canonical owner-aware lock without an installation-time parent dependency.
await fs.copyFile(path.join(SOURCE, 'safe-files.mjs'), path.join(ROOT, 'hooks', 'safe-files.mjs'));
process.stdout.write(`${JSON.stringify({ status: 'built', target: TARGET, files: FILES }, null, 2)}\n`);
