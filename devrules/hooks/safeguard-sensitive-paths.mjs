// The single owner of secret-bearing path names. Every Safeguard adapter
// (kernel, Claude Code, Cursor, safe I/O, action envelope) imports this module;
// a private copy drifts and silently reopens a read path.

// Committed placeholders for local secret files.
const SAFE_EXAMPLE = /(?:^|\/)(?:\.env|\.dev\.vars|[^/]+\.env)\.(?:example|sample|template|defaults?)$/i;

// Language identifiers that look like `<name>.env` but are not files, including
// a JavaScript spread of them (`...env`, `...process.env`) and bare `..env`.
const ENV_IDENTIFIER = /^(?:\.{2,}env|(?:\.{3})?(?:process|import\.meta|deno|bun|os|this|self|globalthis|window|ctx|context|c)\.env)$/i;

// Source identifiers are not credential stores. A sensitive ancestor still
// wins (for example, secrets/secrets.ts or .aws/secrets.py).
const SOURCE_IDENTIFIER = /^(?:secrets?|credentials?)\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift|rb|php|cs)$/i;

const SENSITIVE_NAME = new RegExp(`^(?:${[
  String.raw`\.env(?:\.[^/]+)?`,
  String.raw`\.envrc`,
  String.raw`[^/]+\.env`,
  String.raw`\.dev\.vars(?:\.[^/]+)?`,
  String.raw`\.npmrc`,
  String.raw`\.netrc`,
  String.raw`\.pypirc`,
  String.raw`\.git-credentials`,
  String.raw`auth\.json`,
  String.raw`credentials?(?:\.[^/]+)?`,
  String.raw`credential-inventory(?:\.[^/]+)?`,
  String.raw`application_default_credentials\.json`,
  String.raw`kubeconfig(?:\.[^/]+)?`,
  String.raw`secrets?(?:\.[^/]+)?`,
  String.raw`id_(?:rsa|dsa|ecdsa|ed25519)`,
  String.raw`[^/]*(?:private|signing)[-_.]?(?:key|credential)[^/]*`,
  String.raw`[^/]*\.(?:p8|p12|pfx|pem|key|jks|keystore|keychain(?:-db)?)`,
].join('|')})$`, 'i');

// Tool configuration files that store login tokens under an ordinary name.
const SENSITIVE_SUFFIX = new RegExp(`(?:^|/)(?:${[
  String.raw`\.config/gh/hosts\.ya?ml`,
  String.raw`\.docker/config\.json`,
  String.raw`\.kube/config`,
  String.raw`\.claude/settings\.local\.json`,
].join('|')})$`, 'i');

// Everything below these directories is credential material.
const SENSITIVE_DIRECTORY = /(?:^|\/)(?:\.ssh|\.aws|\.gnupg|keyfiles)(?:\/|$)/i;

export function portableSensitivePath(value) {
  return String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
}

// A glob is sensitive when one of its plausible expansions is.
function globExpansions(pattern) {
  const brace = /\{([^{}]*)\}/.exec(pattern);
  if (brace) {
    return brace[1].split(',').flatMap((choice) => globExpansions(
      pattern.slice(0, brace.index) + choice + pattern.slice(brace.index + brace[0].length),
    ));
  }
  const base = pattern.replace(/\*\*\/?/g, '').replace(/\?/g, 'x')
    .replace(/\[([^\]]*)\]/g, (_, set) => set.replace(/^[!^]/, '')[0] || 'x');
  return ['', 'x', 'local'].map((fill) => base.replace(/\*/g, fill));
}

export function isSensitivePath(value) {
  const raw = portableSensitivePath(value);
  if (/[*?[{]/.test(raw)) return globExpansions(raw).some(literalSensitivePath);
  return literalSensitivePath(raw);
}

function literalSensitivePath(value) {
  const text = portableSensitivePath(value);
  if (!text || SAFE_EXAMPLE.test(text)) return false;
  if (SENSITIVE_SUFFIX.test(text)) return true;
  // SSH public keys are public material; do not exempt arbitrary .pub files
  // elsewhere inside a credential directory or a nested private directory.
  const publicSuffix = /(?:^|\/)\.ssh\/id_(?:rsa|dsa|ecdsa|ed25519)\.pub$/i;
  const withoutPublicFile = text.replace(publicSuffix, '');
  if (SENSITIVE_DIRECTORY.test(withoutPublicFile)) return true;
  // A directory named like a secret (`secrets/app.txt`) is covered too.
  const segments = withoutPublicFile.split('/');
  return segments.some((segment, index) => (
    segment && !ENV_IDENTIFIER.test(segment)
      && !(index === segments.length - 1 && SOURCE_IDENTIFIER.test(segment))
      && SENSITIVE_NAME.test(segment)
  ));
}

// Paths mentioned inside free text (a glob, a command, a search scope).
export function mentionsSensitivePath(text) {
  return String(text || '')
    .split(/[\s'"`=:,;|&<>()[\]{}]+/)
    .some((piece) => piece && isSensitivePath(piece.replace(/^\.\//, '')));
}
