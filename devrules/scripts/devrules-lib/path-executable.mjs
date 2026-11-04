import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

function windowsPathExtensions() {
  return String(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
}

function candidateNames(name) {
  if (process.platform !== 'win32') return [name];
  const extension = path.extname(name);
  const pathext = windowsPathExtensions();
  if (extension && pathext.some((item) => item.toLowerCase() === extension.toLowerCase())) {
    return [name];
  }
  return [name, ...pathext.map((item) => `${name}${item}`)];
}

export async function resolveExecutableOnPath(name, pathValue = process.env.PATH || '') {
  for (const directory of String(pathValue).split(path.delimiter).filter(Boolean)) {
    for (const candidateName of candidateNames(name)) {
      const candidate = path.join(directory, candidateName);
      if (await fs.access(candidate, fsConstants.X_OK).then(() => true).catch(() => false)) {
        return candidate;
      }
    }
  }
  return null;
}

export async function executableOnPath(name, pathValue = process.env.PATH || '') {
  return Boolean(await resolveExecutableOnPath(name, pathValue));
}
