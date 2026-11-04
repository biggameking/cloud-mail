const BLOCK_TYPES = new Set([
  'code', 'comment', 'formula', 'heading', 'image', 'list-item', 'metadata',
  'note', 'page-break', 'paragraph', 'table',
]);

const QUALITY_STATES = new Set(['complete', 'partial', 'visual-required', 'unsupported']);

function problem(path, message) {
  return { path, message };
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateSource(source, issues) {
  if (!isObject(source)) {
    issues.push(problem('source', 'must be an object'));
    return;
  }
  for (const key of ['path', 'name', 'mediaType', 'sha256']) {
    if (!nonEmpty(source[key])) issues.push(problem(`source.${key}`, 'must be a non-empty string'));
  }
  if (!Number.isSafeInteger(source.sizeBytes) || source.sizeBytes < 0) {
    issues.push(problem('source.sizeBytes', 'must be a non-negative safe integer'));
  }
  if (nonEmpty(source.sha256) && !/^[a-f0-9]{64}$/u.test(source.sha256)) {
    issues.push(problem('source.sha256', 'must be a lowercase SHA-256 digest'));
  }
}

function validateLocator(locator, path, issues) {
  if (!isObject(locator)) {
    issues.push(problem(path, 'must be an object'));
    return;
  }
  if (!nonEmpty(locator.type)) issues.push(problem(`${path}.type`, 'must be a non-empty string'));
  if (!nonEmpty(locator.value)) issues.push(problem(`${path}.value`, 'must be a non-empty string'));
  if (locator.label !== undefined && typeof locator.label !== 'string') {
    issues.push(problem(`${path}.label`, 'must be a string when present'));
  }
}

function validateTable(block, path, issues) {
  if (!Array.isArray(block.rows)) {
    issues.push(problem(`${path}.rows`, 'must be an array'));
    return;
  }
  for (let rowIndex = 0; rowIndex < block.rows.length; rowIndex += 1) {
    const row = block.rows[rowIndex];
    if (!Array.isArray(row)) {
      issues.push(problem(`${path}.rows[${rowIndex}]`, 'must be an array'));
      continue;
    }
    for (let cellIndex = 0; cellIndex < row.length; cellIndex += 1) {
      const cell = row[cellIndex];
      const cellPath = `${path}.rows[${rowIndex}][${cellIndex}]`;
      if (!isObject(cell) || typeof cell.text !== 'string') {
        issues.push(problem(cellPath, 'must be an object with string text'));
        continue;
      }
      for (const span of ['rowSpan', 'columnSpan']) {
        if (cell[span] !== undefined && (!Number.isSafeInteger(cell[span]) || cell[span] < 1)) {
          issues.push(problem(`${cellPath}.${span}`, 'must be a positive safe integer'));
        }
      }
    }
  }
}

function validateBlock(block, path, issues) {
  if (!isObject(block)) {
    issues.push(problem(path, 'must be an object'));
    return;
  }
  if (!BLOCK_TYPES.has(block.type)) issues.push(problem(`${path}.type`, 'is not a supported block type'));
  if (block.type === 'table') validateTable(block, path, issues);
  else if (block.text !== undefined && typeof block.text !== 'string') {
    issues.push(problem(`${path}.text`, 'must be a string when present'));
  }
  if (block.sourceLocator !== undefined) validateLocator(block.sourceLocator, `${path}.sourceLocator`, issues);
}

function validateUnits(units, document, issues) {
  if (!Array.isArray(units)) {
    issues.push(problem('units', 'must be an array'));
    return;
  }
  const ids = new Set();
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    const path = `units[${index}]`;
    if (!isObject(unit)) {
      issues.push(problem(path, 'must be an object'));
      continue;
    }
    if (!nonEmpty(unit.id)) issues.push(problem(`${path}.id`, 'must be a non-empty string'));
    else if (ids.has(unit.id)) issues.push(problem(`${path}.id`, 'must be unique'));
    else ids.add(unit.id);
    if (!Number.isSafeInteger(unit.ordinal) || unit.ordinal < 1) {
      issues.push(problem(`${path}.ordinal`, 'must be a positive safe integer'));
    }
    validateLocator(unit.locator, `${path}.locator`, issues);
    if (!Array.isArray(unit.blocks)) issues.push(problem(`${path}.blocks`, 'must be an array'));
    else unit.blocks.forEach((block, blockIndex) => validateBlock(block, `${path}.blocks[${blockIndex}]`, issues));
  }
  if (isObject(document) && document.unitCount !== units.length) {
    issues.push(problem('document.unitCount', 'must equal units.length'));
  }
}

function validateQuality(quality, issues) {
  if (!isObject(quality)) {
    issues.push(problem('quality', 'must be an object'));
    return;
  }
  if (!QUALITY_STATES.has(quality.status)) issues.push(problem('quality.status', 'is not supported'));
  if (typeof quality.confidence !== 'number' || quality.confidence < 0 || quality.confidence > 1) {
    issues.push(problem('quality.confidence', 'must be a number from 0 through 1'));
  }
  if (!Number.isSafeInteger(quality.textCharacters) || quality.textCharacters < 0) {
    issues.push(problem('quality.textCharacters', 'must be a non-negative safe integer'));
  }
  if (typeof quality.requiresVisual !== 'boolean') {
    issues.push(problem('quality.requiresVisual', 'must be a boolean'));
  }
  if (!Array.isArray(quality.reasons) || quality.reasons.some((value) => !nonEmpty(value))) {
    issues.push(problem('quality.reasons', 'must be an array of non-empty strings'));
  }
}

export function validateContentIr(value) {
  const issues = [];
  if (!isObject(value)) return { valid: false, issues: [problem('$', 'must be an object')] };
  if (value.schemaVersion !== 1) issues.push(problem('schemaVersion', 'must equal 1'));
  if (value.kind !== 'devrules-content-ir') issues.push(problem('kind', 'must equal devrules-content-ir'));
  validateSource(value.source, issues);
  if (!isObject(value.document)) issues.push(problem('document', 'must be an object'));
  else {
    if (!nonEmpty(value.document.unitType)) issues.push(problem('document.unitType', 'must be a non-empty string'));
    if (!Number.isSafeInteger(value.document.unitCount) || value.document.unitCount < 0) {
      issues.push(problem('document.unitCount', 'must be a non-negative safe integer'));
    }
  }
  validateUnits(value.units, value.document, issues);
  if (!Array.isArray(value.assets)) issues.push(problem('assets', 'must be an array'));
  if (!Array.isArray(value.warnings)) issues.push(problem('warnings', 'must be an array'));
  validateQuality(value.quality, issues);
  if (!isObject(value.parser)) issues.push(problem('parser', 'must be an object'));
  else {
    for (const key of ['id', 'version', 'mode']) {
      if (!nonEmpty(value.parser[key])) issues.push(problem(`parser.${key}`, 'must be a non-empty string'));
    }
    if (value.parser.localOnly !== true) issues.push(problem('parser.localOnly', 'must equal true'));
  }
  return { valid: issues.length === 0, issues };
}

export function contentIrTextCharacters(value) {
  let total = 0;
  for (const unit of value.units || []) {
    for (const block of unit.blocks || []) {
      if (typeof block.text === 'string') total += [...block.text].length;
      for (const row of block.rows || []) {
        for (const cell of row || []) total += [...String(cell.text || '')].length;
      }
    }
  }
  return total;
}

export const CONTENT_INSPECTION_BLOCK_TYPES = Object.freeze([...BLOCK_TYPES].sort());
export const CONTENT_INSPECTION_QUALITY_STATES = Object.freeze([...QUALITY_STATES].sort());
