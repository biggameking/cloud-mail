// Isolated i18n CLI fixtures and common resource setup.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(scriptDir, 'i18n-maintenance.mjs');
export const cli = path.join(scriptDir, 'devrules.mjs');

export function invoke(repo, args, executable = script) {
  const result = spawnSync(process.execPath, [executable, ...args, '--repo', repo, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  let value = null;
  if (result.stdout.trim()) value = JSON.parse(result.stdout);
  return { status: result.status, value, stderr: result.stderr };
}

export function ok(repo, args, executable = script) {
  const result = invoke(repo, args, executable);
  assert.equal(result.status, 0, `${args.join(' ')} failed: ${result.stderr || JSON.stringify(result.value)}`);
  return result.value;
}

export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function fixture(prefix, callback) {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    await callback(repo);
  } finally {
    await fs.rm(repo, { recursive: true, force: true });
  }
}

export async function writeBaseConfig(repo, overrides = {}) {
  await writeJson(path.join(repo, 'devrules', 'config.json'), {
    schemaVersion: 1,
    i18n: {
      enabled: true,
      sourceLocale: 'en',
      requiredLocales: ['en', 'zh'],
      sourceRoots: ['src'],
      resourceFiles: ['locales/**/*.json'],
      ...overrides,
    },
  });
}

export async function writeWebHappyPath(repo, extraSource = '') {
  await writeBaseConfig(repo);
  await writeJson(path.join(repo, 'package.json'), {
    private: true,
    dependencies: { react: 'test-fixture' },
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'app.tsx'),
    `export const title = t("app.title");\nexport const cta = localizedText("app.cta");\n${extraSource}`,
  );
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), {
    app: { title: 'Welcome to the dashboard', cta: 'Start your free trial now' },
  });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    app: { title: '欢迎来到控制台', cta: '立即开始免费试用' },
  });
}
