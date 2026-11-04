#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runContentInspectionCommand } from './devrules-lib/content-inspection-command.mjs';
import { contentInspectionDependencyStatus } from './devrules-lib/content-inspection-external.mjs';

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-content-command-'));
  try {
    const markdownPath = path.join(root, 'guide.md');
    await fs.writeFile(markdownPath, '# Guide\n\n## First\n\nSemantic content.\n', 'utf8');
    const outline = await runContentInspectionCommand('outline', { file: markdownPath });
    assert.equal(outline.outline.document.title, 'Guide');
    assert.equal(outline.outline.parser.id, 'native-markdown');

    const read = await runContentInspectionCommand('read', { file: markdownPath, select: 'document:1' });
    assert.match(read.markdown, /Semantic content/u);
    await assert.rejects(runContentInspectionCommand('read', { file: markdownPath }), /requires --select/u);

    const contentVerification = await runContentInspectionCommand('verify', { file: markdownPath, concern: 'content' });
    assert.equal(contentVerification.verification.required, false);
    const layoutVerification = await runContentInspectionCommand('verify', { file: markdownPath, concern: 'layout' });
    assert.equal(layoutVerification.verification.required, true);
    assert.equal(layoutVerification.verification.targets[0].value, 'document:1');

    const pdfPath = path.join(root, 'paper.pdf');
    await fs.writeFile(pdfPath, '%PDF-1.7\nfixture', 'utf8');
    const fallback = await runContentInspectionCommand('inspect', { file: pdfPath }, {
      extractXberg: async () => ({ text: '# Paper\n\nRecovered PDF text.\n', parserId: 'xberg-1.0.12' }),
    });
    assert.equal(fallback.ir.parser.id, 'xberg-1.0.12');
    assert.equal(fallback.ir.quality.requiresVisual, false);
    assert.match(fallback.markdown, /Recovered PDF text/u);

    const dependency = await runContentInspectionCommand('dependency-install', {
      python: '/example/python3', 'config-root': path.join(root, 'config'), apply: false,
    });
    assert.equal(dependency.dependency.status, 'dry-run');
    assert.equal(dependency.dependency.paths.configRoot, path.join(root, 'config'));

    const tamperedRoot = path.join(root, 'tampered-config');
    await fs.mkdir(path.join(tamperedRoot, 'content-inspection'), { recursive: true });
    await fs.writeFile(path.join(tamperedRoot, 'content-inspection', 'dependencies.json'), JSON.stringify({
      schemaVersion: 1,
      xberg: { version: '1.0.12', python: '/example/python3', pythonPath: '/tmp/unmanaged-xberg', localOnly: true, ocrDefault: false },
    }));
    const tampered = await contentInspectionDependencyStatus({ configRoot: tamperedRoot }, {
      run: async () => { throw new Error('untrusted configuration must not execute'); },
    });
    assert.equal(tampered.status, 'invalid');
    assert.match(tampered.reason, /outside the managed version directory/u);

    const linkedRoot = path.join(root, 'linked-config');
    const linkedDependencyRoot = path.join(linkedRoot, 'content-inspection');
    const linkedVersionRoot = path.join(linkedDependencyRoot, 'xberg', '1.0.12');
    await fs.mkdir(linkedVersionRoot, { recursive: true, mode: 0o700 });
    await fs.chmod(linkedDependencyRoot, 0o700);
    await fs.chmod(linkedVersionRoot, 0o700);
    await fs.symlink(root, path.join(linkedVersionRoot, 'pythonpath'));
    const linkedConfigPath = path.join(linkedDependencyRoot, 'dependencies.json');
    await fs.writeFile(linkedConfigPath, JSON.stringify({
      schemaVersion: 1,
      xberg: { version: '1.0.12', python: '/example/python3', pythonPath: path.join(linkedVersionRoot, 'pythonpath'), localOnly: true, ocrDefault: false },
    }), { mode: 0o600 });
    const linked = await contentInspectionDependencyStatus({ configRoot: linkedRoot }, {
      run: async () => { throw new Error('symbolic dependency path must not execute'); },
    });
    assert.equal(linked.status, 'invalid');
    assert.match(linked.reason, /must not be a symbolic link/u);

    console.log('content inspection command selftest: pass');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
