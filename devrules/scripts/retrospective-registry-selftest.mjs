#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  retrospectiveStatus,
  runRetrospective,
} from './devrules-lib/retrospective-command.mjs';
import {
  buildRetrospectiveDeviceHealthReceipt,
  readRetrospectiveFleetHealth,
  validateRetrospectiveDeviceHealthReceipt,
} from './devrules-lib/retrospective-device-health.mjs';
import { retrospectiveProjectIdentity } from './devrules-lib/retrospective-project-context.mjs';
import { assertNoKnownSecrets, redactRetrospectiveText } from './devrules-lib/retrospective-privacy.mjs';
import { createRetrospectiveRegistryContext } from './devrules-lib/retrospective-registry.mjs';
import {
  readRetrospectiveState,
  retrospectivePaths,
} from './devrules-lib/retrospective-storage.mjs';

async function write(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, value);
}

function portfolio() {
  const device = (deviceId, runtimeDeviceIds = []) => ({
    recordId: deviceId,
    deviceProfile: { deviceId, displayName: deviceId, aliases: [], runtimeDeviceIds },
  });
  const project = (projectId, displayName, locations, aliases = []) => ({
    recordId: projectId,
    project: { projectId, displayName, aliases, locations },
  });
  return {
    status: 'pass',
    deviceProfiles: [device('mac-a', ['runtime-a']), device('mac-b'), device('mac-c')],
    projects: [
      project('alpha', 'Alpha', [
        { deviceId: 'mac-a', path: '/Users/fixture/Alpha' },
        { deviceId: 'mac-b', path: 'C:/Work/Alpha' },
      ]),
      project('same-one', 'Same One', [{ deviceId: 'mac-a', path: '/old/one/same' }], ['same']),
      project('same-two', 'Same Two', [{ deviceId: 'mac-b', path: 'D:/old/two/same' }], ['same']),
    ],
    events: [],
  };
}

function healthInput(registryContext, observedAt) {
  return {
    registryContext,
    coverageSources: [{ status: 'ready', counts: { malformed: 0 } }],
    sessions: {
      opaque: { registryMatch: { state: 'matched' }, privateFieldThatMustNotEscape: '/Users/private/session-one' },
    },
    ledgerSummary: {
      conversationUnitCount: 1,
      observingCount: 0,
      eligibleCount: 1,
      reviewedCount: 0,
      terminalCount: 1,
      scanCount: 1,
      reviewPassCount: 0,
    },
    observedAt,
    runtime: { templateId: 'jojonax/devrules', version: '5.43.0', revision: 254 },
    stateSchemaVersion: 2,
    pipelineSchemaVersion: 9,
    qualityStatus: 'pass',
    coverageComplete: true,
  };
}

async function main() {
  const registryContext = createRetrospectiveRegistryContext({
    portfolio: portfolio(),
    runtimeDeviceId: 'runtime-a',
  });
  assert.equal(registryContext.deviceBinding, 'bound');
  assert.equal(registryContext.logicalDeviceId, 'mac-a');

  const exact = registryContext.resolveProject('/Users/fixture/Alpha');
  assert.equal(exact.state, 'matched');
  assert.equal(exact.projectId, 'alpha');
  assert.equal(exact.matchBasis, 'exact-path');
  assert.equal(exact.conversationDeviceId, 'mac-a');

  const descendant = registryContext.resolveProject('/Users/fixture/Alpha/src/feature');
  assert.equal(descendant.projectId, 'alpha');
  assert.equal(descendant.matchBasis, 'path-ancestor');

  const windows = registryContext.resolveProject('c:\\WORK\\ALPHA');
  assert.equal(windows.projectId, 'alpha', 'historical Windows paths must map without macOS path.resolve corruption');
  assert.equal(windows.conversationDeviceId, 'mac-b');

  const ambiguous = registryContext.resolveProject('/retired/location/same');
  assert.equal(ambiguous.state, 'ambiguous');
  assert.equal(ambiguous.projectId, '');

  const identity = await retrospectiveProjectIdentity('/Users/fixture/Alpha/src', {
    registryContext,
    includeLabel: true,
  });
  assert.equal(identity.portfolioProjectId, 'alpha');
  assert.equal(identity.projectIdentityKind, 'portfolio-project');
  assert.equal(identity.projectLabel, 'Alpha');
  assert.match(identity.projectRef, /^portfolio-project-/);
  assert.match(identity.pathProjectRef, /^project-/);
  const historicalWindowsFallback = await retrospectiveProjectIdentity('Z:\\Retired\\Unknown');
  assert.equal(historicalWindowsFallback.projectIdentityKind, 'unknown');
  assert.equal(
    historicalWindowsFallback.projectRef,
    (await retrospectiveProjectIdentity('Z:/Retired/Unknown')).projectRef,
    'unregistered historical Windows paths must retain a host-independent private identity',
  );

  const unbound = createRetrospectiveRegistryContext({
    portfolio: portfolio(),
    runtimeDeviceId: 'unregistered-runtime',
  });
  assert.equal(unbound.deviceBinding, 'unbound');
  assert.match(unbound.runtimeDeviceRef, /^runtime-device-/);
  assert.equal(createRetrospectiveRegistryContext({
    runtimeDeviceId: 'runtime-a',
    registryRoot: '',
    env: {},
    homeDir: '/__devrules_missing_home__',
  }).portfolioStatus, 'unavailable');

  const receipt = buildRetrospectiveDeviceHealthReceipt(healthInput(registryContext, '2026-08-29T00:00:00.000Z'));
  assert.equal(validateRetrospectiveDeviceHealthReceipt(receipt).status, 'pass');
  const serialized = JSON.stringify(receipt);
  assert.doesNotMatch(serialized, /Users|privateFieldThatMustNotEscape|session-one/);
  assert.equal(receipt.deviceId, 'mac-a');
  assert.deepEqual(receipt.projectMapping, { matched: 1, unmatched: 0, ambiguous: 0, portfolioUnavailable: 0 });

  const truncatedPem = redactRetrospectiveText(
    'diagnostic output -----BEGIN PRIVATE KEY-----\nopaque-material-without-footer',
    { maxChars: 400 },
  );
  assert.match(truncatedPem.text, /<REDACTED:PEM>/);
  assert.doesNotMatch(truncatedPem.text, /BEGIN PRIVATE KEY|opaque-material/);
  assert.deepEqual(assertNoKnownSecrets(truncatedPem.text), []);

  const contaminated = { ...receipt, content: 'private transcript' };
  assert.equal(validateRetrospectiveDeviceHealthReceipt(contaminated).status, 'fail');

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-registry-'));
  try {
    const sharedHealthDir = path.join(tempRoot, 'shared-health');
    await write(path.join(sharedHealthDir, 'mac-a.json'), `${JSON.stringify(receipt)}\n`);
    const macBContext = createRetrospectiveRegistryContext({ portfolio: portfolio(), runtimeDeviceId: 'mac-b' });
    const macBReceipt = buildRetrospectiveDeviceHealthReceipt(healthInput(macBContext, '2026-08-01T00:00:00.000Z'));
    await write(path.join(sharedHealthDir, 'mac-b.json'), `${JSON.stringify(macBReceipt)}\n`);
    const fleet = await readRetrospectiveFleetHealth({
      registryContext,
      sharedHealthDir,
      now: '2026-08-29T00:00:00.000Z',
    });
    assert.equal(fleet.counts.current, 1);
    assert.equal(fleet.counts.offline, 1);
    assert.equal(fleet.counts.unknown, 1);

    const homeDir = path.join(tempRoot, 'home');
    const projectRoot = path.join(homeDir, 'Projects', 'alpha');
    const transcript = path.join(homeDir, '.codex', 'archived_sessions', 'alpha.jsonl');
    await write(transcript, `${[
      {
        timestamp: '2026-08-20T00:00:00.000Z',
        type: 'session_meta',
        payload: { id: 'private-session-id', cwd: projectRoot },
      },
      {
        timestamp: '2026-08-20T00:01:00.000Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ text: '请把重复步骤自动化。' }] },
      },
      {
        timestamp: '2026-08-20T00:02:00.000Z',
        type: 'event_msg',
        payload: { type: 'task_complete' },
      },
    ].map(JSON.stringify).join('\n')}\n`);
    const integrationPortfolio = portfolio();
    integrationPortfolio.projects[0].project.locations.push({ deviceId: 'mac-a', path: projectRoot });
    const dataRoot = path.join(tempRoot, 'data');
    const configRoot = path.join(tempRoot, 'config');
    const run = await runRetrospective({
      homeDir,
      dataRoot,
      configRoot,
      portfolio: integrationPortfolio,
      runtimeDeviceId: 'runtime-a',
      sharedHealthDir,
      backfill: true,
      apply: true,
      now: '2026-08-29T01:00:00.000Z',
    });
    assert.equal(run.registry.deviceBinding, 'bound');
    assert.equal(run.deviceHealth.projectMapping.matched, 1);
    assert.equal(run.fleetHealth.counts.current, 1);
    const state = await readRetrospectiveState(retrospectivePaths({ homeDir, dataRoot, configRoot }));
    const session = Object.values(state.sessions)[0];
    assert.equal(session.portfolioProjectId, 'alpha');
    assert.equal(session.conversationDeviceId, 'mac-a');
    assert.equal(session.registryMatch.state, 'matched');
    const storedHealth = JSON.parse(await fs.readFile(run.deviceHealthPath, 'utf8'));
    assert.equal(validateRetrospectiveDeviceHealthReceipt(storedHealth).status, 'pass');
    assert.doesNotMatch(JSON.stringify(storedHealth), /private-session-id|Projects|alpha\.jsonl/);
    const status = await retrospectiveStatus({
      homeDir,
      dataRoot,
      configRoot,
      portfolio: integrationPortfolio,
      runtimeDeviceId: 'runtime-a',
      sharedHealthDir,
      now: '2026-08-29T02:00:00.000Z',
    });
    assert.equal(status.registry.projectCount, 3);
    assert.equal(status.fleetHealth.counts.current, 1);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }

  console.log('retrospective registry and device health selftest: PASS');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
