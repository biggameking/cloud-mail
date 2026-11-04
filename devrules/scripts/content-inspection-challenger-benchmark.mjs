#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';

import { inspectContentFile } from './devrules-lib/content-inspection-engine.mjs';
import { renderContentMarkdown } from './devrules-lib/content-inspection-markdown.mjs';

const execFileAsync = promisify(execFile);

function parseArgs(argv) {
  const result = { engines: ['native'], python: 'python3', pythonPaths: {}, timeoutMs: 120_000 };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--corpus') result.corpus = value;
    else if (flag === '--python') result.python = value;
    else if (flag === '--engine') result.engines.push(value);
    else if (flag === '--pythonpath') {
      const separator = value.indexOf('=');
      if (separator < 1) throw new Error('--pythonpath must use engine=/absolute/path');
      result.pythonPaths[value.slice(0, separator)] = value.slice(separator + 1);
    } else if (flag === '--timeout-ms') result.timeoutMs = Number(value);
    else continue;
    index += 1;
  }
  if (!result.corpus) throw new Error('--corpus is required');
  result.engines = [...new Set(result.engines)];
  if (!Number.isSafeInteger(result.timeoutMs) || result.timeoutMs < 1) throw new Error('--timeout-ms must be a positive integer');
  return result;
}

async function externalText(engine, file, options) {
  const adapter = path.resolve('scripts/content-inspection-challenger-adapter.py');
  const env = { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' };
  if (options.pythonPaths[engine]) env.PYTHONPATH = options.pythonPaths[engine];
  const { stdout } = await execFileAsync(options.python, [adapter, engine, file], {
    encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024, timeout: options.timeoutMs,
  });
  return stdout;
}

async function runOne(engine, file, options) {
  const startedAt = performance.now();
  try {
    const ir = engine === 'native' ? await inspectContentFile(file) : null;
    const text = ir ? renderContentMarkdown(ir) : await externalText(engine, file, options);
    const outputCharacters = [...text].length;
    return {
      ok: true,
      elapsedMs: Math.round(performance.now() - startedAt),
      outputCharacters,
      outputBytes: Buffer.byteLength(text),
      estimatedPromptTokens: Math.ceil(outputCharacters / 4),
      renderedUnitCount: 0,
      semanticUnitCount: ir?.document.unitCount ?? null,
      text,
    };
  } catch (error) {
    return { ok: false, elapsedMs: Math.round(performance.now() - startedAt), outputCharacters: 0, outputBytes: 0, estimatedPromptTokens: 0, renderedUnitCount: 0, semanticUnitCount: null, error: error.message, text: '' };
  }
}

function score(run, fixture) {
  const required = fixture.required || [];
  const bonus = fixture.bonus || [];
  const requiredHits = required.filter((term) => run.text.includes(term));
  const bonusHits = bonus.filter((term) => run.text.includes(term));
  return {
    requiredHits: requiredHits.length,
    requiredTotal: required.length,
    bonusHits: bonusHits.length,
    bonusTotal: bonus.length,
    score: required.length ? requiredHits.length / required.length : 1,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const corpus = path.resolve(options.corpus);
  const manifest = JSON.parse(await fs.readFile(path.join(corpus, 'manifest.json'), 'utf8'));
  const rows = [];
  for (const engine of options.engines) {
    for (const fixture of manifest.fixtures) {
      const run = await runOne(engine, path.join(corpus, fixture.file), options);
      rows.push({ engine, file: fixture.file, ok: run.ok, elapsedMs: run.elapsedMs, outputCharacters: run.outputCharacters, outputBytes: run.outputBytes, estimatedPromptTokens: run.estimatedPromptTokens, renderedUnitCount: run.renderedUnitCount, semanticUnitCount: run.semanticUnitCount, error: run.error || '', ...score(run, fixture) });
    }
  }
  const summary = options.engines.map((engine) => {
    const selected = rows.filter((row) => row.engine === engine);
    return {
      engine,
      passedFiles: selected.filter((row) => row.ok && row.score === 1).length,
      totalFiles: selected.length,
      elapsedMs: selected.reduce((total, row) => total + row.elapsedMs, 0),
      outputCharacters: selected.reduce((total, row) => total + row.outputCharacters, 0),
      outputBytes: selected.reduce((total, row) => total + row.outputBytes, 0),
      estimatedPromptTokens: selected.reduce((total, row) => total + row.estimatedPromptTokens, 0),
      renderedUnitCount: selected.reduce((total, row) => total + row.renderedUnitCount, 0),
      requiredHits: selected.reduce((total, row) => total + row.requiredHits, 0),
      requiredTotal: selected.reduce((total, row) => total + row.requiredTotal, 0),
      bonusHits: selected.reduce((total, row) => total + row.bonusHits, 0),
      bonusTotal: selected.reduce((total, row) => total + row.bonusTotal, 0),
    };
  });
  console.log(JSON.stringify({ schemaVersion: 1, kind: 'devrules-content-inspection-benchmark', corpus, summary, rows }, null, 2));
}

await main();
