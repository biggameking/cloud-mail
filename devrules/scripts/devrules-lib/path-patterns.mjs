import path from 'node:path';

export function toPosixPath(value) {
  return value.split(path.sep).join('/').replace(/^\.\//, '');
}

export function globToRegExp(pattern) {
  let source = '^';
  const normalized = toPosixPath(pattern);
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === '*' && normalized[index + 1] === '*') {
      source += '.*';
      index += 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
    }
  }
  return new RegExp(`${source}$`);
}

export function matchesAnyPath(relativePath, patterns) {
  const candidate = toPosixPath(relativePath);
  return patterns.some((pattern) => {
    const normalized = toPosixPath(pattern);
    return candidate === normalized
      || candidate.startsWith(`${normalized.replace(/\/$/, '')}/`)
      || globToRegExp(normalized).test(candidate);
  });
}
