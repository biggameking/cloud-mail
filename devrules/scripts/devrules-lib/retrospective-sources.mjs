import fs from 'node:fs/promises';
import os from 'node:os';
import { sha256, stableRef } from './retrospective-privacy.mjs';
import { parseCodexUnit, parseClaudeUnit, parseFactoryUnit, parseGeminiUnit } from './retrospective-source-conversations.mjs';
import { parseOpenCodeUnit, parseCursorUnit } from './retrospective-source-stores.mjs';
import { parseAntigravitySqliteUnit, parseAntigravityLegacyUnit } from './retrospective-source-antigravity.mjs';
export { defaultRetrospectiveSourceDescriptors, discoverRetrospectiveSources } from './retrospective-source-discovery.mjs';
export { parseJsonl, recoverInterleavedJsonRecords } from './retrospective-source-jsonl.mjs';

async function lstat(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    return stat.isSymbolicLink() ? null : stat;
  } catch {
    return null;
  }
}

export async function fingerprintRetrospectiveUnit(unit) {
  const entries = [];
  const files = [];
  for (const file of unit.files) {
    const stat = await lstat(file);
    if (!stat || !stat.isFile()) continue;
    files.push({
      fileRef: stableRef('file', file),
      size: stat.size,
      mtimeMs: Math.trunc(stat.mtimeMs),
      dev: stat.dev,
      ino: stat.ino,
    });
    entries.push(unit.recordFingerprint
      ? [
          stableRef('file', file),
          stat.dev,
          stat.ino,
          unit.recordFingerprint,
        ]
      : [
          stableRef('file', file),
          stat.size,
          Math.trunc(stat.mtimeMs),
          stat.dev,
          stat.ino,
        ]);
  }
  return {
    fingerprint: `sha256:${sha256(JSON.stringify(entries))}`,
    backingFileCount: entries.length,
    byteCount: unit.recordFingerprint
      ? Number(unit.bubbleBytes || 0)
      : entries.reduce((sum, entry) => sum + entry[1], 0),
    files,
  };
}

export async function parseRetrospectiveUnit(unit, options = {}) {
  const parserOptions = {
    homeDir: options.homeDir || os.homedir(),
    maxChars: options.maxEvidenceChars || 600,
    includeProjectLabels: options.includeProjectLabels !== false,
    onEvent: options.onEvent,
    startOffset: options.startOffset,
    startRecordIndex: options.startRecordIndex,
    registryContext: options.registryContext,
    previousSession: options.previousSession,
  };
  if (unit.adapter === 'codex-jsonl') return parseCodexUnit(unit, parserOptions);
  if (unit.adapter === 'claude-jsonl') return parseClaudeUnit(unit, parserOptions);
  if (unit.adapter === 'factory-jsonl') return parseFactoryUnit(unit, parserOptions);
  if (unit.adapter === 'opencode-storage') return parseOpenCodeUnit(unit, parserOptions);
  if (unit.adapter === 'cursor-sqlite') return parseCursorUnit(unit, parserOptions);
  if (unit.adapter === 'antigravity-sqlite') return parseAntigravitySqliteUnit(unit, parserOptions);
  if (unit.adapter === 'antigravity-encrypted-protobuf') return parseAntigravityLegacyUnit(unit, parserOptions);
  if (['gemini-json', 'generic-agent-json', 'pi-jsonl'].includes(unit.adapter)) {
    return parseGeminiUnit(unit, parserOptions);
  }
  throw new Error(`unsupported retrospective adapter: ${unit.adapter}`);
}
