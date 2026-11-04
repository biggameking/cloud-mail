#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

import { inspectContentFile } from './devrules-lib/content-inspection-engine.mjs';
import { renderContentMarkdown, selectContentUnits } from './devrules-lib/content-inspection-markdown.mjs';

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
  const centralDirectory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...locals, centralDirectory, eocd]);
}

async function write(root, name, content) {
  const target = path.join(root, name);
  await fs.writeFile(target, content);
  return target;
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-content-inspection-'));
  try {
    const text = await inspectContentFile(await write(root, 'notes.txt', 'Alpha\n\n中文段落'));
    assert.equal(text.quality.requiresVisual, false);
    assert.equal(text.units[0].blocks.length, 2);
    assert.equal(text.source.sha256.length, 64);

    const markdown = await inspectContentFile(await write(root, 'guide.md', '# Guide\n\n- One\n- Two\n'));
    assert.equal(markdown.document.title, 'Guide');
    assert.equal(markdown.units[0].blocks[1].type, 'list-item');

    const html = await inspectContentFile(await write(root, 'page.html', '<title>Page</title><h1>Hello</h1><p hidden>Secret</p><p>Visible</p><table><tr><th>A</th></tr><tr><td>B</td></tr></table>'));
    assert.equal(renderContentMarkdown(html).includes('Secret'), false);
    assert.equal(html.units[0].blocks.some((block) => block.type === 'table'), true);

    const docx = zip({
      '[Content_Types].xml': '<Types/>',
      'word/document.xml': '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Report</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:ins><w:p><w:r><w:t>Added</w:t></w:r></w:p></w:ins></w:body></w:document>',
      'word/comments.xml': '<w:comments><w:comment><w:p><w:r><w:t>Review me</w:t></w:r></w:p></w:comment></w:comments>',
    });
    const word = await inspectContentFile(await write(root, 'report.docx', docx));
    assert.equal(word.document.title, 'Report');
    assert.equal(word.units[0].blocks.some((block) => block.type === 'table'), true);
    assert.equal(word.units[0].blocks.some((block) => block.type === 'comment'), true);
    assert.equal(word.warnings.some((warning) => warning.code === 'tracked-changes-present'), true);

    const pptx = zip({
      '[Content_Types].xml': '<Types/>',
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="rId2"/><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId1" Type="slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="slide" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Opening</a:t></a:r></a:p></p:sld>',
      'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Details</a:t></a:r></a:p><a:tbl><a:tr><a:tc><a:p><a:r><a:t>Table only once</a:t></a:r></a:p></a:tc></a:tr></a:tbl></p:sld>',
      'ppt/slides/_rels/slide2.xml.rels': '<Relationships><Relationship Id="note" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide9.xml"/></Relationships>',
      'ppt/notesSlides/notesSlide9.xml': '<p:notes><a:p><a:r><a:t>Speaker context</a:t></a:r></a:p></p:notes>',
    });
    const slides = await inspectContentFile(await write(root, 'deck.pptx', pptx));
    assert.equal(slides.units.length, 2);
    assert.equal(slides.units[0].blocks[0].text, 'Details');
    assert.equal(slides.units[0].blocks.some((block) => block.type === 'note'), true);
    assert.equal(renderContentMarkdown(slides).match(/Table only once/gu)?.length, 1);
    assert.equal(selectContentUnits(slides, 'slide:2').units[0].locator.value, 'slide:2');

    const xlsx = zip({
      '[Content_Types].xml': '<Types/>',
      'xl/workbook.xml': '<workbook><sheets><sheet name="Orders"/></sheets></workbook>',
      'xl/sharedStrings.xml': '<sst><si><t>Revenue</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>SUM(B2:B3)</f><v>42</v></c></row></sheetData><mergeCells><mergeCell ref="A1:A2"/></mergeCells></worksheet>',
    });
    const workbook = await inspectContentFile(await write(root, 'orders.xlsx', xlsx));
    assert.equal(workbook.units[0].locator.label, 'Orders');
    assert.equal(workbook.units[0].blocks.some((block) => block.type === 'formula' && block.value === '42'), true);
    assert.equal(renderContentMarkdown(workbook).includes('Merged cells: A1:A2'), true);

    const orderedXlsx = zip({
      '[Content_Types].xml': '<Types/>',
      'xl/workbook.xml': '<workbook><sheets><sheet name="Second" r:id="rId2"/><sheet name="First" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>First data</t></is></c></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>Second data</t></is></c></row></sheetData></worksheet>',
    });
    const orderedWorkbook = await inspectContentFile(await write(root, 'ordered.xlsx', orderedXlsx));
    assert.equal(orderedWorkbook.units[0].locator.label, 'Second');
    assert.equal(orderedWorkbook.units[0].blocks[0].text, 'Second data');

    const epub = zip({
      mimetype: 'application/epub+zip',
      'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
      'OPS/book.opf': '<package><metadata><dc:title>Book</dc:title></metadata><manifest><item id="c1" href="c1.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>',
      'OPS/c1.xhtml': '<html><head><title>Chapter</title></head><body><h1>First</h1><p>Body</p></body></html>',
    });
    const book = await inspectContentFile(await write(root, 'book.epub', epub));
    assert.equal(book.document.title, 'Book');
    assert.equal(book.units[0].locator.value, 'chapter:1');

    const pdf = await write(root, 'paper.pdf', '%PDF-1.7\nfixture');
    const paper = await inspectContentFile(pdf, { pdf: { extractor: async () => ({ available: true, parserId: 'fixture-pdf', text: 'Page one\fPage two', warnings: [] }) } });
    assert.equal(paper.units.length, 2);
    assert.equal(paper.quality.requiresVisual, false);

    await assert.rejects(
      inspectContentFile(await write(root, 'hostile.docx', zip({ '../evil': 'x', 'word/document.xml': '<w:document/>' }))),
      /escapes its root/u,
    );
    await assert.rejects(
      inspectContentFile(await write(root, 'bomb.docx', zip({ 'word/document.xml': 'A'.repeat(10_000) })), { archiveLimits: { maxCompressionRatio: 2 } }),
      /compression-ratio limit/u,
    );

    const corrupt = zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Trusted</w:t></w:r></w:p></w:body></w:document>' });
    const corruptDataStart = 30 + Buffer.byteLength('word/document.xml');
    corrupt[corruptDataStart + 5] ^= 0xff;
    await assert.rejects(
      inspectContentFile(await write(root, 'corrupt.docx', corrupt)),
      /checksum|invalid distance|invalid code|unexpected end/u,
    );

    const linkedDirectory = path.join(root, 'linked-content');
    await fs.symlink(path.dirname(markdown.source.path), linkedDirectory, process.platform === 'win32' ? 'junction' : 'dir');
    const linkedPath = path.join(linkedDirectory, path.basename(markdown.source.path));
    await assert.rejects(inspectContentFile(process.platform === 'win32' ? linkedDirectory : linkedPath), /must not be a symbolic link/u);

    const mismatch = await inspectContentFile(await write(root, 'wrong.docx', 'plain text'));
    assert.equal(mismatch.warnings.some((warning) => warning.code === 'extension-signature-mismatch'), true);
    assert.equal(mismatch.quality.status, 'unsupported');

    console.log('content inspection engine selftest: pass');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
