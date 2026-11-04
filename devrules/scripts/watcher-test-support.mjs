import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runWatcherStoreCommand } from './devrules-lib/watcher-store.mjs';
import { digest } from './devrules-lib/watcher-contract.mjs';

// Synthetic independent oracle. Production hosts must supply their own actual
// readback/evaluation owner, not use this fixture as a verifier.
export async function fixture({ mission = 'test', criteria = ['Expected artifact exists'], maxAttempts = 3 } = {}) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'watcher-proof-'));
  const stateFile = path.join(root, 'private', 'missions.json');
  const artifact = path.join(root, 'artifact.txt');
  await fs.writeFile(artifact, 'independently observed result\n');
  let now = new Date('2026-09-22T00:00:00.000Z');
  const base = { stateFile, mission, apply: true };
  const services = {
    verifyEvidence: async (subject, { evidenceCandidate }) => {
      if (evidenceCandidate && evidenceCandidate !== artifact) throw new Error('unknown evidence source');
      const content = await fs.readFile(artifact, 'utf8');
      if (content !== 'independently observed result\n') return { decision: 'fail' };
      return { schemaVersion: 1, decision: 'pass', subjectDigest: subject.subjectDigest,
        criterionIds: subject.criterionIds, verifierId: 'fixture-evaluator', verifierContextId: crypto.randomUUID(),
        subjectRevision: digest(content), observedAt: now.toISOString(), expiresAt: new Date(+now + 60_000).toISOString(),
        evidence: [{ ref: artifact, digest: digest(content) }] };
    },
    reconcileEffects: async (subject) => ({ schemaVersion: 1, subjectDigest: subject.subjectDigest,
      outcome: 'not-applied', quiesced: true, observedAt: now.toISOString(), verifierContextId: crypto.randomUUID(),
      evidence: { ref: 'fixture:stopped-worker-no-effect', digest: digest('independent quiescence and absence fixture') } }),
  };
  const call = (command, options = {}, runtime = {}) => runWatcherStoreCommand(command, { ...base, now, ...options }, { now: () => now, ...runtime });
  await call('init', { objective: 'Create and verify the expected fixture artifact', criteria });
  const start = async () => { await call('start'); await call('enqueue', { item: 'work', title: 'Produce artifact', criterionIds: ['c1'], maxAttempts }); return (await call('tick')).dispatch; };
  return { root, stateFile, artifact, base, services, call, start, now: () => now,
    advance: (milliseconds) => { now = new Date(+now + milliseconds); },
    dispose: () => fs.rm(root, { recursive: true, force: true }) };
}

export function legacyFixture() {
  const at = '2026-09-05T00:00:00.000Z';
  const mission = { id: 'legacy', name: 'legacy', objective: 'Legacy product direction',
    objectiveDigest: 'sha256:unverified', goalRef: 'goal:legacy', status: 'completed',
    criteria: ['Expected artifact exists'], createdAt: at, updatedAt: at, nextItemSequence: 2,
    fence: 1, lease: null, workItems: [{ id: 'work', title: 'Legacy accepted task', status: 'completed',
      priority: 50, dependsOn: [], attempts: 1, maxAttempts: 3, createdAt: at, updatedAt: at,
      notBefore: '', waitUntil: '', lastError: '', evidence: 'unverified:legacy-prose' }], events: [] };
  const event = { schemaVersion: 1, sequence: 1, type: 'mission-created', at, previousHash: '', payload: { objectiveDigest: mission.objectiveDigest } };
  event.hash = `sha256:${crypto.createHash('sha256').update(JSON.stringify(event)).digest('hex')}`;
  mission.events.push(event);
  return { schemaVersion: 1, updatedAt: at, missions: [mission] };
}
