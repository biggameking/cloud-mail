// Repository-neutral facts for a project showcase: release identity (from the
// repository's own version source), release history (CHANGELOG or annotated
// tags) and a tracked-file inventory. Nothing here is specific to devrules.

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SEMVER = /^v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/;

function readText(root, relPath) {
  try {
    return fs.readFileSync(path.join(root, relPath), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return null;
    throw error;
  }
}

function readJson(root, relPath) {
  const text = readText(root, relPath);
  return text === null ? null : JSON.parse(text);
}

function git(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function tomlVersion(text, sections) {
  if (!text) return '';
  let current = '';
  for (const line of text.split('\n')) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      current = header[1].trim();
      continue;
    }
    const value = /^\s*version\s*=\s*["']([^"']+)["']/.exec(line);
    if (value && sections.includes(current)) return value[1];
  }
  return '';
}

function tomlName(text, sections) {
  if (!text) return '';
  let current = '';
  for (const line of text.split('\n')) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      current = header[1].trim();
      continue;
    }
    const value = /^\s*name\s*=\s*["']([^"']+)["']/.exec(line);
    if (value && sections.includes(current)) return value[1];
  }
  return '';
}

// Ordered version sources. The first source with a SemVer value wins; the
// repository is "versioned" when any source exists.
export function detectVersionSource(root) {
  const template = readJson(root, 'template.json');
  if (template?.version && SEMVER.test(template.version)) {
    return { source: 'template.json', version: template.version.replace(/^v/, ''), revision: Number.isInteger(template.revision) ? template.revision : null, name: String(template.templateId || '').split('/').at(-1) };
  }
  const pkg = readJson(root, 'package.json');
  if (pkg?.version && SEMVER.test(pkg.version)) return { source: 'package.json', version: pkg.version.replace(/^v/, ''), revision: null, name: String(pkg.name || '').replace(/^@[^/]+\//, '') };
  const pyproject = readText(root, 'pyproject.toml');
  const pyVersion = tomlVersion(pyproject, ['project', 'tool.poetry']);
  if (SEMVER.test(pyVersion)) return { source: 'pyproject.toml', version: pyVersion.replace(/^v/, ''), revision: null, name: tomlName(pyproject, ['project', 'tool.poetry']) };
  const cargo = readText(root, 'Cargo.toml');
  const cargoVersion = tomlVersion(cargo, ['package', 'workspace.package']);
  if (SEMVER.test(cargoVersion)) return { source: 'Cargo.toml', version: cargoVersion.replace(/^v/, ''), revision: null, name: tomlName(cargo, ['package']) };
  const versionFile = readText(root, 'VERSION')?.split('\n')[0].trim() || '';
  if (SEMVER.test(versionFile)) return { source: 'VERSION', version: versionFile.replace(/^v/, ''), revision: null, name: '' };
  const tag = git(root, ['tag', '--list', 'v[0-9]*', '--sort=-v:refname'])?.split('\n').find((line) => SEMVER.test(line));
  if (tag) return { source: 'git tag', version: tag.replace(/^v/, ''), revision: null, name: '' };
  return null;
}

function headline(point) {
  const bold = /^\*\*(.+?)\*\*/.exec(point);
  if (bold) return bold[1].replace(/[.。]\s*$/, '');
  const plain = point.replace(/\*\*/g, '');
  const sentence = /^(.+?[.。])(\s|$)/.exec(plain);
  const text = sentence ? sentence[1] : plain;
  if (text.length <= 120) return text.replace(/[.。]\s*$/, '');
  const cut = text.slice(0, 117);
  return `${(cut.match(/`/g) || []).length % 2 ? cut.slice(0, cut.lastIndexOf('`')).trimEnd() : cut}…`;
}

// Accepts "## [1.2.3] - 2026-01-01", "## 1.2.3 (2026-01-01)", "## v1.2.3 - 2026-01-01"
// and undated "## [1.2.3]" headings.
export function parseChangelog(markdown) {
  const releases = [];
  let current = null;
  for (const line of String(markdown || '').split('\n')) {
    const heading = /^##\s+\[?v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\]?(?:\s*[-–(]\s*(\d{4}-\d{2}-\d{2})\)?)?\s*$/.exec(line);
    if (heading) {
      current = { version: heading[1], date: heading[2] || '', lines: [] };
      releases.push(current);
      continue;
    }
    if (/^## /.test(line)) {
      current = null;
      continue;
    }
    if (current) current.lines.push(line);
  }
  return releases.map(({ version, date, lines }) => {
    const body = lines.join('\n').trim();
    const points = [];
    for (const line of lines) {
      if (/^[-*] /.test(line)) points.push(line.slice(2).trim());
      else if (/^\s{2,}\S/.test(line) && points.length) points[points.length - 1] += ` ${line.trim()}`;
    }
    return { version, date, digest: crypto.createHash('sha256').update(body).digest('hex').slice(0, 16), points: points.map(headline) };
  });
}

export function deriveRelease(root) {
  const source = detectVersionSource(root);
  const changelog = parseChangelog(readText(root, 'CHANGELOG.md'));
  const tags = (git(root, ['tag', '--list', 'v[0-9]*', '--sort=-v:refname']) || '').split('\n').filter((line) => SEMVER.test(line));
  const name = source?.name || path.basename(path.resolve(root));
  if (!source) {
    return { mode: 'unversioned', name, version: '', revision: null, date: '', changelogDigest: '', releaseCount: 0, firstReleaseDate: '', recent: [], versionSource: '' };
  }
  const current = changelog.find((entry) => entry.version === source.version) || null;
  const tagDate = (tag) => git(root, ['log', '-1', '--format=%cs', tag]) || '';
  // Tag-only history must read the same before and after the release tag is
  // created: versions up to the current one (the current one included even
  // when untagged), without per-tag dates except the stable oldest tag.
  const compare = (a, b) => a.split(/[.+-]/).slice(0, 3).map(Number).reduce((acc, value, index) => acc || value - b.split(/[.+-]/).slice(0, 3).map(Number)[index], 0);
  const tagVersions = tags.map((tag) => tag.replace(/^v/, '')).filter((version) => compare(version, source.version) <= 0);
  if (!tagVersions.includes(source.version)) tagVersions.unshift(source.version);
  const oldestTag = tags.at(-1);
  const history = changelog.length
    ? changelog
    : tagVersions.map((version) => ({ version, date: '', points: [] }));
  if (!changelog.length && history.length && oldestTag && compare(oldestTag.replace(/^v/, ''), source.version) < 0) {
    history.at(-1).date = tagDate(oldestTag);
  }
  return {
    mode: 'versioned',
    name,
    version: source.version,
    revision: source.revision,
    date: current?.date || '',
    changelogDigest: current?.digest || '',
    releaseCount: history.length,
    firstReleaseDate: history.at(-1)?.date || '',
    recent: history.slice(0, 6).map(({ version, date, points }) => ({ version, date, points })),
    versionSource: source.source,
  };
}

const LANGUAGES = Object.freeze({
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript', '.ts': 'TypeScript', '.tsx': 'TypeScript',
  '.py': 'Python', '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.kt': 'Kotlin', '.swift': 'Swift', '.rb': 'Ruby', '.php': 'PHP',
  '.c': 'C', '.h': 'C', '.cc': 'C++', '.cpp': 'C++', '.hpp': 'C++', '.cs': 'C#', '.dart': 'Dart', '.vue': 'Vue', '.svelte': 'Svelte',
  '.sh': 'Shell', '.sql': 'SQL', '.lua': 'Lua', '.gd': 'GDScript', '.scala': 'Scala', '.ex': 'Elixir', '.exs': 'Elixir',
});
const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$|_test\.go$|-selftest\.mjs$|(^|\/)selftest\.mjs$/;
const SKIP = /(^|\/)(node_modules|dist|build|vendor|\.venv|venv|target|\.git|releases|\.next|coverage)\//;

// Non-ignored files that exist on disk (tracked or not yet committed), so the
// counts are identical before and after the commit that carries the page, and
// ignored build output or private local files never shape it. Falls back to a
// bounded walk outside Git.
export function deriveInventory(root) {
  let files = (git(root, ['ls-files', '--cached', '--others', '--exclude-standard']) || '').split('\n')
    .filter((file) => file && fs.existsSync(path.join(root, file)));
  files = [...new Set(files)];
  if (!files.length) {
    const walk = (dir, rel) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || files.length > 50000) continue;
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path.join(dir, entry.name), relPath);
        else if (entry.isFile()) files.push(relPath);
      }
    };
    walk(root, '');
  }
  files = files.filter((file) => !SKIP.test(`${file}`));
  const languages = new Map();
  let sourceFiles = 0;
  let testFiles = 0;
  for (const file of files) {
    const language = LANGUAGES[path.extname(file).toLowerCase()];
    if (language) {
      sourceFiles += 1;
      languages.set(language, (languages.get(language) || 0) + 1);
    }
    if (TEST_FILE.test(file)) testFiles += 1;
  }
  return {
    sourceFiles,
    testFiles,
    languages: [...languages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })),
  };
}
