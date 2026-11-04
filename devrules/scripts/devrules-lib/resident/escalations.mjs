import crypto from 'node:crypto';
import fs from 'node:fs/promises';

import { atomicWriteFile } from '../safe-files.mjs';

export const ESCALATIONS_SCHEMA_VERSION = 1;
export const ESCALATIONS_RECORD_TYPE = 'devrules-resident-escalations';
export const ESCALATION_STATUSES = Object.freeze(['open', 'resolved', 'dismissed']);

function bounded(value, label, maxLength) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error(`${label} must be a string`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} exceeds ${maxLength} characters`);
  return text;
}

export function emptyEscalations(now = new Date()) {
  return {
    schemaVersion: ESCALATIONS_SCHEMA_VERSION,
    recordType: ESCALATIONS_RECORD_TYPE,
    updatedAt: new Date(now).toISOString(),
    escalations: [],
  };
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  if (!/^esc-[a-f0-9]{12}$/.test(id)) return null;
  const title = bounded(raw.title, 'title', 300);
  if (!title) return null;
  const status = ESCALATION_STATUSES.includes(raw.status) ? raw.status : 'open';
  return {
    id,
    title,
    detail: bounded(raw.detail, 'detail', 4000),
    source: bounded(raw.source, 'source', 200),
    status,
    createdAt: Number.isFinite(Date.parse(raw.createdAt || '')) ? raw.createdAt : '',
    notifiedAt: Number.isFinite(Date.parse(raw.notifiedAt || '')) ? raw.notifiedAt : '',
    resolvedAt: Number.isFinite(Date.parse(raw.resolvedAt || '')) ? raw.resolvedAt : '',
    resolution: bounded(raw.resolution, 'resolution', 1000),
  };
}

export function normalizeEscalations(raw, now = new Date()) {
  const fallback = emptyEscalations(now);
  if (!raw || typeof raw !== 'object') return fallback;
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== ESCALATIONS_SCHEMA_VERSION) return fallback;
  const escalations = Array.isArray(raw.escalations)
    ? raw.escalations.map(normalizeEntry).filter(Boolean).slice(0, 500)
    : [];
  return {
    schemaVersion: ESCALATIONS_SCHEMA_VERSION,
    recordType: ESCALATIONS_RECORD_TYPE,
    updatedAt: Number.isFinite(Date.parse(raw.updatedAt || '')) ? raw.updatedAt : fallback.updatedAt,
    escalations,
  };
}

export async function loadEscalations(paths, { now = new Date() } = {}) {
  try {
    const raw = JSON.parse(await fs.readFile(paths.escalationsPath, 'utf8'));
    return { record: normalizeEscalations(raw, now), exists: true, valid: true, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') return { record: emptyEscalations(now), exists: false, valid: true, error: '' };
    return {
      record: emptyEscalations(now),
      exists: true,
      valid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function saveEscalations(paths, record, now = new Date()) {
  record.updatedAt = new Date(now).toISOString();
  await atomicWriteFile(paths.escalationsPath, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  return record;
}

export function openEscalations(record) {
  return (record?.escalations || []).filter((entry) => entry.status === 'open');
}

function dedupeKey(title, source) {
  return `${title.trim().toLowerCase()}\u0000${source.trim().toLowerCase()}`;
}

// Ask-once semantics: an open item with the same title and source is the same
// question and never duplicates; a closed item may be raised again later.
export async function addEscalation(paths, { title, detail = '', source = '', now = new Date() } = {}) {
  const cleanTitle = bounded(title, 'title', 300);
  if (!cleanTitle) throw new Error('escalation requires a title');
  const cleanSource = bounded(source, 'source', 200);
  const loaded = await loadEscalations(paths, { now });
  const record = loaded.record;
  const key = dedupeKey(cleanTitle, cleanSource);
  const existing = openEscalations(record).find((entry) => dedupeKey(entry.title, entry.source) === key);
  if (existing) return { created: false, entry: existing, record };
  const entry = {
    id: `esc-${crypto.randomBytes(6).toString('hex')}`,
    title: cleanTitle,
    detail: bounded(detail, 'detail', 4000),
    source: cleanSource,
    status: 'open',
    createdAt: new Date(now).toISOString(),
    notifiedAt: '',
    resolvedAt: '',
    resolution: '',
  };
  record.escalations.push(entry);
  await saveEscalations(paths, record, now);
  return { created: true, entry, record };
}

export async function closeEscalation(paths, id, { status = 'resolved', note = '', now = new Date() } = {}) {
  if (!['resolved', 'dismissed'].includes(status)) throw new Error('close status must be resolved or dismissed');
  const loaded = await loadEscalations(paths, { now });
  const record = loaded.record;
  const entry = record.escalations.find((item) => item.id === id);
  if (!entry) return { closed: false, reason: 'not-found', record };
  if (entry.status !== 'open') return { closed: false, reason: `already-${entry.status}`, entry, record };
  entry.status = status;
  entry.resolvedAt = new Date(now).toISOString();
  entry.resolution = bounded(note, 'note', 1000);
  await saveEscalations(paths, record, now);
  return { closed: true, entry, record };
}

export async function markEscalationsNotified(paths, ids, now = new Date()) {
  const loaded = await loadEscalations(paths, { now });
  const record = loaded.record;
  let changed = 0;
  for (const entry of record.escalations) {
    if (!ids.includes(entry.id) || entry.notifiedAt) continue;
    entry.notifiedAt = new Date(now).toISOString();
    changed += 1;
  }
  if (changed > 0) await saveEscalations(paths, record, now);
  return changed;
}
