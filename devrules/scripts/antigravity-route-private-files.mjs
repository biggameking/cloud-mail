import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function entry(file) {
  try { return fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function systemAlias(file) {
  // macOS exposes these fixed system paths as aliases into /private.
  return process.platform === 'darwin' && ['/var', '/tmp', '/etc'].includes(file)
    && fs.realpathSync(file) === `/private${file}`;
}

function parents(file) {
  const root = path.parse(file).root;
  const result = [];
  let current = root;
  for (const part of path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = entry(current);
    if (stat?.isSymbolicLink() && systemAlias(current)) continue;
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('private-parent-not-directory-or-symlink');
    result.push(current);
  }
  return result;
}

export function inspectPrivatePath(file) {
  parents(path.resolve(file));
  const stat = entry(file);
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)) {
    throw new Error('private-file-not-regular-or-linked');
  }
  return stat;
}

function sameIdentity(first, second) {
  return first === null ? second === null
    : second && first.dev === second.dev && first.ino === second.ino;
}

function physicalLocation(file) {
  let current = path.resolve(file);
  const missing = [];
  while (!entry(current)) {
    missing.unshift(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current) throw new Error('private-path-root-unavailable');
    current = parent;
  }
  const resolved = path.join(fs.realpathSync(current), ...missing);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function validatePrivateDestinations(outputs, inputs = []) {
  for (const output of outputs) inspectPrivatePath(output);
  const destinations = outputs.map(physicalLocation);
  const sources = inputs.map(physicalLocation);
  const overlaps = (a, b) => a === b || a.startsWith(`${b}${path.sep}`) || b.startsWith(`${a}${path.sep}`);
  for (let index = 0; index < destinations.length; index += 1) {
    const otherPaths = [...destinations.slice(index + 1), ...sources];
    if (otherPaths.some(other => overlaps(destinations[index], other))) throw new Error('private-destination-path-collision');
  }
}

export function ensurePrivateParents(file) {
  inspectPrivatePath(file);
  for (const parent of parents(path.resolve(file))) {
    if (!entry(parent)) fs.mkdirSync(parent, { mode: 0o700 });
  }
  inspectPrivatePath(file);
}

export function readPrivateText(file) {
  const before = inspectPrivatePath(file);
  if (!before) return null;
  const handle = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(handle);
    if (!opened.isFile() || opened.nlink !== 1 || !sameIdentity(before, opened)) throw new Error('private-file-identity-changed');
    return fs.readFileSync(handle, 'utf8');
  } finally { fs.closeSync(handle); }
}

export function validateRouteDestinations(configPath, config) {
  const outputs = [path.resolve(configPath), path.resolve(config.wrapperPath)];
  validatePrivateDestinations(outputs, [config.binaryPath]);
  const home = physicalLocation(config.dedicatedHome);
  for (const output of outputs) {
    const file = physicalLocation(output);
    if (home === file || home.startsWith(`${file}${path.sep}`)) throw new Error('route-home-path-collision');
  }
}

export function writePrivateFile(file, content, mode) {
  const before = inspectPrivatePath(file);
  ensurePrivateParents(file);
  const directory = path.dirname(file);
  // Existing parents may be shared by other tools; only newly created
  // directories receive private permissions. File modes stay explicit.
  const temporary = path.join(directory, `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
  const handle = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), mode);
  try {
    try { fs.writeFileSync(handle, content); fs.fchmodSync(handle, mode); }
    finally { fs.closeSync(handle); }
    if (!sameIdentity(before, inspectPrivatePath(file))) throw new Error('private-file-identity-changed');
    if (before) fs.renameSync(temporary, file);
    else fs.linkSync(temporary, file); // New files must not replace a concurrent creator.
  } finally {
    try { fs.unlinkSync(temporary); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
