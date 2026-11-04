#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildSkillsRegistry,
  recommendHostSkills,
} from './devrules-lib/skills-registry.mjs';

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-host-selftest-'));
  try {
    const fixtureHome = path.join(tempRoot, 'home');
    await write(
      path.join(
        fixtureHome,
        '.codex',
        'plugins',
        'cache',
        'openai-curated-remote',
        'figma',
        '1.0.0',
        'skills',
        'figma-swiftui',
        'SKILL.md',
      ),
      [
        '---',
        'name: figma-swiftui',
        'description: Translate Figma designs into SwiftUI interfaces for iOS apps.',
        '---',
        '# Figma SwiftUI',
        '',
      ].join('\n'),
    );
    const env = {
      ...process.env,
      HOME: fixtureHome,
      USERPROFILE: fixtureHome,
    };
    const registry = await buildSkillsRegistry({ env });
    assert.equal(registry.hostCapabilityCount, 1);
    assert.equal(registry.hostCapabilities.length, 1);
    assert.ok(registry.hostRoots.some((root) => (
      root.surface === 'codex-host-plugin'
      && root.exists
      && root.portable === false
      && root.readOnly
    )));

    const [capability] = registry.hostCapabilities;
    assert.equal(capability.qualifiedName, 'figma:figma-swiftui');
    assert.equal(capability.invocation, '$figma:figma-swiftui');
    assert.equal(capability.portable, false);
    assert.equal(capability.hostProvided, true);
    assert.equal(capability.readOnly, true);

    const positive = await recommendHostSkills(
      'Design an iOS SwiftUI screen from Figma',
      { registry },
    );
    assert.equal(positive[0].qualifiedName, 'figma:figma-swiftui');
    assert.equal(positive[0].authority, 'host');
    assert.equal(positive[0].readOnly, true);

    const unrelated = await recommendHostSkills(
      'Audit DevOps Agent rules, workflows, scripts, and tests',
      { registry },
    );
    assert.deepEqual(unrelated, []);
    process.stdout.write('skills host capabilities selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`skills host capabilities selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
