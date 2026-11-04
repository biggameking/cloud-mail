#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const library = path.join(root, 'templates', 'ui', 'experience-patterns');

try {
  const options = parseArgs(process.argv.slice(2));
  const catalog = readJson(path.join(library, 'catalog.json'));
  let result;
  if (options.command === 'list') {
    result = { status: 'listed', entries: catalog.entries };
  } else {
    const entry = catalog.entries.find((candidate) => candidate.id === options.pattern);
    if (!entry) throw new Error(`unknown pattern: ${options.pattern}`);
    if (entry.artifactType !== 'experience-pattern') throw new Error(`${entry.id} is a complete Experience Pack; use design-experience-library.mjs`);
    const pattern = readJson(path.join(library, entry.path));
    if (options.command === 'show') {
      result = { status: 'shown', entry, pattern };
    } else {
      if (entry.maturity !== 'reusable') throw new Error(`${entry.id} is ${entry.maturity}; only reusable patterns can be applied`);
      const repo = path.resolve(options.repo);
      const target = path.join(repo, 'docs', 'design', 'experience', 'patterns', `${entry.id}.json`);
      const content = `${JSON.stringify(pattern, null, 2)}\n`;
      if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') !== content) {
        result = { status: 'conflict', id: entry.id, target, message: 'target pattern differs; merge instead of overwriting' };
        process.exitCode = 2;
      } else if (!options.apply) {
        result = { status: 'planned', id: entry.id, target };
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        atomicWrite(target, content);
        result = { status: 'applied', id: entry.id, target };
      }
    }
  }
  print(result, options.json);
} catch (error) {
  process.stderr.write(`[design-pattern-library] ${error.message}\n`);
  process.exitCode = 1;
}

function parseArgs(argv) {
  const options = { command: '', pattern: '', repo: '', apply: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--') && !options.command) options.command = arg;
    else if (arg === '--pattern') options.pattern = argv[++index] ?? '';
    else if (arg === '--repo') options.repo = argv[++index] ?? '';
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--json') options.json = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!['list', 'show', 'apply'].includes(options.command)) throw new Error('usage: design-pattern-library.mjs <list|show|apply> [--pattern <id>] [--repo <dir>] [--apply] [--json]');
  if (options.command !== 'list' && !options.pattern) throw new Error(`${options.command} requires --pattern <id>`);
  if (options.command === 'apply' && !options.repo) throw new Error('apply requires --repo <dir>');
  return options;
}

function print(result, json) {
  if (json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else if (result.entries) for (const entry of result.entries) process.stdout.write(`${entry.id}\t${entry.level}\t${entry.maturity}\n`);
  else process.stdout.write(`[design-pattern-library] ${result.status}: ${result.id ?? result.entry?.id}\n`);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function atomicWrite(file, content) {
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, content, { mode: 0o644 });
  fs.renameSync(temporary, file);
}
