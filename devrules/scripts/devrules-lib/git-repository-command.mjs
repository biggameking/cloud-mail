import path from 'node:path';
import fs from 'node:fs/promises';
import { recordCarryOver } from './git-carry-over.mjs';

import { currentDeviceId } from './device-registry.mjs';
import { createHandoffRecord, inspectGitRepository, tidyMergedLanes } from './git-repository.mjs';
import { output } from './cli-io.mjs';

export async function commandRepoPreflight(options) {
  if (!options.repo) throw new Error('repo preflight requires --repo <dir>');
  const result = await inspectGitRepository(path.resolve(String(options.repo)), {
    fetch: options.fetch === true,
    expectedSha: options['expect-sha'] || '',
    expectedRemote: options['expect-remote'] || '',
    requireFullHistory: options['require-full-history'] === true,
  });
  output(result, options, (data) => {
    console.log(`Git preflight: ${data.repo}`);
    console.log(`State: ${data.state}`);
    console.log(`Branch: ${data.branch || 'DETACHED'} -> ${data.upstream || 'NO UPSTREAM'}`);
    console.log(`Commit: ${data.head || 'unknown'} (ahead=${data.ahead || 0}, behind=${data.behind || 0}, dirty=${data.dirtyCount || 0})`);
    if (!data.fetch?.attempted) console.log('Remote freshness: unchecked (rerun with --fetch before cross-device work)');
    for (const reason of data.reasons || []) console.log(`- ${reason}`);
    for (const action of data.actions || []) console.log(`  action: ${action}`);
  });
}

export async function commandRepoTidyLanes(options) {
  if (!options.repo) throw new Error('repo tidy-lanes requires --repo <dir>');
  const result = await tidyMergedLanes(path.resolve(String(options.repo)), {
    apply: options.apply === true,
    fetch: options.fetch === true,
  });
  output(result, options, (data) => {
    console.log(`Lane tidy: ${data.repo} (${data.apply ? 'applied' : 'dry-run'})`);
    for (const branch of data.removed) console.log(`- removed ${branch}`);
    for (const branch of data.pending) console.log(`- would remove ${branch}`);
    for (const entry of data.kept) console.log(`- kept ${entry.branch}: ${entry.reason}`);
  });
}

export async function commandRepoHandoff(options) {
  if (!options.repo) throw new Error('repo handoff requires --repo <dir>');
  const result = await createHandoffRecord(path.resolve(String(options.repo)), {
    fetch: options.fetch === true,
    allowStale: options['allow-stale'] === true,
    expectedRemote: options['expect-remote'] || '',
    requireFullHistory: options['require-full-history'] === true,
    deviceId: currentDeviceId(),
  });
  output(result, options, (data) => {
    console.log(`Git handoff: ${data.ready ? 'ready' : 'blocked'}`);
    console.log(`Branch: ${data.branch || 'DETACHED'}`);
    console.log(`Commit: ${data.commit || 'unknown'}`);
    for (const reason of data.reasons || []) console.log(`- ${reason}`);
    if (data.ready) console.log(`Next device: ${data.nextDeviceCommand}`);
  });
}

export async function commandRepoCarryOver(options) {
  if (!options.repo) throw new Error('repo carry-over requires --repo <dir>');
  let decisions = [];
  if (options.input) {
    const stat = await fs.lstat(String(options.input));
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('invalid carry-over decision input');
    const input = JSON.parse(await fs.readFile(String(options.input), 'utf8'));
    if (input.schemaVersion !== 1 || !Array.isArray(input.decisions)) throw new Error('expected schemaVersion 1 and decisions');
    decisions = input.decisions;
  }
  const result = await recordCarryOver(path.resolve(String(options.repo)), {
    fetch: options.fetch === true, apply: options.apply === true, deviceId: currentDeviceId(), decisions,
  });
  output(result, options, (data) => {
    console.log(`Carry-over: ${data.settlement}; outstanding=${data.outstandingCount}; saved=${data.applied}`);
    console.log(`Coverage: local=${data.coverage.local}; remote=${data.coverage.remote}; PR=${data.coverage.pullRequests}; other devices=${data.coverage.otherDevices}`);
    for (const item of data.items.filter((entry) => entry.disposition !== 'released')) console.log(`${item.kind} ${item.locator}: backup=${item.remoteCopy}; ${item.disposition}; ${item.observed ? 'observed' : 'not currently observed'}`);
  });
}
