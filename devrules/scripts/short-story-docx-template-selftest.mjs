#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const TEMPLATE_PATH = path.join(
  TEMPLATE_ROOT,
  'templates',
  'content',
  'short-story-docx.md',
);
const CODEX_HOOK_PATH = path.join(
  TEMPLATE_ROOT,
  'hooks',
  'codex-global-code-health-hook.mjs',
);

function hookContext(prompt) {
  const result = spawnSync(process.execPath, [CODEX_HOOK_PATH], {
    cwd: TEMPLATE_ROOT,
    input: JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      cwd: TEMPLATE_ROOT,
      prompt,
    }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const output = result.stdout.trim() ? JSON.parse(result.stdout) : {};
  return output.hookSpecificOutput?.additionalContext || '';
}

const [template, contentIndex, rootIndex, hooksText] = await Promise.all([
  fs.readFile(TEMPLATE_PATH, 'utf8'),
  fs.readFile(path.join(TEMPLATE_ROOT, 'templates', 'content', 'README.md'), 'utf8'),
  fs.readFile(path.join(TEMPLATE_ROOT, 'templates', 'README.md'), 'utf8'),
  fs.readFile(path.join(TEMPLATE_ROOT, 'hooks', 'hooks.json'), 'utf8'),
]);

assert.match(template, /ownership: shared/);
assert.match(template, /governs: agent/);
assert.match(template, /activation: conditional/);
assert.match(template, /US Letter，8\.5 × 11 英寸/);
assert.match(template, /页边距[\s\S]*上下左右各 1 英寸/);
assert.match(template, /LXGW Heart Serif CHS/);
assert.match(template, /AaHouDiHei/);
assert.match(template, /#2E74B5/);
assert.match(template, /段后 8 pt/);
assert.match(template, /1\.333 倍行距/);
assert.match(template, /渲染全部页面为 PNG/);
assert.match(template, /用户本轮明确要求[\s\S]*用户指定的参考 DOCX[\s\S]*本模板/);
assert.doesNotMatch(template, /(?:\/Users\/|[A-Z]:\\Users\\)/);

assert.match(contentIndex, /`short-story-docx-editorial`/);
assert.match(contentIndex, /不依赖 Codex Personal Template/);
assert.match(rootIndex, /`content\/`/);
assert.match(rootIndex, /content\/short-story-docx\.md/);

const hooks = JSON.parse(hooksText);
const hook = hooks.hooks.find((entry) => entry.id === 'short-story-docx-output');
assert.ok(hook, 'short-story DOCX output hook must exist');
assert.equal(hook.routingPriority, 360);
assert.equal(hook.activation, 'conditional');
assert.equal(hook.decision_owner, 'user');
const primary = [...hook.read, ...hook.workflows].filter((entry) => entry.primary === true);
assert.equal(primary.length, 1);
assert.equal(primary[0].target, 'devrules/templates/content/short-story-docx.md');
assert.equal(primary[0].activation, 'always');

const chineseContext = hookContext('把这篇短篇小说排版成 DOCX');
assert.match(
  chineseContext,
  /short-story-docx-output -> templates\/content\/short-story-docx\.md/,
);

const englishContext = hookContext('Export this short story as a Word document');
assert.match(
  englishContext,
  /short-story-docx-output -> templates\/content\/short-story-docx\.md/,
);

const markdownOnlyContext = hookContext('把这篇短篇小说输出成 Markdown');
assert.doesNotMatch(markdownOnlyContext, /short-story-docx-output ->/);

process.stdout.write('short story DOCX template selftest: PASS\n');
