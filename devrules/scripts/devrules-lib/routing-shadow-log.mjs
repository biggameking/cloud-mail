import fs from 'node:fs';
import path from 'node:path';

// Shadow comparison of Agent leaf selection against the lexical router. A
// record stores route ids and a prompt digest only, never prompt text. Writing
// is a device opt-in: DEVRULES_ROUTING_SHADOW_LOG names the JSONL file.
export const ROUTING_SHADOW_LOG_ENV = 'DEVRULES_ROUTING_SHADOW_LOG';
export const ROUTING_SHADOW_SCHEMA_VERSION = 1;

function catalogIdentity(root) {
  try {
    const template = JSON.parse(fs.readFileSync(path.join(root, 'template.json'), 'utf8'));
    return { version: template.version || null, revision: template.revision ?? null };
  } catch {
    return { version: null, revision: null };
  }
}

export function routingShadowRecord(result, { root, recordedAt = new Date().toISOString() } = {}) {
  const selection = result?.receipt?.agentSelection;
  if (selection?.status !== 'agent-selected') return null;
  return {
    schemaVersion: ROUTING_SHADOW_SCHEMA_VERSION,
    recordedAt,
    catalog: catalogIdentity(root),
    promptDigest: result.inputProvenance?.interpretedPromptDigest || null,
    promptSelection: selection.mode,
    lexicalSelected: selection.lexicalSelected,
    agentSelected: selection.selected.map(({ id }) => id),
    hardSelected: selection.hardSelected,
    explicitNone: selection.explicitNone,
    unknown: selection.unknown,
    agreement: selection.agreement,
    added: selection.added,
    removed: selection.removed,
  };
}

export function appendRoutingShadowRecord(result, { root, env = process.env, recordedAt } = {}) {
  const logPath = String(env[ROUTING_SHADOW_LOG_ENV] || '').trim();
  if (!logPath) return { status: 'disabled' };
  const record = routingShadowRecord(result, { root, recordedAt });
  if (!record) return { status: 'no-agent-selection' };
  const target = path.resolve(logPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.appendFileSync(target, `${JSON.stringify(record)}\n`);
  return { status: 'appended', path: target };
}

export function summarizeRoutingShadowLog(text) {
  const records = String(text || '').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    .filter((record) => record?.schemaVersion === ROUTING_SHADOW_SCHEMA_VERSION);
  const count = (predicate) => records.filter(predicate).length;
  const tally = (key) => {
    const counts = {};
    for (const record of records) for (const id of record[key] || []) counts[id] = (counts[id] || 0) + 1;
    return Object.entries(counts).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .map(([id, total]) => ({ id, count: total }));
  };
  return {
    schemaVersion: ROUTING_SHADOW_SCHEMA_VERSION,
    records: records.length,
    agree: count((record) => record.agreement === 'agree'),
    disagree: count((record) => record.agreement === 'disagree'),
    explicitNone: count((record) => record.explicitNone),
    unknownSelections: count((record) => record.unknown?.length > 0),
    catalogs: [...new Set(records.map(({ catalog }) => `${catalog?.version ?? '?'}#${catalog?.revision ?? '?'}`))],
    addedByAgent: tally('added'),
    removedByAgent: tally('removed'),
  };
}
