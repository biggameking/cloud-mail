#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

import { runContentInspectionCommand } from './devrules-lib/content-inspection-command.mjs';

const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  const locals = [];
  const centrals = [];
  let localOffset = 0;
  for (const [name, raw] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(raw);
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    locals.push(local, nameBuffer, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centrals.push(central, nameBuffer);
    localOffset += local.length + nameBuffer.length + compressed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...locals, directory, end]);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-content-efficiency-'));
  try {
    const entries = { '[Content_Types].xml': '<Types/>', 'ppt/presentation.xml': '<p:presentation/>' };
    for (let index = 1; index <= 24; index += 1) {
      entries[`ppt/slides/slide${index}.xml`] = `<p:sld><a:p><a:r><a:t>Slide ${index} decision evidence ${'bounded semantic detail '.repeat(8)}</a:t></a:r></a:p></p:sld>`;
    }
    const file = path.join(root, 'large-deck.pptx');
    await fs.writeFile(file, zip(entries));

    const full = await runContentInspectionCommand('inspect', { file, engine: 'native' });
    const selected = await runContentInspectionCommand('read', { file, select: 'slide:7', engine: 'native' });
    const contentCheck = await runContentInspectionCommand('verify', { file, concern: 'content', engine: 'native' });
    const layoutCheck = await runContentInspectionCommand('verify', { file, select: 'slide:7', concern: 'layout', engine: 'native' });
    const fullCharacters = [...full.markdown].length;
    const selectedCharacters = [...selected.markdown].length;
    const reductionRatio = 1 - selectedCharacters / fullCharacters;
    const evidence = {
      fullUnits: full.ir.document.unitCount,
      selectedUnits: selected.ir.document.unitCount,
      renderedUnitsForContentRead: contentCheck.verification.targets.length,
      renderedUnitsForSelectedLayoutCheck: layoutCheck.verification.targets.length,
      fullCharacters,
      selectedCharacters,
      estimatedFullTextTokens: Math.ceil(fullCharacters / 4),
      estimatedSelectedTextTokens: Math.ceil(selectedCharacters / 4),
      reductionRatio: Number(reductionRatio.toFixed(4)),
    };
    assert.equal(evidence.fullUnits, 24);
    assert.equal(evidence.selectedUnits, 1);
    assert.equal(evidence.renderedUnitsForContentRead, 0);
    assert.equal(evidence.renderedUnitsForSelectedLayoutCheck, 1);
    assert(reductionRatio >= 0.7, `selected semantic read reduction must be at least 70%: ${JSON.stringify(evidence)}`);
    console.log(`content inspection efficiency selftest: pass ${JSON.stringify(evidence)}`);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
