import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { redactRetrospectiveText } from '../retrospective-privacy.mjs';
import { atomicWriteFile, withFileLock } from '../safe-files.mjs';

const TYPE = 'devrules-resident-surprises';
export const SURPRISE_OUTCOMES = Object.freeze([
  'observe', 'task-only', 'knowledge-candidate', 'memory-candidate', 'mechanism-candidate', 'dismissed',
]);
const storePath = (paths) => path.join(paths.dataRoot, 'surprises.json');

function text(value, label, max = 1000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${label} must be non-empty text of at most ${max} characters`);
  }
  return redactRetrospectiveText(value, { maxChars: max }).text;
}

function evidence(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    throw new Error('evidence must contain 1–8 redacted references or observations');
  }
  return [...new Set(value.map((item) => text(item, 'evidence', 500)))].sort();
}

export function normalizeSurprise(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('event must be an object');
  if (typeof raw.repo !== 'string' || !/^[\p{L}\p{N}._-]{1,120}$/u.test(raw.repo)) {
    throw new Error('repo must be a repository name, not a path');
  }
  if (!['task', 'reusable', 'mechanism'].includes(raw.scope)) throw new Error('scope must be task, reusable or mechanism');
  return {
    repo: raw.repo,
    expectation: text(raw.expectation, 'expectation'),
    observed: text(raw.observed, 'observed'),
    correction: text(raw.correction, 'correction'),
    scope: raw.scope,
    evidence: evidence(raw.evidence),
  };
}

function eventId(event) {
  return createHash('sha256').update(JSON.stringify([
    event.repo, event.expectation, event.observed, event.correction, event.scope,
  ])).digest('hex').slice(0, 24);
}

function normalizeReview(raw) {
  if (!raw || !SURPRISE_OUTCOMES.includes(raw.outcome)) throw new Error('invalid review outcome');
  return {
    outcome: raw.outcome,
    rationale: text(raw.rationale, 'rationale'),
    evidence: evidence(raw.evidence),
    nextAction: text(raw.nextAction, 'nextAction'),
  };
}

// Unknown/corrupt state is never interpreted as an empty queue or overwritten.
export async function loadSurprises(paths) {
  let raw;
  try {
    const target = storePath(paths);
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('unsafe surprise store');
    raw = JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { schemaVersion: 1, recordType: TYPE, events: [] };
    throw new Error('surprise store is unreadable or invalid; preserved unchanged');
  }
  if (raw.schemaVersion !== 1 || raw.recordType !== TYPE || !Array.isArray(raw.events) || raw.events.length > 2000) {
    throw new Error('invalid surprise store schema; preserved unchanged');
  }
  const ids = new Set();
  const events = [];
  for (const entry of raw.events) {
    const event = normalizeSurprise(entry);
    if (entry.id !== eventId(event) || ids.has(entry.id)
      || !Number.isSafeInteger(entry.occurrences) || entry.occurrences < 1
      || !['pending', 'reviewed'].includes(entry.status)
      || !Number.isFinite(Date.parse(entry.createdAt)) || !Number.isFinite(Date.parse(entry.lastSeenAt))
      || (entry.status === 'reviewed' && (!entry.review || !Number.isFinite(Date.parse(entry.review.at))))
      || (entry.status === 'pending' && entry.review)) {
      throw new Error('invalid surprise event; preserved unchanged');
    }
    const review = entry.review ? { ...normalizeReview(entry.review), at: entry.review.at } : null;
    events.push({ ...event, id: entry.id, occurrences: entry.occurrences,
      createdAt: entry.createdAt, lastSeenAt: entry.lastSeenAt, status: entry.status, review });
    ids.add(entry.id);
  }
  return { schemaVersion: 1, recordType: TYPE, events };
}

async function mutateStore(paths, mutate) {
  await fs.mkdir(paths.dataRoot, { recursive: true, mode: 0o700 });
  return withFileLock(`${storePath(paths)}.lock`, async () => {
    const record = await loadSurprises(paths);
    const result = mutate(record);
    const content = `${JSON.stringify(record, null, 2)}\n`;
    if (Buffer.byteLength(content) > 16 * 1024 * 1024) throw new Error('surprise store capacity exceeded; preserved unchanged');
    await atomicWriteFile(storePath(paths), content, { mode: 0o600 });
    return result;
  }, { waitMs: 10_000, retryDelayMs: 25, staleMs: 120_000 });
}

export async function reportSurprise(paths, raw, { apply = false, now = new Date() } = {}) {
  const event = normalizeSurprise(raw);
  const id = eventId(event);
  const at = new Date(now).toISOString();
  if (!apply) return { applied: false, id, event };
  return mutateStore(paths, (record) => {
    const existing = record.events.find((item) => item.id === id);
    if (existing) {
      existing.occurrences += 1;
      existing.lastSeenAt = at;
      // Repeated reports do not reopen a settled judgment. Materially changed
      // expectations/results/corrections create a different event identity.
      existing.evidence = [...new Set([...existing.evidence, ...event.evidence])].sort().slice(0, 8);
      return { applied: true, created: false, id, status: existing.status };
    }
    if (record.events.length >= 2000) throw new Error('surprise store full; review/archive before adding events');
    record.events.push({ ...event, id, occurrences: 1, createdAt: at, lastSeenAt: at, status: 'pending', review: null });
    return { applied: true, created: true, id, status: 'pending' };
  });
}

export async function reviewSurprise(paths, id, raw, { apply = false, now = new Date() } = {}) {
  const review = { ...normalizeReview(raw), at: new Date(now).toISOString() };
  const update = (record) => {
    const entry = record.events.find((item) => item.id === id);
    if (!entry) throw new Error('surprise event not found');
    if (entry.status !== 'pending') throw new Error('surprise event already reviewed');
    if (apply) { entry.review = review; entry.status = 'reviewed'; }
    return { applied: apply, id, review };
  };
  return apply ? mutateStore(paths, update) : update(await loadSurprises(paths));
}

// Only the existing repository ledger supplies execution paths. Event text can
// neither pick a cwd nor opt a repository into unattended work.
export function surpriseMissions(understanding, events) {
  const missions = new Map((understanding.missions || []).map((item) => [item.repo, { ...item, evidence: [...item.evidence] }]));
  const known = new Map((understanding.localRepos || []).map((item) => [item.name, item.path]));
  for (const event of events.filter((item) => item.status === 'pending')) {
    const mission = missions.get(event.repo) || (known.has(event.repo)
      ? { repo: event.repo, path: known.get(event.repo), evidence: [], surpriseOnly: true }
      : null);
    if (!mission || (mission.surprises?.length || 0) >= 3) continue;
    mission.surprises = [...(mission.surprises || []), event];
    mission.evidence.push(`surprise:${event.id}`);
    missions.set(event.repo, mission);
  }
  return [...missions.values()];
}

export async function readSurpriseInput(file) {
  if (!file) throw new Error('--file is required; use a redacted JSON summary, never a transcript');
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024) throw new Error('input must be a regular JSON file smaller than 64 KiB');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}
