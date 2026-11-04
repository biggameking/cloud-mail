#!/usr/bin/env node
// A Skill projection that differs from the bundle only by CRLF line endings in
// text files (including SVG) is the same projection. A file-sync tool can copy
// a Windows device's CRLF projection onto another device; treating it as local
// drift makes bundle sync and the file sync overwrite each other.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';


import { projectionTree, readBundleSkillTree } from './devrules-lib/skills-bundle-projections.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-bundle-eol-'));
const write = async (file, content) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
};
try {
  const files = {
    'SKILL.md': '---\nname: demo\ndescription: Demo.\n---\n\n# Demo\n',
    'agents/openai.yaml': 'interface:\n  display_name: Demo\n',
    'assets/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg">\n  <path d="M0 0"/>\n</svg>\n',
  };
  for (const [relative, text] of Object.entries(files)) {
    await write(path.join(root, 'unix', 'demo', relative), text);
    await write(path.join(root, 'windows', 'demo', relative), text.replace(/\n/g, '\r\n'));
  }
  await write(path.join(root, 'unix', 'demo', 'assets', 'logo.png'), Buffer.from([0x89, 0x50, 0x0d, 0x0a]));
  await write(path.join(root, 'windows', 'demo', 'assets', 'logo.png'), Buffer.from([0x89, 0x50, 0x0d, 0x0a]));
  const unix = await projectionTree({ skillId: 'demo' }, path.join(root, 'unix', 'demo'));
  const windows = await projectionTree({ skillId: 'demo' }, path.join(root, 'windows', 'demo'));
  assert.equal(windows.digest, unix.digest, 'CRLF-only differences in text files, SVG included, are not drift');

  await write(path.join(root, 'windows', 'demo', 'assets', 'logo.png'), Buffer.from([0x89, 0x50, 0x0a]));
  const binaryChanged = await projectionTree({ skillId: 'demo' }, path.join(root, 'windows', 'demo'));
  assert.notEqual(binaryChanged.digest, unix.digest, 'binary bytes are never normalized');

  // Projections use committed bytes, not a stale CRLF working copy.
  const repo = path.join(root, 'bundle');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  await write(path.join(repo, 'skills', 'files', 'demo', 'SKILL.md'), files['SKILL.md']);
  await write(path.join(repo, 'skills', 'files', 'demo', 'assets', 'icon.svg'), files['assets/icon.svg']);
  git('init', '-q');
  git('config', 'user.email', 'selftest@example.invalid');
  git('config', 'user.name', 'selftest');
  git('add', '.');
  git('commit', '-q', '-m', 'fixture');
  await write(path.join(repo, 'skills', 'files', 'demo', 'assets', 'icon.svg'), files['assets/icon.svg'].replace(/\n/g, '\r\n'));
  const tree = await readBundleSkillTree(repo, { id: 'demo', path: 'skills/files/demo' });
  const icon = tree.files.find((file) => file.path === 'assets/icon.svg');
  assert.equal(icon.buffer.toString('utf8'), files['assets/icon.svg'], 'the projection source is the committed blob');
  console.log('skills-bundle-text-eol-selftest: ok');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
