// devrules prompt <structure|validate|history> — deterministic helper for the
// prompt middle layer. Goal alignment and current-turn outcome mode are
// independent optional contracts validated through one path.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { routeFractalContext } from '../../hooks/fractal-routing-runtime.mjs';

import {
  cleanPromptText,
  createGoalAlignment,
  validateStructuredPromptValue,
} from './prompt-goal-alignment.mjs';
import {
  classifyOutcomeMode,
  hintSideEffects,
  validateOutcomeMode,
} from './prompt-outcome-mode.mjs';
import {
  appendPromptRecord,
  buildLedgerRecord,
  inputDigest,
  listPromptRecords,
} from './prompt-ledger.mjs';

export {
  classifyOutcomeMode,
  hintSideEffects,
  validateOutcomeMode,
};

export const STRUCTURED_PROMPT_SCHEMA_VERSION = 1;

const FILLERS = /(?:就是那个|然后呢|比如说|就是说|然后|反正|就是|那个|这个|而且|另外|并且|(?:嗯|呃|额|哦|啊))[，,。]?/g;
const SENTENCE_SPLIT = /[，,。；;！？\n]+/;

function helpText() {
  return [
    'Usage:',
    '  devrules prompt structure --input "<raw>" [--voice] [--intent <s>]',
    '           [--goal <s>...] [--constraint <s>...] [--repo <path>]',
    '           [--align --outcome-source <source> [--outcome-source-ref <ref>]]',
    '           [--success <s>...] [--solution <s|json>...]',
    '           [--lock <s|json>...] [--allow-change <s|json>...]',
    '           [--non-goal <s|json>...] [--assumption <json>...]',
    '           [--question <s>] [--expect-goal-anchor <ga-id>]',
    '           [--no-ledger] [--json]',
    '  devrules prompt validate <structured-prompt.json>',
    '           [--expect-goal-anchor <ga-id>] [--json]',
    '  devrules prompt history [--days <n>] [--json]',
    '',
    'structure  Builds and validates a structured prompt. New calls include',
    '           outcomeMode; --align adds the optional protected goal spine.',
    'validate   Validates schema, goal alignment, outcome mode, identities,',
    '           optional goal-anchor continuity, and mode/effect consistency.',
    'history    Lists bounded device-local interpretation records.',
    '',
    'Plain --solution/--lock/--allow-change/--non-goal values mean an explicit',
    'current-user statement. JSON form sets another source. --assumption is JSON-only.',
    '',
    'Options:',
    '  --repo                repo root (default: cwd)',
    '  --input               raw input or validation file path',
    '  --voice               treat input as voice transcription',
    '  --intent              one sentence: what the user ultimately wants',
    '  --goal                repeatable bounded outcome/deliverable',
    '  --constraint          repeatable general condition',
    '  --align               enable protected goal alignment',
    '  --outcome-source      explicit|conversation|repository|platform|safety',
    '  --outcome-source-ref  evidence location for non-explicit source',
    '  --success             repeatable observable completion condition',
    '  --solution            suggested/required solution item',
    '  --lock                item that must not change',
    '  --allow-change        surface the Agent may change',
    '  --non-goal            explicitly excluded result',
    '  --assumption          material assumption JSON object',
    '  --question            one material unresolved question',
    '  --expect-goal-anchor  reject protected-goal drift',
    '  --no-ledger           skip device-local ledger append',
    '  --json                machine-readable output',
    '  --help                this help',
  ].join('\n');
}

function parsePromptArgs(argv) {
  const args = {
    subcommand: 'structure',
    repo: process.cwd(),
    input: '',
    modality: '',
    intent: '',
    goals: [],
    acceptance: [],
    constraints: [],
    align: false,
    outcomeSource: '',
    outcomeSourceRef: '',
    solutions: [],
    locks: [],
    allowedChanges: [],
    nonGoals: [],
    assumptions: [],
    question: '',
    expectedGoalAnchor: '',
    ledger: true,
    days: 30,
    json: false,
    help: false,
  };
  const values = [...argv];
  const positionals = [];
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--repo') args.repo = values.shift() || '';
    else if (token === '--input') args.input = values.shift() || '';
    else if (token === '--voice') args.modality = 'voice';
    else if (token === '--intent') args.intent = values.shift() || '';
    else if (token === '--goal') args.goals.push(values.shift() || '');
    else if (token === '--constraint') args.constraints.push(values.shift() || '');
    else if (token === '--align') args.align = true;
    else if (token === '--outcome-source') args.outcomeSource = values.shift() || '';
    else if (token === '--outcome-source-ref') args.outcomeSourceRef = values.shift() || '';
    else if (token === '--success' || token === '--acceptance') args.acceptance.push(values.shift() || '');
    else if (token === '--solution') args.solutions.push(values.shift() || '');
    else if (token === '--lock') args.locks.push(values.shift() || '');
    else if (token === '--allow-change') args.allowedChanges.push(values.shift() || '');
    else if (token === '--non-goal') args.nonGoals.push(values.shift() || '');
    else if (token === '--assumption') args.assumptions.push(values.shift() || '');
    else if (token === '--question') {
      if (args.question) throw new Error('--question may be supplied at most once');
      args.question = values.shift() || '';
    } else if (token === '--expect-goal-anchor') args.expectedGoalAnchor = values.shift() || '';
    else if (token === '--no-ledger') args.ledger = false;
    else if (token === '--days') args.days = Number(values.shift() || 30);
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else if (token.startsWith('-')) throw new Error(`Unknown argument: ${token}`);
    else positionals.push(token);
  }
  if (positionals.includes('validate')) {
    args.subcommand = 'validate';
    args.input = positionals.find((value) => value !== 'validate') || args.input;
  } else if (positionals.includes('history')) {
    args.subcommand = 'history';
  }
  args.repo = path.resolve(args.repo || process.cwd());
  return args;
}

function extractVerbatimTokens(text) {
  const tokens = [];
  const patterns = [
    /https?:\/\/[^\s，。；]+/g,
    /[A-Za-z0-9][\w.-]+\.[A-Za-z]{2,}\b/g,
    /(?:^|[\s，。；：])([0-9]+(?:\.[0-9]+)?)/g,
    /\b[A-Z][a-zA-Z0-9_]+\b/g,
  ];
  for (const pattern of patterns) {
    for (const match of String(text || '').matchAll(pattern)) {
      const value = match[1] ?? match[0];
      if (value && value.length > 1 && !tokens.includes(value.trim())) tokens.push(value.trim());
    }
  }
  return tokens.slice(0, 20);
}

function hintRoutes(text, repo, semanticText = '') {
  const root = [repo, path.join(repo, 'devrules')].find((candidate) =>
    fs.existsSync(path.join(candidate, 'routing', 'root.json')));
  if (!root) return { domain: 'unclassified', leafCandidates: [] };
  let result = routeFractalContext(root, { prompt: text });
  // Supplied context may fill a terse repair request, but cannot replace a raw
  // route, override read-only/conceptual intent, or restore an excluded domain.
  if (result.routes.length === 0 && semanticText
    && result.receipt.promptIntent.excludedSpans.length === 0
    && classifyOutcomeMode(text, semanticText).mode === 'executable') {
    result = routeFractalContext(root, { prompt: semanticText });
  }
  const candidates = result.routes.filter((route) => !route.dependency);
  // A universal code-change prerequisite does not displace a specialist. Mixed
  // specialist domains remain explicit uncertainty, not first-regex-wins.
  const specialists = candidates.filter(({ id }) => id !== 'before-edit-route');
  const domains = [...new Set((specialists.length ? specialists : candidates).map(({ domain }) => domain))];
  return {
    domain: domains.length === 1 ? domains[0] : 'unclassified',
    leafCandidates: candidates.map(({ id }) => id),
  };
}

function extractConstraintHints(text) {
  return [...new Set(String(text || '')
    .split(SENTENCE_SPLIT)
    .map((part) => part.trim())
    .filter((part) => /(?:不能|不要|不许|暂不|无需|只读|但|注意|约束|保持|现有|不得)/.test(part)))]
    .slice(0, 3);
}

function normalizeVoice(text) {
  const cleaned = String(text || '')
    .replace(FILLERS, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s，。、………—\\-]+/, '')
    .trim();
  return { normalized: cleaned, verbatim: extractVerbatimTokens(text) };
}

function scanSource(input) {
  return /经过语音|语音输入|口述|听写|转录|转写|voice/i.test(String(input)) ? 'voice' : '';
}

function readSchema(repo) {
  return JSON.parse(fs.readFileSync(path.join(repo, 'templates/prompt/structured-prompt.schema.json'), 'utf8'));
}

function cleanTextList(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(cleanPromptText)
    .filter(Boolean))];
}

export function validateOutcomeSideEffects(outcomeMode, sideEffects) {
  if (outcomeMode === undefined) return [];
  const errors = [];
  const effects = Array.isArray(sideEffects) ? sideEffects : [];
  const hasWrite = effects.includes('write');
  if (outcomeMode?.mode === 'executable' && !hasWrite) {
    errors.push('$.expectedSideEffects: executable outcome requires write');
  }
  if (outcomeMode?.mode !== 'executable' && hasWrite) {
    errors.push('$.expectedSideEffects: non-executable outcome must not request write');
  }
  if (effects.includes('none') && effects.length > 1) {
    errors.push('$.expectedSideEffects: none must be the only side effect');
  }
  return errors;
}

function alignmentRequested(args) {
  return Boolean(
    args.align
    || args.acceptance.length
    || args.outcomeSource
    || args.outcomeSourceRef
    || args.solutions.length
    || args.locks.length
    || args.allowedChanges.length
    || args.nonGoals.length
    || args.assumptions.length
    || args.expectedGoalAnchor,
  );
}

function validateCombined(value, schema, options = {}) {
  const alignment = validateStructuredPromptValue(value, schema, options);
  const outcomeErrors = validateOutcomeMode(value?.outcomeMode).slice(0, 50);
  const consistencyErrors = validateOutcomeSideEffects(
    value?.outcomeMode,
    value?.expectedSideEffects,
  ).slice(0, 50);
  const errors = [...alignment.errors, ...outcomeErrors, ...consistencyErrors];
  return {
    valid: errors.length === 0,
    schemaErrors: alignment.schemaErrors,
    alignmentErrors: alignment.semanticErrors,
    outcomeErrors,
    consistencyErrors,
    errors,
  };
}

function structurePrompt(args) {
  const raw = String(args.input || '');
  const modality = args.modality || scanSource(raw) || 'text';
  const isVoice = modality === 'voice';
  const { normalized, verbatim } = isVoice
    ? normalizeVoice(raw)
    : { normalized: raw.trim(), verbatim: extractVerbatimTokens(raw) };
  const recordId = `sp-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
  const semanticText = [args.intent, ...args.goals, ...args.acceptance].filter(Boolean).join('\n');
  const needsAlignment = alignmentRequested(args);
  const outcomeMode = classifyOutcomeMode(raw, semanticText);
  const expectedSideEffects = hintSideEffects(raw, semanticText);

  const structured = {
    schemaVersion: STRUCTURED_PROMPT_SCHEMA_VERSION,
    recordId,
    modality,
    source: isVoice ? 'reconstructed' : 'verbatim',
    intent: cleanPromptText(args.intent),
    goals: cleanTextList(args.goals),
    acceptance: cleanTextList(args.acceptance),
    constraints: [...new Set([
      ...extractConstraintHints(raw),
      ...(outcomeMode.writeScope === 'documents_only'
        ? ['Write only the requested document artifacts; do not change code, runtime rules or configuration.'] : []),
      ...args.constraints.map(cleanPromptText).filter(Boolean),
    ])],
    tradeoffs: [],
    inputs: verbatim,
    openQuestions: args.question ? [cleanPromptText(args.question)] : [],
    // Inferred intent/goals remain visible for Agent review; they are not new
    // prompt authority and cannot reintroduce work excluded by the raw input.
    routeHints: hintRoutes(raw, args.repo, semanticText),
    outcomeMode,
    expectedSideEffects,
  };
  if (isVoice) {
    structured.voiceFidelity = {
      reconstructed: normalized ? [normalized] : [],
      verbatim,
      lowConfidence: [],
    };
  }
  if (needsAlignment) {
    structured.goalAlignment = createGoalAlignment({
      intent: structured.intent,
      goals: structured.goals,
      acceptance: structured.acceptance,
      constraints: structured.constraints,
      tradeoffs: structured.tradeoffs,
      openQuestions: structured.openQuestions,
      outcomeSource: args.outcomeSource || 'explicit',
      outcomeSourceRef: args.outcomeSourceRef,
      solutionPreferences: args.solutions,
      lockedConstraints: args.locks,
      allowedChanges: args.allowedChanges,
      nonGoals: args.nonGoals,
      assumptions: args.assumptions,
    });
  }

  const validation = validateCombined(structured, readSchema(args.repo), {
    expectedGoalAnchor: args.expectedGoalAnchor,
  });
  const missingSemantic = [];
  if (!structured.intent) missingSemantic.push('intent');
  if (structured.goals.length === 0) missingSemantic.push('goals');
  if (needsAlignment && structured.acceptance.length === 0) missingSemantic.push('acceptance');
  if (needsAlignment && !args.outcomeSource) missingSemantic.push('outcomeSource');
  return {
    structured,
    validation: {
      ...validation,
      valid: validation.valid && missingSemantic.length === 0,
      missingSemantic,
    },
  };
}

function sinkWrite(sink, text) {
  return typeof sink === 'function' ? sink(text) : sink.write(text);
}

export function runPromptCli(argv, io = {}) {
  const out = (text) => sinkWrite(io.stdout || process.stdout, text);
  const err = (text) => sinkWrite(io.stderr || process.stderr, text);
  let args;
  try {
    args = parsePromptArgs(argv);
  } catch (error) {
    err(`devrules prompt error: ${error.message}\n`);
    return { exitCode: 1 };
  }
  if (args.help) {
    out(helpText() + '\n');
    return { exitCode: 0 };
  }

  if (args.subcommand === 'validate') {
    try {
      const value = JSON.parse(fs.readFileSync(args.input, 'utf8'));
      const validation = validateCombined(value, readSchema(args.repo), {
        expectedGoalAnchor: args.expectedGoalAnchor,
      });
      if (args.json) {
        out(JSON.stringify({
          valid: validation.valid,
          goalAnchorId: value?.goalAlignment?.goalAnchorId || null,
          outcomeMode: value?.outcomeMode?.mode || null,
          errors: validation.errors.slice(0, 20),
        }, null, 2) + '\n');
      } else {
        out(validation.valid
          ? 'structured prompt: valid\n'
          : `structured prompt: INVALID\n- ${validation.errors.slice(0, 10).join('\n- ')}\n`);
      }
      return { exitCode: validation.valid ? 0 : 1 };
    } catch (error) {
      err(`devrules prompt validate error: ${error.message}\n`);
      return { exitCode: 1 };
    }
  }

  if (args.subcommand === 'history') {
    try {
      const records = listPromptRecords({ sinceDays: args.days, limit: 200 });
      if (args.json) {
        out(JSON.stringify({ count: records.length, records }, null, 2) + '\n');
      } else {
        out(`prompt middle-layer ledger: ${records.length} record(s) in ${args.days} day(s)\n`);
        for (const record of records) {
          const anchor = record.goalAlignment?.goalAnchorId
            ? ` anchor=${record.goalAlignment.goalAnchorId}`
            : '';
          out(`- ${record.at} ${record.recordId} [${record.modality}/${record.source}] domain=${record.routeHints?.domain || '?'} mode=${record.outcomeMode?.mode || '?'} effects=${(record.expectedSideEffects || []).join(',')} outcome=${record.outcome === null ? '-' : String(record.outcome)}${anchor} | ${(record.intent || '(no intent)').slice(0, 60)}\n`);
        }
      }
      return { exitCode: 0 };
    } catch (error) {
      err(`devrules prompt history error: ${error.message}\n`);
      return { exitCode: 1 };
    }
  }

  if (args.subcommand === 'structure') {
    try {
      const result = structurePrompt(args);
      let ledgerWritten = false;
      if (args.ledger) {
        try {
          appendPromptRecord(buildLedgerRecord(result.structured, {
            inputDigestValue: inputDigest(args.input),
          }));
          ledgerWritten = true;
        } catch (ledgerError) {
          err(`ledger warning: ${ledgerError.message}\n`);
        }
      }

      if (args.json) {
        // Output only the schema-valid structured prompt. Never expose the
        // device-local ledger path or append out-of-schema receipt metadata.
        out(JSON.stringify(result.structured, null, 2) + '\n');
        if (ledgerWritten) err('prompt ledger: record appended\n');
      } else {
        const s = result.structured;
        out(`Structured prompt ${s.modality === 'voice' ? '(voice, reconstructed) ' : ''}${s.recordId}\n`);
        if (s.intent) out(`  intent : ${s.intent}\n`);
        if (s.goals.length) out(`  goals  : ${s.goals.join(' | ')}\n`);
        if (s.acceptance.length) out(`  success: ${s.acceptance.join(' | ')}\n`);
        if (s.goalAlignment) {
          out(`  anchor : ${s.goalAlignment.goalAnchorId}\n`);
          out(`  interp : ${s.goalAlignment.interpretationId}\n`);
        }
        out(`  module : ${s.modality}\n  domain : ${s.routeHints.domain}\n  mode   : ${s.outcomeMode.mode} (${s.outcomeMode.basis})\n  effects: ${s.expectedSideEffects.join(',')}\n`);
        if (s.constraints.length) {
          out(`  constr : ${s.constraints.map((item) => (
            typeof item === 'string' ? item : item.item
          )).join(' | ')}\n`);
        }
        if (s.inputs.length) out(`  tokens : ${s.inputs.join(', ')}\n`);
        if (s.voiceFidelity) out(`  voice  : ${s.voiceFidelity.reconstructed.join(' ') || '(empty)'}\n`);
        if (ledgerWritten) out('  ledger : appended to device-local prompt ledger\n');
      }

      const {
        valid,
        schemaErrors,
        alignmentErrors,
        outcomeErrors,
        consistencyErrors,
        missingSemantic,
      } = result.validation;
      if (!valid) {
        const reasons = [
          ...(missingSemantic || []).map((field) => `missing semantic ${field}`),
          ...(alignmentErrors || []),
          ...(outcomeErrors || []),
          ...(consistencyErrors || []),
          ...(schemaErrors || []),
        ];
        err(`structured prompt VALIDATION warnings:\n- ${reasons.slice(0, 10).join('\n- ')}\n`);
        return { exitCode: missingSemantic.length ? 2 : 1 };
      }
      return { exitCode: 0 };
    } catch (error) {
      err(`devrules prompt structure error: ${error.message}\n`);
      return { exitCode: 1 };
    }
  }

  err(`devrules prompt: unknown subcommand ${args.subcommand}\n`);
  return { exitCode: 1 };
}
