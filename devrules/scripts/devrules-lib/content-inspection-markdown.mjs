function escapeCell(value) {
  return String(value || '').replaceAll('|', '\\|').replace(/\r?\n/gu, '<br>');
}

function renderTable(block) {
  const width = Math.max(0, ...(block.rows || []).map((row) => row.length));
  if (width === 0) return '';
  const rows = (block.rows || []).map((row) => Array.from({ length: width }, (_, index) => {
    const cell = row[index] || { text: '' };
    const spans = [
      cell.rowSpan > 1 ? `rows=${cell.rowSpan}` : '',
      cell.columnSpan > 1 ? `columns=${cell.columnSpan}` : '',
      cell.continuation ? 'continued' : '',
    ].filter(Boolean);
    return escapeCell(`${cell.text || ''}${spans.length ? ` [${spans.join(', ')}]` : ''}`);
  }));
  const header = rows[0];
  const body = rows.slice(1);
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function renderBlock(block) {
  const text = String(block.text || '').trim();
  if (block.type === 'heading') return `${'#'.repeat(Math.max(1, Math.min(6, Number(block.level || 1))))} ${text}`;
  if (block.type === 'list-item') return `- ${text}`;
  if (block.type === 'code') return `\`\`\`\n${text}\n\`\`\``;
  if (block.type === 'table') return renderTable(block);
  if (block.type === 'formula') return `**Formula:** ${text}${block.value !== undefined ? ` → ${block.value}` : ''}`;
  if (block.type === 'comment') return `> **Comment:** ${text}`;
  if (block.type === 'note') return `> **Note:** ${text}`;
  if (block.type === 'image') return `![${text || 'Image'}](${block.assetId || ''})`;
  if (block.type === 'page-break') return '---';
  return text;
}

export function renderContentMarkdown(ir, options = {}) {
  const includeLocators = options.includeLocators !== false;
  const sections = [];
  if (ir.document?.title) sections.push(`# ${ir.document.title}`);
  for (const unit of ir.units || []) {
    const label = unit.locator?.label || unit.locator?.value || unit.id;
    sections.push(`## ${label}`);
    if (includeLocators) sections.push(`<!-- source: ${unit.locator?.value || unit.id} -->`);
    for (const block of unit.blocks || []) {
      const rendered = renderBlock(block);
      if (!rendered) continue;
      sections.push(rendered);
      if (includeLocators && block.sourceLocator?.value) sections.push(`<!-- source: ${block.sourceLocator.value} -->`);
    }
  }
  if ((ir.warnings || []).length > 0) {
    sections.push('## Extraction warnings');
    for (const warning of ir.warnings) sections.push(`- ${warning.code}: ${warning.message}`);
  }
  return `${sections.filter(Boolean).join('\n\n')}\n`;
}

export function contentOutline(ir) {
  return {
    schemaVersion: 1,
    kind: 'devrules-content-outline',
    source: ir.source,
    document: ir.document,
    units: (ir.units || []).map((unit) => ({
      id: unit.id,
      ordinal: unit.ordinal,
      locator: unit.locator,
      blockCount: unit.blocks.length,
      textCharacters: unit.blocks.reduce((total, block) => total
        + [...String(block.text || '')].length
        + (block.rows || []).flat().reduce((sum, cell) => sum + [...String(cell.text || '')].length, 0), 0),
    })),
    warnings: ir.warnings,
    quality: ir.quality,
    parser: ir.parser,
  };
}

function selectedOrdinals(selection) {
  const match = String(selection || '').trim().match(/^(?:page|slide|sheet|chapter|document|unit):([0-9]+)(?:-([0-9]+))?$/iu);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2] || match[1]);
  if (start < 1 || end < start) throw new Error(`invalid content selection: ${selection}`);
  return { start, end };
}

export function selectContentUnits(ir, selection) {
  if (!selection) return ir;
  const range = selectedOrdinals(selection);
  let units;
  if (range) units = ir.units.filter((unit) => unit.ordinal >= range.start && unit.ordinal <= range.end);
  else {
    const normalized = String(selection).trim().toLocaleLowerCase('en-US');
    units = ir.units.filter((unit) => [unit.id, unit.locator?.value, unit.locator?.label]
      .some((value) => String(value || '').toLocaleLowerCase('en-US') === normalized));
  }
  if (units.length === 0) throw new Error(`content selection matched no units: ${selection}`);
  return {
    ...ir,
    document: { ...ir.document, unitCount: units.length, selection: String(selection) },
    units,
  };
}
