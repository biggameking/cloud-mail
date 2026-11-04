import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

function managedBlock(reference) {
  const id = Buffer.from(reference.credentialId, 'utf8').toString('base64url');
  return {
    start: `# DEVRULES:CREDENTIAL:${id}-START`,
    end: `# DEVRULES:CREDENTIAL:${id}-END`,
  };
}
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function blockPattern(reference, flags = '') {
  const markers = managedBlock(reference);
  return new RegExp(
    `(?:^|\\n)${escapeRegex(markers.start)}\\n[\\s\\S]*?\\n${escapeRegex(markers.end)}(?:\\n|$)`,
    flags,
  );
}

function encodeDotEnvValue(secret) {
  if (/[\0\r\n']/.test(secret)) {
    throw new Error('materialized-env-file supports only single-line values without single quotes; use process-env or protected-file activation');
  }
  return `'${secret}'`;
}

export function renderCredentialBlock(reference, secret) {
  const markers = managedBlock(reference);
  return [
    markers.start,
    `${reference.activation.environmentVariable}=${encodeDotEnvValue(secret)}`,
    markers.end,
  ].join('\n');
}

function contentWithoutCredentialBlock(content, reference) {
  const pattern = blockPattern(reference, 'g');
  return content.replace(pattern, '\n').replace(/^\n+|\n+$/g, '');
}

export function assertNoHumanCredentialVariable(content, reference) {
  const withoutManaged = contentWithoutCredentialBlock(content, reference);
  const variablePattern = new RegExp(
    `^\\s*(?:export\\s+)?${escapeRegex(reference.activation.environmentVariable)}\\s*=`,
    'm',
  );
  if (variablePattern.test(withoutManaged)) {
    throw new Error(
      `${reference.activation.environmentVariable} already has a human-owned entry; remove or rename it before managed materialization`,
    );
  }
}

export function replaceCredentialBlock(content, reference, replacement) {
  const withoutManaged = contentWithoutCredentialBlock(content, reference);
  if (replacement) assertNoHumanCredentialVariable(content, reference);
  const parts = [withoutManaged, replacement].filter(Boolean);
  return parts.length ? `${parts.join('\n\n')}\n` : '';
}

async function gitIgnored(repoRoot, relativePath, options = {}) {
  const spawn = options.spawnSyncImpl || spawnSync;
  const result = spawn('git', ['-C', repoRoot, 'check-ignore', '--quiet', '--', relativePath], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  return result?.status === 0;
}

export async function resolveMaterializationTarget(repo, outputPath, options = {}) {
  const platform = options.platform || process.platform;
  if (options.requireSecurePermissions !== false && platform === 'win32') {
    throw new Error('materialized-env-file is unsupported on Windows until a verified user-only ACL adapter is available');
  }
  const repoRoot = await fs.realpath(path.resolve(repo));
  const target = path.resolve(repoRoot, outputPath || '.env.local');
  const relativePath = path.relative(repoRoot, target).replace(/\\/g, '/');
  if (!relativePath || relativePath.startsWith('../') || path.isAbsolute(relativePath)) {
    throw new Error('materialized environment file must be a file inside the selected repository');
  }
  const parentReal = await fs.realpath(path.dirname(target)).catch(() => '');
  if (
    !parentReal
    || (parentReal !== repoRoot && !parentReal.startsWith(`${repoRoot}${path.sep}`))
  ) {
    throw new Error('materialization parent must already exist inside the selected repository and may not escape through a symlink');
  }
  const targetStat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (targetStat?.isSymbolicLink() || (targetStat && !targetStat.isFile())) {
    throw new Error('materialization target must be a regular file, never a symlink or special file');
  }
  const ignored = await gitIgnored(repoRoot, relativePath, options);
  if (options.requireIgnored !== false && !ignored) {
    throw new Error(`refusing to materialize secret because Git does not ignore ${relativePath}`);
  }
  return {
    repoRoot,
    target,
    relativePath,
    exists: Boolean(targetStat),
    gitIgnored: ignored,
  };
}
