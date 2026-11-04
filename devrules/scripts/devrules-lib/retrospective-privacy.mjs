import crypto from 'node:crypto';
import path from 'node:path';

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function stableRef(kind, value, length = 16) {
  return `${kind}-${sha256(value).slice(0, length)}`;
}

function replacePattern(state, pattern, replacement) {
  state.text = state.text.replace(pattern, (...args) => {
    state.redactionCount += 1;
    if (typeof replacement === 'function') return replacement(...args);
    return String(replacement).replace(/\$(\d+)/g, (_, index) => (
      args[Number(index)] === undefined ? '' : String(args[Number(index)])
    ));
  });
}

export function redactRetrospectiveText(input, options = {}) {
  const state = {
    text: String(input ?? '').replaceAll('\0', ''),
    redactionCount: 0,
    truncated: false,
  };
  const homeDir = String(options.homeDir || '');
  const maxChars = Math.max(80, Number(options.maxChars || 600));

  replacePattern(
    state,
    /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)-----[\s\S]*?-----END [A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)-----/gi,
    '<REDACTED:PEM>',
  );
  replacePattern(
    state,
    /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|CERTIFICATE)-----[\s\S]*$/gi,
    '<REDACTED:PEM>',
  );
  replacePattern(
    state,
    /\b(?:sk-[A-Za-z0-9_-]{16,}|github_pat_[A-Za-z0-9_]{16,}|gh[oprsu]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g,
    '<REDACTED:TOKEN>',
  );
  replacePattern(
    state,
    /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
    '$1 <REDACTED:AUTH>',
  );
  replacePattern(
    state,
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|cookie|authorization)\s*["']?\s*[:=]\s*["']?)[^\s"',;}{]{6,}/gi,
    '$1<REDACTED:SECRET>',
  );
  replacePattern(
    state,
    /([?&](?:token|key|secret|signature|sig|password|auth)=)[^&#\s]+/gi,
    '$1<REDACTED>',
  );
  replacePattern(
    state,
    // Markdown and nested JSON may retain one or more backslashes before @.
    // Consume the full address without unescaping the surrounding transcript.
    /\b[A-Z0-9._%+-]+\\*@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    '<REDACTED:EMAIL>',
  );
  if (homeDir) {
    replacePattern(
      state,
      new RegExp(homeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
      '<HOME>',
    );
  }
  replacePattern(
    state,
    /\b[A-Za-z]:\\Users\\[^\\\s]+/gi,
    '<HOME>',
  );
  replacePattern(
    state,
    /(^|[\s("'`=:\[（【「『《〈“‘]|(?<!<HOME)>)(\/(?:Users|Volumes|private|var|tmp|opt|Applications|Library|System|home|mnt|srv|etc)(?:\/[^\s"'`<>{}\]),;）】」』》〉”’，。；！？]+)+)/g,
    '$1<ABSOLUTE_PATH>',
  );
  replacePattern(
    state,
    /\b[A-Za-z]:\\(?:Users|ProgramData|Windows|Temp|Projects|workspace)(?:\\[^\s"'<>|,;]+)+/gi,
    '<ABSOLUTE_PATH>',
  );

  // Recovery views need the same full-text redaction without losing line layout.
  // Existing summary callers retain the original whitespace-folding default.
  state.text = options.preserveWhitespace === true
    ? state.text.trim()
    : state.text.replace(/\s+/g, ' ').trim();
  if (state.text.length > maxChars) {
    state.text = `${state.text.slice(0, maxChars - 1).trimEnd()}…`;
    state.truncated = true;
  }
  return state;
}

export function privateProjectIdentity(rawPath, options = {}) {
  const value = String(rawPath || '').trim();
  if (!value) return { projectRef: 'project-unknown', projectLabel: 'unknown' };
  const normalized = value.replaceAll('\\', '/').replace(/\/+$/, '');
  const label = path.posix.basename(normalized)
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .slice(0, 80) || 'unknown';
  return {
    projectRef: stableRef('project', normalized),
    projectLabel: options.includeLabel === false ? stableRef('project', normalized, 8) : label,
  };
}

export function assertNoKnownSecrets(value) {
  const text = String(value || '');
  const issues = [];
  const checks = [
    ['private-key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i],
    ['openai-token', /\bsk-[A-Za-z0-9_-]{16,}\b/],
    ['github-token', /\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b/],
    ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/],
    ['authorization-value', /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i],
    ['absolute-posix-path', /(^|[\s("'`=:\[（【「『《〈“‘]|(?<!<HOME)>)(\/(?:Users|Volumes|private|var|tmp|opt|Applications|Library|System|home|mnt|srv|etc)\/)/m],
    ['absolute-windows-path', /\b[A-Za-z]:\\(?:Users|ProgramData|Windows|Temp|Projects|workspace)\\/i],
  ];
  for (const [id, pattern] of checks) {
    if (pattern.test(text)) issues.push(id);
  }
  return issues;
}
