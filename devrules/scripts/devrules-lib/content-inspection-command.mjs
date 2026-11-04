import { parseMarkdown } from './content-inspection-adapters.mjs';
import { contentIrTextCharacters, validateContentIr } from './content-inspection-contract.mjs';
import { inspectContentFile } from './content-inspection-engine.mjs';
import { contentInspectionDependencyStatus, extractWithXberg, installContentInspectionDependency } from './content-inspection-external.mjs';
import { contentOutline, renderContentMarkdown, selectContentUnits } from './content-inspection-markdown.mjs';

function needsFallback(ir) {
  return ['unsupported', 'visual-required'].includes(ir.quality.status) || ir.quality.textCharacters === 0;
}

function normalizedOptions(options) {
  return {
    ...options,
    configRoot: options.configRoot || options['config-root'],
    maxSourceBytes: options.maxSourceBytes || options['max-source-bytes'],
    timeoutMs: options.timeoutMs || options['timeout-ms'],
    pdf: options.pdf || (options['pdf-executable'] ? { executable: options['pdf-executable'] } : undefined),
  };
}

function externalIr(nativeIr, extracted) {
  const parsed = parseMarkdown(extracted.text, { title: nativeIr.document.title });
  const ir = {
    ...nativeIr,
    document: { ...nativeIr.document, title: parsed.title || nativeIr.document.title, unitType: parsed.unitType, unitCount: parsed.units.length },
    units: parsed.units,
    warnings: [...nativeIr.warnings, { code: 'optional-parser-used', message: `Native semantic extraction was insufficient; ${extracted.parserId} supplied local text.` }],
    quality: { status: 'partial', confidence: 0.9, requiresVisual: false, reasons: ['Optional Markdown output may not preserve source page or cell locators.'], textCharacters: 0 },
    parser: { id: extracted.parserId, version: extracted.parserId.split('-').at(-1), mode: 'semantic-fallback', localOnly: true },
  };
  ir.quality.textCharacters = contentIrTextCharacters(ir);
  const validation = validateContentIr(ir);
  if (!validation.valid) throw new Error(`optional parser returned invalid FileIR: ${validation.issues.map((issue) => `${issue.path} ${issue.message}`).join('; ')}`);
  return ir;
}

async function inspectWithPolicy(file, options, dependencies) {
  const engine = String(options.engine || 'auto');
  if (!['auto', 'native', 'xberg'].includes(engine)) throw new Error('content --engine must be auto, native, or xberg');
  const nativeIr = await (dependencies.inspect || inspectContentFile)(file, options);
  if (engine === 'native' || (engine === 'auto' && !needsFallback(nativeIr))) return nativeIr;
  try {
    return externalIr(nativeIr, await (dependencies.extractXberg || extractWithXberg)(file, options, dependencies));
  } catch (error) {
    if (engine === 'xberg') throw error;
    return {
      ...nativeIr,
      warnings: [...nativeIr.warnings, { code: 'optional-parser-unavailable', message: error.message }],
      quality: { ...nativeIr.quality, reasons: [...nativeIr.quality.reasons, 'Optional local parser was unavailable.'] },
    };
  }
}

function verification(ir, concern) {
  const visualConcern = ['layout', 'visual'].includes(String(concern || '').toLocaleLowerCase('en-US'));
  const required = visualConcern || ir.quality.requiresVisual;
  const targets = required
    ? ir.units.slice(0, 20).map((unit) => unit.locator).filter(Boolean)
    : [];
  return {
    required,
    concern: visualConcern ? 'layout' : 'content',
    targets,
    recommendation: required
      ? targets.length ? 'Render only the listed units for visual verification.' : 'Render a bounded representative region; semantic text is unavailable.'
      : 'No screenshot is needed for content understanding; semantic extraction is sufficient.',
  };
}

export async function runContentInspectionCommand(action, options = {}, dependencies = {}) {
  options = normalizedOptions(options);
  if (action === 'dependency-status') {
    return { schemaVersion: 1, kind: 'devrules-content-command', action, dependency: await (dependencies.status || contentInspectionDependencyStatus)(options, dependencies) };
  }
  if (action === 'dependency-install') {
    return { schemaVersion: 1, kind: 'devrules-content-command', action, dependency: await (dependencies.install || installContentInspectionDependency)(options, dependencies) };
  }
  if (!['inspect', 'outline', 'read', 'verify'].includes(action)) throw new Error(`unknown content action: ${action}`);
  if (!options.file) throw new Error(`content ${action} requires --file <path>`);
  if (action === 'read' && !options.select) throw new Error('content read requires --select <locator>');
  let ir = await inspectWithPolicy(options.file, options, dependencies);
  if (options.select) ir = selectContentUnits(ir, options.select);
  const result = { schemaVersion: 1, kind: 'devrules-content-command', action, ir };
  if (action === 'outline') result.outline = contentOutline(ir);
  if (action === 'inspect' || action === 'read') result.markdown = renderContentMarkdown(ir);
  if (action === 'verify') result.verification = verification(ir, options.concern);
  return result;
}

export function renderContentInspectionResult(result, options = {}) {
  if (options.format === 'json') return JSON.stringify(result, null, 2);
  if (result.dependency) {
    const item = result.dependency;
    return [`Content dependency ${result.action}: ${item.status}`, `Engine: ${item.engine}`, `Version: ${item.version || item.expectedVersion || 'unknown'}`, `Healthy: ${item.healthy === true ? 'yes' : 'no'}`, ...(item.reason ? [`Reason: ${item.reason}`] : []), ...(item.actions || []).map((action) => `- ${action.action}: ${action.target}`)].join('\n');
  }
  if (result.markdown !== undefined) return result.markdown.trimEnd();
  if (result.outline) {
    const lines = [`${result.outline.document.title} (${result.outline.document.format}, ${result.outline.document.unitCount} units)`, `Parser: ${result.outline.parser.id}; quality: ${result.outline.quality.status}`];
    for (const unit of result.outline.units) lines.push(`- ${unit.locator.value}: ${unit.locator.label || unit.id} (${unit.blockCount} blocks, ${unit.textCharacters} chars)`);
    for (const warning of result.outline.warnings) lines.push(`- warning ${warning.code}: ${warning.message}`);
    return lines.join('\n');
  }
  if (result.verification) {
    return [`Visual verification: ${result.verification.required ? 'required' : 'not required'}`, `Concern: ${result.verification.concern}`, result.verification.recommendation, ...result.verification.targets.map((target) => `- ${target.value}: ${target.label || target.type}`)].join('\n');
  }
  return JSON.stringify(result, null, 2);
}

export async function runContentCliIfMatched(command, subcommand, action, options, context) {
  let contentAction = '';
  if (command === 'content' && ['inspect', 'outline', 'read', 'verify'].includes(subcommand)) contentAction = subcommand;
  else if (command === 'content' && subcommand === 'dependency' && ['status', 'install'].includes(action)) contentAction = `dependency-${action}`;
  else return false;
  if (contentAction.startsWith('dependency-') && options.engine && options.engine !== 'xberg') {
    throw new Error('content dependency currently supports only --engine xberg');
  }
  const result = await runContentInspectionCommand(contentAction, { ...options, apply: context.isApply(options) });
  context.output(result, options, (data) => console.log(renderContentInspectionResult(data, options)));
  return true;
}
