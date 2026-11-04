import path from 'node:path';

import { openSafeArchive } from './content-inspection-archive.mjs';
import {
  compactText,
  decodeXml,
  naturalNumericOrder,
  stripXml,
  xmlAttribute,
  xmlElements,
  xmlStartTags,
} from './content-inspection-xml.mjs';

function locator(type, value, label = '') {
  return { type, value, ...(label ? { label } : {}) };
}

function unit(type, ordinal, label, blocks = []) {
  return {
    id: `${type}-${ordinal}`,
    ordinal,
    locator: locator(type, `${type}:${ordinal}`, label),
    blocks,
  };
}

function textBlock(type, text, sourceLocator, extra = {}) {
  return { type, text: compactText(text), sourceLocator, ...extra };
}

function htmlToText(value) {
  return compactText(decodeXml(String(value || '')
    .replace(/<(?:br|hr)\b[^>]*>/giu, '\n')
    .replace(/<\/p\s*>/giu, '\n')
    .replace(/<[^>]+>/gu, '')));
}

function htmlTables(html, counter) {
  const blocks = [];
  for (const table of xmlElements(html, 'table')) {
    const rows = xmlElements(table.inner, 'tr').map((row) => {
      const cells = [...row.inner.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/giu)];
      return cells.map((cell) => ({
        text: htmlToText(cell[3]),
        ...(Number(xmlAttribute(cell[2], 'rowspan')) > 1 ? { rowSpan: Number(xmlAttribute(cell[2], 'rowspan')) } : {}),
        ...(Number(xmlAttribute(cell[2], 'colspan')) > 1 ? { columnSpan: Number(xmlAttribute(cell[2], 'colspan')) } : {}),
      }));
    }).filter((row) => row.length > 0);
    counter.value += 1;
    blocks.push({ type: 'table', rows, sourceLocator: locator('table', `table:${counter.value}`) });
  }
  return blocks;
}

export function parsePlainText(text, options = {}) {
  const blocks = [];
  let paragraph = 0;
  for (const part of String(text).replace(/\r\n?/gu, '\n').split(/\n{2,}/u)) {
    const value = compactText(part);
    if (!value) continue;
    paragraph += 1;
    blocks.push(textBlock('paragraph', value, locator('paragraph', `p:${paragraph}`)));
  }
  return { title: options.title || '', unitType: 'document', units: [unit('document', 1, 'Document', blocks)], warnings: [] };
}

export function parseMarkdown(text, options = {}) {
  const lines = String(text).replace(/\r\n?/gu, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  let blockOrdinal = 0;
  let inCode = false;
  let code = [];
  const flush = () => {
    const value = compactText(paragraph.join(' '));
    paragraph = [];
    if (!value) return;
    blockOrdinal += 1;
    blocks.push(textBlock('paragraph', value, locator('line', `line:${blockOrdinal}`)));
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^```/u.test(line)) {
      if (inCode) {
        blockOrdinal += 1;
        blocks.push(textBlock('code', code.join('\n'), locator('line', `line:${index + 1}`)));
        code = [];
      } else flush();
      inCode = !inCode;
      continue;
    }
    if (inCode) { code.push(line); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/u);
    const list = line.match(/^\s*(?:[-+*]|\d+[.)])\s+(.+)$/u);
    if (heading) {
      flush(); blockOrdinal += 1;
      blocks.push(textBlock('heading', heading[2], locator('line', `line:${index + 1}`), { level: heading[1].length }));
    } else if (list) {
      flush(); blockOrdinal += 1;
      blocks.push(textBlock('list-item', list[1], locator('line', `line:${index + 1}`)));
    } else if (!line.trim()) flush();
    else paragraph.push(line.trim());
  }
  flush();
  if (inCode && code.length) blocks.push(textBlock('code', code.join('\n'), locator('line', `line:${lines.length}`)));
  const title = blocks.find((block) => block.type === 'heading' && block.level === 1)?.text || options.title || '';
  return { title, unitType: 'document', units: [unit('document', 1, 'Document', blocks)], warnings: [] };
}

export function parseHtml(html, options = {}) {
  const sanitized = String(html)
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/giu, '')
    .replace(/<([a-z][\w:-]*)\b[^>]*(?:hidden|aria-hidden\s*=\s*["']?true)[^>]*>[\s\S]*?<\/\1>/giu, '');
  const candidates = [];
  for (const match of sanitized.matchAll(/<(h[1-6]|p|li|pre|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/giu)) {
    candidates.push({ index: match.index, tag: match[1].toLowerCase(), text: htmlToText(match[2]) });
  }
  const counter = { value: 0 };
  for (const match of sanitized.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/giu)) {
    candidates.push({ index: match.index, table: htmlTables(match[0], counter)[0] });
  }
  candidates.sort((left, right) => left.index - right.index);
  let ordinal = 0;
  const blocks = candidates.flatMap((entry) => {
    ordinal += 1;
    if (entry.table) return [{ ...entry.table, sourceLocator: locator('element', `element:${ordinal}`) }];
    if (!entry.text) return [];
    const source = locator('element', `element:${ordinal}`);
    if (/^h[1-6]$/u.test(entry.tag)) return [textBlock('heading', entry.text, source, { level: Number(entry.tag[1]) })];
    if (entry.tag === 'li') return [textBlock('list-item', entry.text, source)];
    if (entry.tag === 'pre') return [textBlock('code', entry.text, source)];
    return [textBlock(entry.tag === 'blockquote' ? 'note' : 'paragraph', entry.text, source)];
  });
  const title = htmlToText(xmlElements(sanitized, 'title')[0]?.inner || '')
    || blocks.find((block) => block.type === 'heading' && block.level === 1)?.text
    || options.title || '';
  return { title, unitType: 'document', units: [unit('document', 1, 'Document', blocks)], warnings: [] };
}

function wordText(xml) {
  return compactText([...String(xml || '').matchAll(/<(?:w:t|w:delText)\b[^>]*>([\s\S]*?)<\/(?:w:t|w:delText)>/giu)]
    .map((match) => decodeXml(match[1])).join(''));
}

function wordParagraph(xml, ordinal) {
  const text = wordText(xml);
  if (!text) return null;
  const styleTag = String(xml).match(/<w:pStyle\b[^>]*>/iu)?.[0] || '';
  const style = xmlAttribute(styleTag, 'w:val') || xmlAttribute(styleTag, 'val');
  const heading = style.match(/^Heading\s*([1-6])$/iu);
  const source = locator('paragraph', `p:${ordinal}`);
  if (heading) return textBlock('heading', text, source, { level: Number(heading[1]) });
  if (/<w:numPr\b/iu.test(xml)) return textBlock('list-item', text, source);
  return textBlock('paragraph', text, source);
}

function wordTable(xml, ordinal) {
  const rows = xmlElements(xml, 'w:tr').map((row) => xmlElements(row.inner, 'w:tc').map((cell) => {
    const gridSpan = Number(xmlAttribute(cell.inner.match(/<w:gridSpan\b[^>]*>/iu)?.[0] || '', 'w:val'));
    const vertical = cell.inner.match(/<w:vMerge\b[^>]*>/iu)?.[0] || '';
    return {
      text: wordText(cell.inner),
      ...(gridSpan > 1 ? { columnSpan: gridSpan } : {}),
      ...(vertical && !/restart/iu.test(vertical) ? { continuation: true } : {}),
    };
  }));
  return { type: 'table', rows, sourceLocator: locator('table', `table:${ordinal}`) };
}

export function parseDocx(buffer, options = {}) {
  const archive = openSafeArchive(buffer, options.archiveLimits);
  const documentXml = archive.text('word/document.xml');
  if (!documentXml) throw new Error('DOCX word/document.xml is missing');
  const body = xmlElements(documentXml, 'w:body')[0]?.inner || documentXml;
  const blocks = [];
  let paragraph = 0;
  let table = 0;
  for (const match of body.matchAll(/<w:(p|tbl)\b[^>]*>[\s\S]*?<\/w:\1>/giu)) {
    if (match[1].toLowerCase() === 'p') {
      paragraph += 1;
      const block = wordParagraph(match[0], paragraph);
      if (block) blocks.push(block);
    } else {
      table += 1;
      blocks.push(wordTable(match[0], table));
    }
  }
  const noteParts = [
    ['word/comments.xml', 'comment', 'w:comment'],
    ['word/footnotes.xml', 'note', 'w:footnote'],
    ['word/endnotes.xml', 'note', 'w:endnote'],
  ];
  for (const [file, type, element] of noteParts) {
    const xml = archive.text(file);
    if (!xml) continue;
    let noteOrdinal = 0;
    for (const entry of xmlElements(xml, element)) {
      const text = wordText(entry.inner);
      if (!text) continue;
      noteOrdinal += 1;
      blocks.push(textBlock(type, text, locator(type, `${type}:${noteOrdinal}`)));
    }
  }
  const warnings = [];
  if (/<w:(?:ins|del|moveFrom|moveTo)\b/iu.test(documentXml)) {
    warnings.push({ code: 'tracked-changes-present', message: 'Tracked changes were preserved as visible semantic text; review revision intent separately.' });
  }
  const title = blocks.find((block) => block.type === 'heading' && block.level === 1)?.text || options.title || '';
  return { title, unitType: 'document', units: [unit('document', 1, 'Document', blocks)], warnings };
}

function drawingText(xml) {
  return compactText([...String(xml || '').matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/giu)]
    .map((match) => decodeXml(match[1])).join('\n'));
}

function drawingTables(xml) {
  let ordinal = 0;
  return xmlElements(xml, 'a:tbl').map((table) => {
    ordinal += 1;
    return {
      type: 'table',
      rows: xmlElements(table.inner, 'a:tr').map((row) => xmlElements(row.inner, 'a:tc').map((cell) => ({ text: drawingText(cell.inner) }))),
      sourceLocator: locator('table', `table:${ordinal}`),
    };
  });
}

function packageRelationships(archive, sourceFile, packageRoot) {
  const relationshipsFile = path.posix.join(
    path.posix.dirname(sourceFile),
    '_rels',
    `${path.posix.basename(sourceFile)}.rels`,
  );
  const xml = archive.text(relationshipsFile) || '';
  const relationships = new Map();
  for (const tag of xmlStartTags(xml, 'Relationship')) {
    if (xmlAttribute(tag, 'TargetMode').toLocaleLowerCase('en-US') === 'external') continue;
    const id = xmlAttribute(tag, 'Id');
    const target = xmlAttribute(tag, 'Target');
    if (!id || !target) continue;
    const resolved = path.posix.normalize(target.startsWith('/')
      ? target.replace(/^\/+/, '')
      : path.posix.join(path.posix.dirname(sourceFile), target));
    if (resolved === packageRoot || !resolved.startsWith(`${packageRoot}/`)) continue;
    relationships.set(id, { target: resolved, type: xmlAttribute(tag, 'Type') });
  }
  return relationships;
}

function presentationSlideNames(archive) {
  const presentationFile = 'ppt/presentation.xml';
  const relationships = packageRelationships(archive, presentationFile, 'ppt');
  const presentation = archive.text(presentationFile) || '';
  const ordered = xmlStartTags(presentation, 'p:sldId')
    .map((tag) => relationships.get(xmlAttribute(tag, 'r:id'))?.target)
    .filter((target) => target && archive.has(target));
  if (ordered.length > 0) return [...new Set(ordered)];
  return archive.entries.map((entry) => entry.name)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name)).sort(naturalNumericOrder);
}

export function parsePptx(buffer, options = {}) {
  const archive = openSafeArchive(buffer, options.archiveLimits);
  const slideNames = presentationSlideNames(archive);
  if (slideNames.length === 0) throw new Error('PPTX contains no slides');
  const units = slideNames.map((name, index) => {
    const slideXml = archive.text(name) || '';
    const blocks = [];
    let paragraph = 0;
    const nonTableXml = slideXml.replace(/<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/giu, '');
    for (const entry of xmlElements(nonTableXml, 'a:p')) {
      const text = drawingText(entry.outer);
      if (!text) continue;
      paragraph += 1;
      blocks.push(textBlock('paragraph', text, locator('shape-text', `slide:${index + 1}:p:${paragraph}`)));
    }
    blocks.push(...drawingTables(slideXml));
    const slideRelationships = packageRelationships(archive, name, 'ppt');
    const notesTarget = [...slideRelationships.values()].find((entry) => /\/notesSlide$/u.test(entry.type))?.target;
    const notesXml = notesTarget ? archive.text(notesTarget) : archive.text(`ppt/notesSlides/notesSlide${index + 1}.xml`);
    const notes = drawingText(notesXml || '');
    if (notes) blocks.push(textBlock('note', notes, locator('speaker-notes', `slide:${index + 1}:notes`)));
    return unit('slide', index + 1, `Slide ${index + 1}`, blocks);
  });
  const title = units[0]?.blocks.find((block) => block.type === 'paragraph')?.text || options.title || '';
  return { title, unitType: 'slide', units, warnings: [] };
}

function workbookSheets(archive) {
  const workbook = archive.text('xl/workbook.xml') || '';
  const relationships = packageRelationships(archive, 'xl/workbook.xml', 'xl');
  return xmlStartTags(workbook, 'sheet').map((tag, index) => ({
    name: xmlAttribute(tag, 'name') || `Sheet ${index + 1}`,
    file: relationships.get(xmlAttribute(tag, 'r:id'))?.target || `xl/worksheets/sheet${index + 1}.xml`,
  })).filter((sheet) => archive.has(sheet.file));
}

function sharedStrings(archive) {
  const xml = archive.text('xl/sharedStrings.xml') || '';
  return xmlElements(xml, 'si').map((entry) => compactText([...entry.inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/giu)]
    .map((match) => decodeXml(match[1])).join('')));
}

function spreadsheetCell(cellXml, strings) {
  const open = cellXml.match(/^<c\b[^>]*>/iu)?.[0] || '';
  const reference = xmlAttribute(open, 'r');
  const type = xmlAttribute(open, 't');
  const formula = decodeXml(xmlElements(cellXml, 'f')[0]?.inner || '');
  let value = decodeXml(xmlElements(cellXml, 'v')[0]?.inner || '');
  if (type === 's') value = strings[Number(value)] ?? value;
  if (type === 'inlineStr') value = stripXml(xmlElements(cellXml, 'is')[0]?.inner || '');
  return { reference, text: value, formula };
}

export function parseXlsx(buffer, options = {}) {
  const archive = openSafeArchive(buffer, options.archiveLimits);
  const describedSheets = workbookSheets(archive);
  const strings = sharedStrings(archive);
  const sheetFiles = describedSheets.length > 0
    ? describedSheets
    : archive.entries.map((entry) => entry.name)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/u.test(name)).sort(naturalNumericOrder)
      .map((file, index) => ({ file, name: `Sheet ${index + 1}` }));
  if (sheetFiles.length === 0) throw new Error('XLSX contains no worksheets');
  const units = sheetFiles.map(({ file, name }, index) => {
    const xml = archive.text(file) || '';
    const cells = [...xml.matchAll(/<c\b[^>]*>[\s\S]*?<\/c>/giu)].map((match) => spreadsheetCell(match[0], strings));
    const blocks = [];
    for (const cell of cells) {
      if (cell.formula) blocks.push(textBlock('formula', `${cell.reference} = ${cell.formula}`, locator('cell', `${name}!${cell.reference}`), { value: cell.text }));
      else if (cell.text) blocks.push(textBlock('metadata', cell.text, locator('cell', `${name}!${cell.reference}`)));
    }
    for (const merge of xmlStartTags(xml, 'mergeCell')) {
      const reference = xmlAttribute(merge, 'ref');
      if (reference) blocks.push(textBlock('metadata', `Merged cells: ${reference}`, locator('range', `${name}!${reference}`)));
    }
    return unit('sheet', index + 1, name, blocks);
  });
  return { title: options.title || '', unitType: 'sheet', units, warnings: [] };
}

export function parseEpub(buffer, options = {}) {
  const archive = openSafeArchive(buffer, options.archiveLimits);
  const container = archive.text('META-INF/container.xml') || '';
  const rootfile = xmlStartTags(container, 'rootfile')[0] || '';
  const packagePath = xmlAttribute(rootfile, 'full-path');
  if (!packagePath) throw new Error('EPUB package path is missing');
  const opf = archive.text(packagePath) || '';
  const manifest = new Map(xmlStartTags(opf, 'item').map((tag) => [xmlAttribute(tag, 'id'), xmlAttribute(tag, 'href')]));
  const base = path.posix.dirname(packagePath);
  const spine = xmlStartTags(opf, 'itemref').map((tag) => xmlAttribute(tag, 'idref')).filter(Boolean);
  const units = [];
  for (const id of spine) {
    const href = manifest.get(id);
    if (!href) continue;
    const file = path.posix.normalize(path.posix.join(base, href));
    const html = archive.text(file);
    if (!html) continue;
    const parsed = parseHtml(html, { title: href });
    units.push(unit('chapter', units.length + 1, parsed.title || href, parsed.units[0]?.blocks || []));
  }
  if (units.length === 0) throw new Error('EPUB spine has no readable chapters');
  const title = htmlToText(xmlElements(opf, 'dc:title')[0]?.inner || '') || options.title || '';
  return { title, unitType: 'chapter', units, warnings: [] };
}
