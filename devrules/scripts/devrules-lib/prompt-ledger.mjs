// Device-local prompt interpretation ledger. It stores bounded structured
// summaries and an input digest, never raw text, transcripts, or local paths in
// project-facing output.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const PROMPT_LEDGER_SCHEMA_VERSION = 1;
export const PROMPT_LEDGER_DEFAULT_DAYS = 30;
export const PROMPT_LEDGER_DEFAULT_LIMIT = 200;

function ledgerRoot() {
  const configuredRoot = Reflect.get(process, 'env')?.DEVRULES_PROMPT_LEDGER_DIR;
  return configuredRoot
    || path.join(os.homedir(), '.local', 'share', 'devrules', 'prompt-middle-layer');
}

function dayFileName(at = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.jsonl`;
}

export function ledgerPathFor(at = new Date()) {
  return path.join(ledgerRoot(), dayFileName(at));
}

export function inputDigest(raw) {
  return `sha256:${crypto.createHash('sha256').update(String(raw || '')).digest('hex').slice(0, 24)}`;
}

function outcomeModeSummary(structured) {
  const mode = structured?.outcomeMode;
  if (!mode) return null;
  return {
    mode: mode.mode,
    basis: mode.basis,
    ...(mode.writeScope ? { writeScope: mode.writeScope } : {}),
    requiredPhases: Array.isArray(mode.requiredPhases) ? [...mode.requiredPhases] : [],
    terminalEvidence: Array.isArray(mode.terminalEvidence) ? [...mode.terminalEvidence] : [],
  };
}

function goalAlignmentSummary(structured) {
  const alignment = structured?.goalAlignment;
  if (!alignment) return null;
  const solutions = Array.isArray(alignment.solutionPreferences)
    ? alignment.solutionPreferences
    : [];
  const assumptions = Array.isArray(alignment.assumptions)
    ? alignment.assumptions
    : [];
  return {
    goalAnchorId: alignment.goalAnchorId,
    interpretationId: alignment.interpretationId,
    outcomeSource: alignment.outcomeSource,
    solutionPreferenceCount: solutions.length,
    requiredSolutionCount: solutions.filter((item) => item.strength === 'required').length,
    lockedConstraintCount: Array.isArray(alignment.lockedConstraints)
      ? alignment.lockedConstraints.length
      : 0,
    allowedChangeCount: Array.isArray(alignment.allowedChanges)
      ? alignment.allowedChanges.length
      : 0,
    nonGoalCount: Array.isArray(alignment.nonGoals) ? alignment.nonGoals.length : 0,
    assumptionCount: assumptions.length,
    highImpactAssumptionCount: assumptions
      .filter((item) => item.impactIfWrong === 'high').length,
  };
}

// outcome is the mutable extension point: append outcome/effectiveness only
// through the owning later workflow; this constructor never stores raw input.
export function buildLedgerRecord(structured, { inputDigestValue = '' } = {}) {
  const record = {
    schemaVersion: PROMPT_LEDGER_SCHEMA_VERSION,
    recordId: structured.recordId,
    at: new Date().toISOString(),
    modality: structured.modality,
    source: structured.source,
    intent: structured.intent || '',
    goals: structured.goals || [],
    constraints: structured.constraints || [],
    inputsCount: (structured.inputs || []).length,
    inputSha256: inputDigestValue || '',
    routeHints: structured.routeHints || { domain: 'unclassified', leafCandidates: [] },
    expectedSideEffects: structured.expectedSideEffects || [],
    hasVoiceFidelity: Boolean(structured.voiceFidelity),
    outcome: null,
  };
  const outcome = outcomeModeSummary(structured);
  if (outcome) record.outcomeMode = outcome;
  const alignment = goalAlignmentSummary(structured);
  if (alignment) record.goalAlignment = alignment;
  return record;
}

export function appendPromptRecord(record) {
  const dir = path.dirname(ledgerPathFor(new Date(record.at)));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, dayFileName(new Date(record.at)));
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`);
  fs.chmodSync(file, 0o600);
  return file;
}

export function listPromptRecords({
  sinceDays = PROMPT_LEDGER_DEFAULT_DAYS,
  limit = PROMPT_LEDGER_DEFAULT_LIMIT,
} = {}) {
  const root = ledgerRoot();
  if (!fs.existsSync(root)) return [];
  const cutoff = Date.now() - Number(sinceDays || 0) * 86400000;
  const records = [];
  for (const name of fs.readdirSync(root)) {
    if (!/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) continue;
    if (new Date(`${name.slice(0, 10)}T00:00:00`).getTime() < cutoff) continue;
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        records.push(JSON.parse(trimmed));
      } catch {
        // A corrupt line is isolated and cannot suppress later valid records.
      }
    }
  }
  records.sort((left, right) => (left.at < right.at ? 1 : -1));
  return records.slice(0, Number(limit) || PROMPT_LEDGER_DEFAULT_LIMIT);
}
