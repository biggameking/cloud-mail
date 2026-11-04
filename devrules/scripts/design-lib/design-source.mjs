import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { loadDtcgFile } from './dtcg.mjs';
import { extractFrontMatter, parseYamlSubset, resolveRefs } from './frontmatter.mjs';

export function loadDesignSource(designPath) {
  const text = fs.readFileSync(designPath, 'utf8');
  const fm = extractFrontMatter(text);
  if (!fm.hasFrontMatter) throw new Error('DESIGN.md 缺少 YAML front matter');
  const parsed = parseYamlSubset(fm.yaml, fm.yamlStartLine);
  const metadata = parsed.data;
  const designHash = sha256(text);
  const sources = [{ path: designPath, hash: designHash }];

  if (!metadata.tokenSource) {
    const resolution = resolveRefs(metadata);
    return {
      mode: 'v1',
      text,
      body: fm.body,
      bodyStartLine: fm.yamlStartLine + fm.yaml.split('\n').length + 1,
      metadata,
      raw: metadata,
      resolved: resolution.resolved,
      broken: resolution.broken,
      warnings: parsed.warnings,
      designHash,
      tokenPath: null,
      tokenHash: null,
      dtcg: null,
      resolvedDtcg: null,
      sources,
    };
  }

  const tokenPath = resolveTokenSource(designPath, metadata.tokenSource);
  if (!fs.existsSync(tokenPath)) throw new Error(`tokenSource not found: ${metadata.tokenSource}`);
  const tokenText = fs.readFileSync(tokenPath, 'utf8');
  const tokenHash = sha256(tokenText);
  const loaded = loadDtcgFile(tokenPath);
  const raw = { ...metadata, ...loaded.raw };
  const resolved = { ...metadata, ...loaded.resolved };
  sources.push({ path: tokenPath, hash: tokenHash });

  return {
    mode: 'v2',
    text,
    body: fm.body,
    bodyStartLine: fm.yamlStartLine + fm.yaml.split('\n').length + 1,
    metadata,
    raw,
    resolved,
    broken: [],
    warnings: [...parsed.warnings, ...loaded.warnings.map((message) => ({ line: null, message }))],
    designHash,
    tokenPath,
    tokenHash,
    dtcg: loaded.document,
    resolvedDtcg: loaded.resolvedDocument,
    sources,
  };
}

export function sourceDigest(source) {
  return sha256(source.sources.map(({ path: sourcePath, hash }) => `${path.basename(sourcePath)}:${hash}`).join('\n'));
}

function resolveTokenSource(designPath, tokenSource) {
  if (typeof tokenSource !== 'string' || !tokenSource.trim()) throw new Error('tokenSource must be a non-empty relative path');
  if (path.isAbsolute(tokenSource)) throw new Error('tokenSource must be relative to DESIGN.md');
  const root = path.dirname(designPath);
  const resolved = path.resolve(root, tokenSource);
  const relative = path.relative(root, resolved);
  if (relative === '..' || relative.startsWith(`..${path.sep}`)) throw new Error('tokenSource must stay inside the DESIGN.md directory');
  return resolved;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}
