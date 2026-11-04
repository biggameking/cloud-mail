import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';

export async function parseJsonl(filePath, onRecord, options = {}) {
  const startOffset = Math.max(0, Number(options.startOffset || 0));
  const startRecordIndex = Math.max(0, Number(options.startRecordIndex || 0));
  const stream = createReadStream(filePath, { start: startOffset });
  let recordCount = 0;
  let malformedCount = 0;
  let pending = Buffer.alloc(0);
  let pendingMalformed = null;
  let streamOffset = startOffset;
  let checkpointOffset = startOffset;
  const flushMalformed = () => {
    if (!pendingMalformed) return;
    malformedCount += 1;
    if (pendingMalformed.terminated) checkpointOffset = pendingMalformed.nextOffset;
    pendingMalformed = null;
  };
  const emitRecord = async (record) => {
    await onRecord(record, startRecordIndex + recordCount);
    recordCount += 1;
  };
  const acceptLine = async (lineBuffer, terminated) => {
    const line = lineBuffer.toString('utf8').replace(/\r$/, '');
    const nextOffset = streamOffset + lineBuffer.length + (terminated ? 1 : 0);
    streamOffset = nextOffset;
    if (!line.trim()) {
      flushMalformed();
      checkpointOffset = nextOffset;
      return;
    }
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      if (pendingMalformed) {
        const recovered = recoverInterleavedJsonRecords(pendingMalformed.line, line);
        if (recovered) {
          for (const recoveredRecord of recovered) await emitRecord(recoveredRecord);
          checkpointOffset = nextOffset;
          pendingMalformed = null;
          return;
        } else {
          flushMalformed();
        }
      }
      pendingMalformed = { line, terminated, nextOffset };
      return;
    }
    flushMalformed();
    // A consumer failure is not damaged input and cannot acknowledge a cursor.
    await emitRecord(record);
    checkpointOffset = nextOffset;
  };
  for await (const chunk of stream) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    let newline = pending.indexOf(0x0a);
    while (newline !== -1) {
      await acceptLine(pending.subarray(0, newline), true);
      pending = pending.subarray(newline + 1);
      newline = pending.indexOf(0x0a);
    }
  }
  if (pending.length) await acceptLine(pending, false);
  flushMalformed();
  const stat = await fs.stat(filePath);
  return {
    recordCount,
    malformedCount,
    startOffset,
    checkpointOffset,
    bytesRead: Math.max(0, stat.size - startOffset),
  };
}

function jsonObjectStartPositions(text) {
  const positions = [];
  let index = text.indexOf('{"timestamp":');
  while (index >= 0) {
    positions.push(index);
    index = text.indexOf('{"timestamp":', index + 1);
  }
  return positions;
}

function firstCompleteJsonValueEnd(text) {
  let depth = 0;
  let started = false;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{' || character === '[') {
      depth += 1;
      started = true;
    } else if (character === '}' || character === ']') {
      depth -= 1;
      if (depth < 0) return -1;
      if (started && depth === 0) return index + 1;
    }
  }
  return -1;
}

function isCodexJsonRecord(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof value.timestamp === 'string'
    && typeof value.type === 'string'
    && value.payload
    && typeof value.payload === 'object',
  );
}

export function recoverInterleavedJsonRecords(firstLine, continuationLine) {
  const starts = jsonObjectStartPositions(firstLine).filter((position) => position > 0);
  for (const splitAt of starts.reverse()) {
    const insertedAndRemainder = `${firstLine.slice(splitAt)}${continuationLine}`;
    const insertedEnd = firstCompleteJsonValueEnd(insertedAndRemainder);
    if (insertedEnd < 1) continue;
    try {
      const inserted = JSON.parse(insertedAndRemainder.slice(0, insertedEnd));
      const outer = JSON.parse(`${firstLine.slice(0, splitAt)}${insertedAndRemainder.slice(insertedEnd)}`);
      if (isCodexJsonRecord(outer) && isCodexJsonRecord(inserted)) return [outer, inserted];
    } catch {
      // Try another structurally independent record start, if one exists.
    }
  }
  return null;
}
