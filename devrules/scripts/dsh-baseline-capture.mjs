#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { buildSkillsDispatchIndex } from './devrules-lib/skills-dispatch-command.mjs';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'integrations', 'deepseek-harness', 'baseline');
const PRESET_OUTPUT = path.join(ROOT, 'integrations', 'deepseek-harness', 'presets', 'devrules-standard');
const PACKAGE = '@deepseek-ai/dsh@0.1.0-rc.6';

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function run(command, args, options = {}) {
  return execFileAsync(command, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, ...options });
}

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-baseline.'));
  const dshHome = path.join(temp, 'home');
  try {
    await fs.mkdir(dshHome, { recursive: true });
    const environment = { ...process.env, DSH_HOME: dshHome };
    const dumps = {};
    for (const profile of ['web', 'headless']) {
      const { stdout } = await run('npx', ['-y', PACKAGE, '--profile', profile, '--dump-config'], { env: environment });
      dumps[profile] = stdout;
    }
    const { stdout: packName } = await run('npm', ['pack', PACKAGE, '--silent'], { cwd: temp });
    const tarball = path.join(temp, packName.trim().split(/\r?\n/).at(-1));
    const { stdout: preset } = await run('tar', ['-xOzf', tarball, 'package/config/agent-presets/standard/agent.cordis.yml']);
    const managedPreset = preset.replace(
      /(- id: skill-filesystem\n  name: '@deepseek-ai\/dsh-skill-filesystem')/,
      "$1\n  disabled: true\n  # devrules-governed supplies hot/cold authority and project-local Skills.",
    );
    if (managedPreset === preset) throw new Error('Upstream standard preset did not contain the expected skill-filesystem row');
    const index = await buildSkillsDispatchIndex();
    const hot = index.skills.filter((skill) => skill.activation === 'hot');
    const catalogBytes = (skills) => Buffer.byteLength(skills.map(({ name, description }) => `${name}: ${description}`).join('\n'));
    const metrics = {
      empty: { skillCount: 0, catalogBytes: 0, estimatedTokens: 0 },
      hot: { skillCount: hot.length, catalogBytes: catalogBytes(hot), estimatedTokens: Math.ceil(catalogBytes(hot) / 4) },
      full: { skillCount: index.skills.length, catalogBytes: catalogBytes(index.skills), estimatedTokens: Math.ceil(catalogBytes(index.skills) / 4) },
    };
    const observation = {
      schemaVersion: 1,
      capturedAt: new Date().toISOString(),
      isolated: true,
      package: PACKAGE,
      runtime: { node: process.version, platform: process.platform, arch: process.arch },
      dumps: Object.fromEntries(Object.entries(dumps).map(([profile, value]) => [profile, {
        bytes: Buffer.byteLength(value), sha256: sha256(value),
      }])),
      upstreamStandardPreset: { bytes: Buffer.byteLength(preset), sha256: sha256(preset) },
      managedPreset: { bytes: Buffer.byteLength(managedPreset), sha256: sha256(managedPreset) },
      skills: { catalogDigest: index.catalogDigest, profileDigest: index.profileDigest, metrics },
      caveats: [
        "estimatedTokens uses four UTF-8 bytes per token only as a stable local cost proxy; model-tokenizer budgets require provider-specific measurement",
        "Goal lifecycle requiring a model or durable interactive session is covered by composition and scripted-runtime smoke, not this keyless dump capture"
      ]
    };
    await fs.mkdir(OUTPUT, { recursive: true });
    await fs.mkdir(PRESET_OUTPUT, { recursive: true });
    await Promise.all([
      fs.writeFile(path.join(OUTPUT, 'web.dump.yml'), dumps.web, 'utf8'),
      fs.writeFile(path.join(OUTPUT, 'headless.dump.yml'), dumps.headless, 'utf8'),
      fs.writeFile(path.join(OUTPUT, 'observation.json'), `${JSON.stringify(observation, null, 2)}\n`, 'utf8'),
      fs.writeFile(path.join(PRESET_OUTPUT, 'agent.cordis.yml'), managedPreset, 'utf8'),
    ]);
    process.stdout.write(`${JSON.stringify(observation, null, 2)}\n`);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

await main();
