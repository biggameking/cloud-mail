import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function defaultPathExists(candidate) {
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultReadDirectory(directory) {
  try {
    return fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function selectedDeveloperDir(env) {
  try {
    return execFileSync('xcode-select', ['-p'], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/**
 * Resolve the Developer directory used by Simulator commands.
 *
 * Xcode may be installed as /Applications/Xcode.app or as a versioned app
 * such as /Applications/Xcode-16.3.0.app. Prefer an explicit environment
 * override and xcode-select, then inspect the bounded /Applications Xcode
 * candidates. The caller still verifies that simctl is executable.
 */
export function resolveDeveloperDir({
  platform = process.platform,
  env = process.env,
  applicationsDirectory = '/Applications',
  pathExists = defaultPathExists,
  readDirectory = defaultReadDirectory,
  selectDeveloperDir = selectedDeveloperDir,
} = {}) {
  if (platform !== 'darwin') return null;

  const candidates = [];
  const add = (candidate) => {
    const normalized = String(candidate || '').trim().replace(/\/$/, '');
    if (normalized && !candidates.includes(normalized)) candidates.push(normalized);
  };

  add(env?.DEVELOPER_DIR);
  add(selectDeveloperDir(env));
  add(path.join(applicationsDirectory, 'Xcode.app', 'Contents', 'Developer'));

  readDirectory(applicationsDirectory)
    .filter((name) => /^Xcode(?:-[^/]*)?\.app$/i.test(name))
    .sort((left, right) => right.localeCompare(left))
    .forEach((name) => add(path.join(applicationsDirectory, name, 'Contents', 'Developer')));

  return candidates.find((candidate) => pathExists(path.join(candidate, 'usr', 'bin', 'simctl'))) || null;
}
