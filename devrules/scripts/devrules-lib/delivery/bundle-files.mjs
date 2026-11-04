import fs from 'node:fs';
import path from 'node:path';

function statEntry(file) {
  try { return fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export function readDeliveryText(file) {
  const stat = statEntry(file);
  // Three different situations used to collapse into one message that named the
  // wrong cause: a path that does not exist was reported as a symlink problem,
  // which sends a reader looking for a symlink that was never there. Name the
  // actual condition, and name the path, so the diagnostic can be acted on
  // without reproducing it.
  if (!stat) throw new Error(`delivery input does not exist: ${file}`);
  if (stat.isSymbolicLink()) throw new Error(`delivery input must not be a symlink: ${file}`);
  if (!stat.isFile()) throw new Error(`delivery input must be a regular file: ${file}`);
  const handle = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(handle);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) {
      throw new Error('delivery input identity changed before reading');
    }
    return fs.readFileSync(handle, 'utf8');
  } finally { fs.closeSync(handle); }
}

// Inspect the whole path before creating any directory. Only the selected root's
// physical location is trusted; every child must be a real directory.
export function prepareDeliveryBundle(root, directory, filenames) {
  const rootStat = statEntry(root);
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) throw new Error('delivery root must be a directory, not a symlink');
  const relative = path.relative(root, directory);
  if (!relative || path.isAbsolute(relative) || relative.split(path.sep).includes('..')) {
    throw new Error('delivery bundle must stay inside its root');
  }
  const physicalRoot = fs.realpathSync(root);
  const parents = [];
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    const stat = statEntry(current);
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('delivery parent is not a directory or is a symlink');
    if (stat && fs.realpathSync(current) !== path.join(physicalRoot, path.relative(root, current))) {
      throw new Error('delivery parent changed physical identity');
    }
    parents.push(current);
  }
  for (const name of filenames) {
    if (path.basename(name) !== name || statEntry(path.join(directory, name))) {
      throw new Error(`delivery bundle target already exists or is invalid: ${name}`);
    }
  }
  for (const parent of parents) {
    const stat = statEntry(parent);
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('delivery parent changed to a symlink or non-directory');
    if (!stat) fs.mkdirSync(parent);
    if (fs.realpathSync(parent) !== path.join(physicalRoot, path.relative(root, parent))) {
      throw new Error('delivery parent changed physical identity');
    }
  }
}

export function writeDeliveryFile(file, content) {
  const parent = statEntry(path.dirname(file));
  if (!parent?.isDirectory() || parent.isSymbolicLink()) throw new Error('delivery file parent must be a directory, not a symlink');
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0);
  const handle = fs.openSync(file, flags, 0o644);
  try { fs.writeFileSync(handle, content); }
  finally { fs.closeSync(handle); }
}
