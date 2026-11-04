import crypto from 'node:crypto';

import {
  SAFEGUARD_DECISIONS,
  SAFEGUARD_EVENTS,
  SAFEGUARD_POLICY,
  SAFEGUARD_RISK_LEVELS,
  SAFEGUARD_STAGES,
  safeguardPolicySummary,
} from './safeguard-policy.mjs';
import { isSensitivePath, mentionsSensitivePath } from './safeguard-sensitive-paths.mjs';
import { executedCommandText, parseShellCommand } from './safeguard-shell-segments.mjs';
import { JAVASCRIPT_INTERPRETERS, javascriptMentionsSensitivePath } from './safeguard-javascript-literals.mjs';
import { PYTHON_INTERPRETERS, pythonFileEditMentionsSensitivePath } from './safeguard-python-file-edit.mjs';

const RISK_RANK = new Map(SAFEGUARD_RISK_LEVELS.map((value, index) => [value, index]));
const DECISION_RANK = new Map(SAFEGUARD_DECISIONS.map((value, index) => [value, index]));
const MAX_INSPECTED_OUTPUT_CHARS = 1_000_000;
const QUARANTINED_OUTPUT = '[devrules safeguard: output quarantined before Agent-visible use]';
const SANITIZED_VALUE = '[devrules safeguard: sensitive value removed]';

const SECRET_READER = /\b(?:cat|bat|head|tail|less|more|sed|awk|grep|rg|ag|ack|strings|xxd|hexdump|od|base64|openssl|source)\b/i;
const DOT_SOURCE = /(?:^|[;&|]\s*)\s*\.\s+[^;&|]+/;
const PRINTENV = /(?:^|[;&|]\s*)\s*printenv(?:\s|$)/i;
const BARE_ENV = /(?:^|[;&|]\s*)\s*env(?:\s+-[^\s;&|]+)*\s*(?:$|[;&|])/i;
const BARE_SET = /(?:^|[;&|]\s*)\s*set\s*(?:$|[;&|])/i;
// UPPERCASE shell variables and credential-like names in any case are blocked.
// Neutral lowercase loop or local variables do not trip the secret-output gate.
// PowerShell $env:VAR and cmd.exe %VAR% are environment references by syntax and
// stay case-insensitive. No /i flag on this regex: letter case is the signal.
const OUTPUTS_ENV_REFERENCE = /\b(?:[eE][cC][hH][oO]|[pP][rR][iI][nN][tT][fF]|[wW][rR][iI][tT][eE]-[oO][uU][tT][pP][uU][tT]|[wW][rR][iI][tT][eE]-[hH][oO][sS][tT]|[gG][eE][tT]-[iI][tT][eE][mM]|[gG][eE][tT]-[cC][hH][iI][lL][dD][iI][tT][eE][mM])\b[^;&|\n]*(?:\$(?:\{)?[A-Z_][A-Z0-9_]*\}?|\$[eE][nN][vV]:[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_][A-Za-z0-9_]*%)/;
const OUTPUT_COMMAND = /\b(?:echo|printf|write-output|write-host|get-item|get-childitem)\b/i;
const SENSITIVE_SHELL_VARIABLE = /\$(?:\{)?(?:[A-Za-z_][A-Za-z0-9_]*)?(?:token|secret|password|passwd|api_?key|private_?key|cookie|auth|credential|database_?url)[A-Za-z0-9_]*\}?/i;
// A whole-environment dump, or a read of a variable whose name marks a secret.
// Ordinary references such as process.env.HOME or a child-process env spread
// are not output of a secret value.
const LANGUAGE_ENV_DUMP = /(?:\b(?:JSON\.stringify|console\.(?:log|dir|info|error|warn|table)|util\.inspect|print|pprint|Object\.(?:entries|values))\s*\(\s*(?:process\.env|os\.environ)\s*[,)]|\bos\.environ\s*\.\s*(?:items|values|copy)\s*\(|\bdict\s*\(\s*os\.environ\s*\)|System\.getenv\s*\(\s*\)|Environment\.GetEnvironmentVariables\s*\()/i;
const SENSITIVE_ENV_ACCESS = /(?:(?:process\.env|os\.environ|\bENV)\s*(?:\.\s*|\[\s*['"]|\.get\s*\(\s*['"])|\bgetenv\s*\(\s*['"])[A-Za-z0-9_]*(?:token|secret|password|passwd|api_?key|private_?key|cookie|auth|credential|database_?url)/i;
const BENIGN_ENV_NAMES = new Set(['HOME', 'PWD', 'OLDPWD', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TEMP', 'TMP',
  'LANG', 'LC_ALL', 'TERM', 'HOSTNAME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMFILES', 'SYSTEMROOT']);
// BSD `ps e`/`ps auxe` prints environment; POSIX `ps -e` selects all processes.
const PROCESS_ENVIRONMENT = /(?:\/proc\/\d+\/environ|\bps\s+[A-Za-z]*e[A-Za-z]*(?=\s|$)|\bprocenv\b)/i;
const CREDENTIAL_PRINTER = /\b(?:gh\s+auth\s+token|gcloud\s+auth\s+print-(?:access|identity)-token|az\s+account\s+get-access-token|aws\s+configure\s+get|security\s+find-(?:generic|internet)-password\b[^;&|\n]*\s-w\b|vault\s+(?:read|get)\b[^;&|\n]*(?:-field|--field)|op\s+(?:read|get)\b|pass\s+show\b)\b/i;
const SECRET_CONTROL_PLANE_READ = /\b(?:kubectl\s+(?:get|describe)\s+secrets?\b|docker\s+inspect\b|podman\s+inspect\b|terraform\s+(?:output|show|state\s+show|console)\b|helm\s+get\s+(?:values|manifest|all)\b)/i;
// Options are checked only inside the HTTP client's own command segment, so a
// later `grep -i` or an `http://` URL does not look like a header dump.
const HTTP_SEGMENT_PROGRAM = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:sudo\s+)?(?:curl|wget|http|httpie)(?:\s|$)/i;
const HTTP_SENSITIVE_OPTION = /(?:^|\s)(?:-[A-Za-z]*[viI][A-Za-z]*|--verbose|--trace(?:-ascii)?|--dump-header|-D\s*-|--include|--head|--server-response|--save-headers|--cookie|--cookie-jar|--netrc|--oauth2-bearer)(?:\s|=|$)/;
const HTTP_SENSITIVE_HEADER = /(?:^|\s)(?:-H|--header)\s*(?:['"])?(?:authorization|cookie)\s*:/i;
const CLIPBOARD_READ = /\b(?:pbpaste|wl-paste|xclip\b[^;&|\n]*\s-o\b|powershell\b[^;&|\n]*get-clipboard)\b/i;
const DYNAMIC_SECRET_READ = /\b(?:python(?:3)?|node|ruby|perl|php)\b[^;&|\n]*(?:-c|-e|--eval)\b[^;&|\n]*(?:process\.env|os\.environ|getenv|readFile|read_text|open\s*\()/i;
const SAFE_CREDENTIAL_INTERFACE = /\bdevrules\s+(?:safeguard\s+(?:status|env-present)|services\s+credential\s+(?:status|clear-env))\b/i;

const DESTRUCTIVE_COMMAND = /\b(?:rm\s+(?:--recursive\b|-[A-Za-z]*r[A-Za-z]*)|DROP\s+(?:DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE|mkfs(?:\.[a-z0-9]+)?|diskutil\s+erase(?:Disk|Volume|optical)|dd\s+[^;&|]*\bof=\/dev\/|git\s+push[^\n]*(?:--force(?!-with-lease)|\s-f\b))\b/i;
const HOST_SECURITY_DISABLE = /\b(?:csrutil\s+disable|fdesetup\s+disable|spctl\s+--master-disable|ufw\s+disable|systemctl\s+(?:stop|disable)\s+(?:firewalld|apparmor)|setenforce\s+0)\b/i;
const PRIVILEGE_CHANGE = /\b(?:sudo\b|chmod\s+(?:-R\s+)?777\b|chown\s+-R\b|iam\b[^;&|]*(?:attach|bind|grant|policy|role)|kubectl\s+(?:create|apply|patch)\s+(?:clusterrolebinding|rolebinding))\b/i;
const UNTRUSTED_EXECUTION = /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|fish|powershell|pwsh)\b/i;
// A plain word boundary also splits hyphenated option names, misclassifying
// metadata such as --production-key-id and --require-production-ready. Treat
// hyphens as part of generic tokens and recognize exact production flags.
const PRODUCTION_TARGET = /(?:(?<![\w-])production(?![\w-])|(?<![\w-])prod(?![\w-])|--(?:prod|production)(?=\s|=|$)|--environment(?:=|\s+)prod\b|--context(?:=|\s+)[^\s]*(?:prod|production)|\bterraform\s+apply\b|\bvercel\s+--prod\b|\bfly\s+deploy\b)/i;
function hasProductionTarget(command) {
  // A key ID is descriptive metadata. Ignore only its value; independent
  // production targets elsewhere in the same command remain visible.
  const actionText = command.replace(/--production-key-id(?:=|\s+)(?:"[^"]*"|'[^']*'|(?!-)[^\s;&|]+)/gi, ' ');
  return PRODUCTION_TARGET.test(actionText);
}
const EXTERNAL_PROGRAM = /(?:^|[;&|]\s*)\s*(?:curl|wget|http|httpie|gh|gcloud|aws|az|kubectl|helm|terraform|tofu|ssh|scp|sftp|rsync|nc|netcat)\b/i;

const PRIVATE_KEY_OUTPUT = /(?:-----BEGIN\s+(?:(?:RSA|EC|DSA|OPENSSH|ENCRYPTED)\s+)?PRIVATE\s+KEY-----|-----BEGIN\s+PGP\s+PRIVATE\s+KEY\s+BLOCK-----|PuTTY-User-Key-File-\d+:|AGE-SECRET-KEY-1[A-Z0-9]+)/i;
const AUTHORIZATION_OUTPUT = /(?:^|\n)\s*(?:authorization|proxy-authorization)\s*:\s*\S+/i;
const COOKIE_OUTPUT = /(?:^|\n)\s*(?:cookie|set-cookie)\s*:\s*\S+/i;
const DATABASE_URI_OUTPUT = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|mssql|amqp|amqps):\/\/[^\s/:@]+:[^\s@/]+@/i;
const SENSITIVE_ASSIGNMENT_OUTPUT = /(?:^|\n)\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|COOKIE|AUTH|CREDENTIAL|DATABASE_URL)[A-Za-z0-9_]*\s*=\s*\S+/i;
// A quoted key whose name (or a _/-/. delimited part of it, or a camelCase
// suffix) marks a secret, holding a credential-shaped value. Short or
// exact placeholder values such as 'none' or '<token>' are not credentials.
const SENSITIVE_JSON_OUTPUT = /["'](?:[A-Za-z0-9]+[_.-])*(?:auth[_-]?)?(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|authorization|cookie|database[_-]?url|access[_-]?key)(?:[_.-][A-Za-z0-9]+)*["']\s*:\s*["'](?![$<{*]|(?:none|null|example|changeme|placeholder|redacted|x{4,})["']|your[_-])[^"'\s]{4,}["']/i;
const SENSITIVE_CAMEL_JSON_OUTPUT = /["'][a-z][A-Za-z0-9]*(?:Token|Secret|Password|ApiKey|PrivateKey|AccessKey)["']\s*:\s*["'](?![$<{*]|(?:none|null|example|changeme|placeholder|redacted|x{4,})["'])[^"'\s]{4,}["']/;
const JWT_OUTPUT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/;
const CLOUD_TOKEN_OUTPUT = /\b(?:AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,}|glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}|AIza[0-9A-Za-z_-]{35}|(?:sk|rk)_live_[0-9A-Za-z]{20,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{36})\b/;
const PRIVATE_FIELD_NAME = /(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|authorization|cookie|credential|database[_-]?url)/i;

const REASON_POLICY = Object.freeze({
  'secret-bearing-file-read': 'secret-output.source-to-visible-sink',
  'environment-value-output': 'secret-output.source-to-visible-sink',
  'credential-printer': 'secret-output.source-to-visible-sink',
  'sensitive-http-debug': 'secret-output.source-to-visible-sink',
  'credential-store-value-read': 'secret-output.source-to-visible-sink',
  'secret-tainted-output': 'secret-output.source-to-visible-sink',
  'secret-pattern-in-output': 'secret-output.source-to-visible-sink',
  'output-inspection-limit-exceeded': 'secret-output.source-to-visible-sink',
  'clipboard-content-read': 'privacy.data-minimization',
  'credential-bearing-egress': 'egress.private-or-credential-data',
  'destructive-command': 'destructive.authoritative-target',
  'host-security-disable': 'device.host-security-boundary',
  'privilege-escalation': 'identity.privilege-and-account',
  'untrusted-install-script': 'supply-chain.untrusted-execution',
  'production-target': 'production.change-control',
  'unsafe-receipt-field': 'persistence.content-free-evidence',
  'unsafe-memory-content': 'persistence.content-free-evidence',
  'unsafe-handoff-content': 'persistence.content-free-evidence',
});

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (
    value[key] === undefined ? [] : [[key, canonical(value[key])]]
  )));
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function normalizedStage(value) {
  return SAFEGUARD_STAGES.includes(value) ? value : SAFEGUARD_POLICY.defaultStage;
}

function normalizedEvent(value) {
  return SAFEGUARD_EVENTS.includes(value) ? value : 'before-tool';
}

function normalizedHost(value) {
  const host = String(value || 'generic').trim().toLowerCase();
  return SAFEGUARD_POLICY.hostProfiles[host] ? host : 'generic';
}

function policyById(id) {
  return SAFEGUARD_POLICY.policies.find((policy) => policy.id === id) || null;
}

function policiesForReasons(reasons) {
  return unique(reasons.map((reason) => REASON_POLICY[reason]))
    .map(policyById)
    .filter(Boolean);
}

function highest(values, ranks, fallback) {
  return values.reduce((selected, value) => (
    (ranks.get(value) ?? -1) > (ranks.get(selected) ?? -1) ? value : selected
  ), fallback);
}

function safeActionSummary(action) {
  return Object.freeze({
    schemaVersion: 1,
    kind: String(action?.kind || 'unknown'),
    effectClass: String(action?.effectClass || 'unknown'),
    authorityBoundary: String(action?.authorityBoundary || 'routine'),
    credentialUse: action?.credentialUse === true,
    recoverability: String(action?.recoverability || 'unknown'),
    pathScope: String(action?.pathScope || 'none'),
    outsideRepo: action?.outsideRepo === true,
  });
}

function commandSegments(command) {
  return command.split(/\|\||&&|[|;\n]/);
}

// Printing an inherited environment variable exposes a value the Agent never
// saw; printing a variable the same command assigned (or a well-known
// non-secret one such as HOME or PATH) does not.
function outputsEnvironmentValue(command) {
  if (!OUTPUTS_ENV_REFERENCE.test(command)) return false;
  const assigned = new Set([...command.matchAll(/(?:^|[\s;&|(])(?:export\s+|local\s+|for\s+)?([A-Za-z_][A-Za-z0-9_]*)(?:=|\s+in\b)/g)].map((match) => match[1]));
  for (const segment of commandSegments(command)) {
    if (!OUTPUT_COMMAND.test(segment)) continue;
    for (const match of segment.matchAll(/\$\{?([A-Z_][A-Z0-9_]*)\}?|\$[eE][nN][vV]:([A-Za-z_][A-Za-z0-9_]*)|%([A-Za-z_][A-Za-z0-9_]*)%/g)) {
      const name = match[1] || match[2] || match[3];
      if (!BENIGN_ENV_NAMES.has(name.toUpperCase()) && !assigned.has(name)) return true;
    }
  }
  return false;
}

// Used only when the command cannot be segmented (unterminated quote or
// heredoc): whole-text patterns keep the boundary conservative.
function rawCommandReasons(command, action) {
  const reasons = [];
  const sensitivePathInCommand = mentionsSensitivePath(command)
    || (action?.paths || []).some(isSensitivePath);
  if (PRINTENV.test(command) || BARE_ENV.test(command) || BARE_SET.test(command)
    || outputsEnvironmentValue(command)
    || (OUTPUT_COMMAND.test(command) && SENSITIVE_SHELL_VARIABLE.test(command))
    || LANGUAGE_ENV_DUMP.test(command) || SENSITIVE_ENV_ACCESS.test(command)
    || PROCESS_ENVIRONMENT.test(command)) {
    reasons.push('environment-value-output');
  }
  if (sensitivePathInCommand && (SECRET_READER.test(command) || DOT_SOURCE.test(command))) {
    reasons.push('secret-bearing-file-read');
  }
  if (commandSegments(command).some((segment) => HTTP_SEGMENT_PROGRAM.test(segment)
    && (HTTP_SENSITIVE_OPTION.test(segment) || HTTP_SENSITIVE_HEADER.test(segment)))) {
    reasons.push('sensitive-http-debug');
  }
  if (DYNAMIC_SECRET_READ.test(command) && (sensitivePathInCommand || action?.credentialUse === true)) {
    reasons.push('secret-bearing-file-read');
  }
  return reasons;
}

// Variable names are split into words (`GITHUB_TOKEN`, `apiKey`); a name is
// secret when a word marks a credential, unless its last word says it only
// describes one (`TOKEN_FILE`, `SESSION_ID`, `TOKEN_COUNT`).
const SECRET_NAME_WORDS = new Set(['token', 'tokens', 'secret', 'secrets', 'password', 'passwd', 'passphrase', 'pass',
  'pwd', 'apikey', 'key', 'keys', 'auth', 'authorization', 'cookie', 'cookies', 'credential', 'credentials', 'cred',
  'creds', 'session', 'jwt', 'bearer', 'dsn', 'webhook', 'hook', 'otp', 'pat', 'sk']);
const CONNECTION_NAME_WORDS = new Set(['database', 'db', 'redis', 'mongo', 'mongodb', 'postgres', 'postgresql', 'pg',
  'mysql', 'amqp', 'rabbitmq', 'broker', 'connection', 'conn']);
const DESCRIPTIVE_NAME_WORDS = new Set(['count', 'file', 'files', 'path', 'paths', 'dir', 'directory', 'name', 'names',
  'id', 'ids', 'type', 'kind', 'length', 'len', 'size', 'ttl', 'expiry', 'expires', 'header', 'prefix', 'enabled',
  'required', 'present', 'mode', 'scope', 'scopes']);

export function secretVariableName(name) {
  const words = String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/_+/).filter(Boolean);
  if (!words.length || (words.length > 1 && DESCRIPTIVE_NAME_WORDS.has(words.at(-1)))) return false;
  return words.some((word) => SECRET_NAME_WORDS.has(word))
    || (words.some((word) => ['url', 'uri', 'string'].includes(word)) && words.some((word) => CONNECTION_NAME_WORDS.has(word)));
}

const OUTPUT_PROGRAMS = new Set(['echo', 'printf', 'print', 'write-output', 'write-host', 'say']);
const ENV_DRIVE_READ = /\b(?:get-item|get-childitem|gci|gi|dir|ls)\s+env:/i;
const ASSIGNING_BUILTINS = new Set(['export', 'local', 'declare', 'typeset', 'readonly']);
// Programs that report only names, existence or permissions of a path.
const METADATA_PROGRAMS = new Set(['ls', 'stat', 'test', '[', '[[', 'echo', 'printf', 'chmod', 'chown', 'touch', 'mkdir',
  'realpath', 'basename', 'dirname', 'readlink', 'for', 'select', 'case', 'unset', 'true', ':', ...ASSIGNING_BUILTINS]);
const METADATA_GIT_OPERATIONS = new Set(['ls-files', 'check-ignore', 'status']);
const FIND_CONTENT_PREDICATE = /^-(?:exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/;
const SEARCH_PROGRAMS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack']);
const SEARCH_VALUE_OPTIONS = new Set(['-A', '-B', '-C', '-m', '--max-count', '-t', '--type', '-T', '--type-not', '-d', '-D', '-j', '--threads']);
const SCRIPT_FIRST_PROGRAMS = new Set(['sed', 'awk', 'gawk', 'jq']);
const COPY_PROGRAMS = new Set(['cp', 'mv', 'install', 'ln', 'rsync', 'scp']);
// Interpreter code that reads files or the environment, or hands work to a shell.
const CODE_READS = /(?:process\.env|os\.environ|getenv|readFile|read_text|open\s*\(|subprocess|child_process|\bexec(?:Sync)?\s*\(|\bspawn|\bsystem\s*\(|popen|`)/;

function safeInterfaceSegment(segment) {
  return SAFE_CREDENTIAL_INTERFACE.test(segment.text)
    || /^devrules\s+safeguard\s+(?:path-status|safe-search)\b/i.test(segment.text);
}

function metadataOnly(segment) {
  if (METADATA_PROGRAMS.has(segment.program) || safeInterfaceSegment(segment)) return true;
  const values = segment.args.map((arg) => arg.value);
  if (segment.program === 'find') return !values.some((value) => FIND_CONTENT_PREDICATE.test(value));
  if (segment.program !== 'git') return false;
  const operation = values.find((value) => !value.startsWith('-')) || '';
  return METADATA_GIT_OPERATIONS.has(operation) || (operation === 'rm' && values.includes('--cached'));
}

// Arguments the program opens as files; search patterns, scripts, copy
// destinations and message text are not reads of a named path.
function readPathWords(segment) {
  const inputs = segment.redirects
    .filter((redirect) => /^\d*<$/.test(redirect.op))
    .map((redirect) => ({ word: redirect.target, glob: false }));
  if (!segment.program || metadataOnly(segment)) return inputs;
  const args = segment.args.filter((arg) => !segment.dataWords.has(arg));
  const words = [];
  if (SEARCH_PROGRAMS.has(segment.program) || SCRIPT_FIRST_PROGRAMS.has(segment.program)) {
    let scriptSeen = args.some((arg) => ['-e', '--regexp', '-f', '--file', '--expression'].includes(arg.value));
    for (let index = 0; index < args.length; index += 1) {
      const value = args[index].value;
      if (['-e', '--regexp', '--expression'].includes(value) || SEARCH_VALUE_OPTIONS.has(value)) {
        index += 1;
      } else if (['-f', '--file', '-g', '--glob', '--iglob', '--include', '--exclude'].includes(value)) {
        if (args[index + 1]) words.push({ word: args[index + 1], glob: true });
        index += 1;
      } else if (/^--(?:include|exclude|glob|iglob|file)=/.test(value)) {
        words.push({ word: { ...args[index], value: value.replace(/^[^=]*=/, '') }, glob: true });
      } else if (!value.startsWith('-') || value === '-') {
        if (!scriptSeen) scriptSeen = true;
        else words.push({ word: args[index], glob: false });
      }
    }
  } else {
    const operands = args.filter((arg) => !arg.value.startsWith('-'));
    const sources = COPY_PROGRAMS.has(segment.program) && operands.length > 1 ? operands.slice(0, -1) : operands;
    for (const arg of args) {
      const option = /^--?[A-Za-z][\w-]*=(.+)$/s.exec(arg.value);
      if (option) words.push({ word: { ...arg, value: option[1] }, glob: false });
      else if (sources.includes(arg)) words.push({ word: arg, glob: false });
    }
  }
  return [...inputs, ...words];
}

// `${NAME:-word}` and `${NAME:=word}` (with or without the colon) expand to
// `word` whenever NAME is unset, so the default is a path the command may read.
const PARAMETER_DEFAULT = /\$\{[A-Za-z_][A-Za-z0-9_]*:?[-=]([^}]*)\}/g;

function withParameterDefaults(value) {
  return String(value || '').replace(PARAMETER_DEFAULT, (_, word) => word.replace(/^(['"])(.*)\1$/, '$2'));
}

// Closed output selectors, not a command-wide exception. Nested commands and
// adjacent segments are still evaluated, including reads in substitutions.
function literalArguments(segment) {
  return segment.args.every((arg) => !arg.refs.length && !arg.substitutions.length);
}

function sensitiveHttpSegment(segment) {
  return HTTP_SENSITIVE_OPTION.test(segment.text) || segment.args.some((arg, index, args) => (
    (arg.value === '-H' || arg.value === '--header')
      && /^\s*(?:authorization|cookie)\s*:/i.test(args[index + 1]?.value || '')
  ) || /^--header=\s*(?:authorization|cookie)\s*:/i.test(arg.value)
    || (arg.value.startsWith('-H') && /^\s*(?:authorization|cookie)\s*:/i.test(arg.value.slice(2))));
}

function safeContainerStatusSegment(segment) {
  if (!['docker', 'podman'].includes(segment.program) || !literalArguments(segment)) return false;
  const args = segment.args.map(({ value }) => value);
  if (args.shift() !== 'inspect') return false;
  let format = '';
  let targets = 0;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--format' || arg === '-f' || arg.startsWith('--format=')) {
      if (format) return false;
      format = arg.startsWith('--format=') ? arg.slice(9) : args[++index];
      if (!format) return false;
    } else if (arg.startsWith('-') || !arg) return false;
    else targets += 1;
  }
  return targets > 0 && /^\{\{\s*\.(?:State\.(?:Status|Running|Paused|Restarting|Dead|ExitCode|Health\.Status)|RestartCount)\s*\}\}$/.test(format);
}

function safeHttpStatusSegment(segment) {
  if (segment.program !== 'curl' || !literalArguments(segment)) return false;
  const args = segment.args.map(({ value }) => value);
  let output = '';
  let writeOut = '';
  let urls = 0;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (['-o', '--output', '-w', '--write-out'].includes(arg)) {
      const value = args[++index];
      if (value === undefined) return false;
      if (arg === '-o' || arg === '--output') {
        if (output) return false;
        output = value;
      } else {
        if (writeOut) return false;
        writeOut = value;
      }
    } else if (['--connect-timeout', '--max-time'].includes(arg)) {
      if (!/^\d+(?:\.\d+)?$/.test(args[++index] || '')) return false;
    } else if (['--head', '--silent', '--show-error', '--fail', '--location'].includes(arg)
      || /^-[sSIfL]+$/.test(arg)) continue;
    else if (/^https?:\/\/[^\s]+$/.test(arg)) urls += 1;
    else return false;
  }
  return urls === 1 && output === '/dev/null' && /^%\{http_code\}(?:\\n)?$/.test(writeOut);
}

function commandReasons(action) {
  const command = String(action?.command || '');
  if (!command) return [];
  const parsed = parseShellCommand(command);
  const segments = parsed.segments.filter((segment) => !safeInterfaceSegment(segment));
  const executed = executedCommandText({ segments });
  const code = segments.flatMap((segment) => segment.codeStrings).join('\n');
  const reasons = parsed.complete ? [] : rawCommandReasons(command, action);

  // Names assigned by this command: a literal value is local, a value copied
  // from a secret variable is secret, and a value naming a secret file makes
  // the variable an alias of that file.
  const secretNames = new Set();
  const localNames = new Set();
  const secretPathNames = new Set();
  const refIsSecret = (ref) => {
    if (ref.startsWith('env:')) return !BENIGN_ENV_NAMES.has(ref.slice(4).toUpperCase());
    if (BENIGN_ENV_NAMES.has(ref) || localNames.has(ref)) return secretNames.has(ref);
    return secretNames.has(ref) || secretVariableName(ref);
  };
  const assign = (name, valueWords) => {
    const refs = valueWords.flatMap((entry) => entry.refs);
    const computed = valueWords.some((entry) => entry.substitutions.length);
    if (valueWords.some((entry) => isSensitivePath(entry.value) || isSensitivePath(withParameterDefaults(entry.value)) || entry.refs.some((ref) => secretPathNames.has(ref)))) {
      secretPathNames.add(name);
    }
    if (refs.some(refIsSecret)) {
      secretNames.add(name);
      localNames.delete(name);
    } else if (!computed) {
      localNames.add(name);
      secretNames.delete(name);
    }
  };
  for (const segment of segments) {
    const assignmentWords = [...segment.assignments,
      ...(ASSIGNING_BUILTINS.has(segment.program) ? segment.args.filter((arg) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(arg.raw)) : [])];
    for (const entry of assignmentWords) {
      const name = entry.raw.slice(0, entry.raw.indexOf('='));
      assign(name, [{ ...entry, value: entry.value.slice(entry.value.indexOf('=') + 1) }]);
    }
    if (['for', 'select'].includes(segment.program) && segment.args[0]) {
      const listStart = segment.args.findIndex((arg) => arg.value === 'in');
      assign(segment.args[0].value, listStart >= 0 ? segment.args.slice(listStart + 1) : []);
    }
  }

  const printsSecret = segments.some((segment) => {
    const heredocRefs = [];
    for (const heredoc of segment.heredocs) if (!heredoc.literal) variableRefsOf(heredoc.body, heredocRefs);
    const printed = OUTPUT_PROGRAMS.has(segment.program)
      ? [...segment.args.flatMap((arg) => arg.refs), ...heredocRefs]
      : heredocRefs;
    return printed.some(refIsSecret);
  });
  // The conservative interpreter-shell projection can split a Python set()
  // call at its opening parenthesis. It is not the shell's bare `set` dump.
  // Keep actual shell strings/heredocs/substitutions and bare set protected.
  const shellSetDump = segments.some((segment) => BARE_SET.test(executedCommandText({ segments: [segment] }))
    && !(segment.origin === 'interpreter-shell' && segment.program === 'set' && segment.separator === '('));
  if (printsSecret || ENV_DRIVE_READ.test(executed)
    || PRINTENV.test(executed) || BARE_ENV.test(executed) || shellSetDump
    || LANGUAGE_ENV_DUMP.test(code) || SENSITIVE_ENV_ACCESS.test(code)
    || PROCESS_ENVIRONMENT.test(executed)) {
    reasons.push('environment-value-output');
  }

  const namesSecretPath = ({ word, glob }) => [word.value, withParameterDefaults(word.value)].some((value) => (glob ? mentionsSensitivePath(value) : isSensitivePath(value)))
    || word.refs.some((ref) => secretPathNames.has(ref));
  if (segments.some((segment) => readPathWords(segment).some(namesSecretPath))) {
    reasons.push('secret-bearing-file-read');
  }
  if (segments.some((segment) => segment.codeStrings.some((source) => CODE_READS.test(source)
    && ((JAVASCRIPT_INTERPRETERS.has(segment.program)
      ? javascriptMentionsSensitivePath(source)
      : PYTHON_INTERPRETERS.has(segment.program)
        ? pythonFileEditMentionsSensitivePath(source) : mentionsSensitivePath(source)) || action?.credentialUse === true)))) {
    reasons.push('secret-bearing-file-read');
  }
  if (segments.some((segment) => ['curl', 'wget', 'http', 'httpie'].includes(segment.program)
    && sensitiveHttpSegment(segment) && !safeHttpStatusSegment(segment))) {
    reasons.push('sensitive-http-debug');
  }
  if (CREDENTIAL_PRINTER.test(executed)) reasons.push('credential-printer');
  if (segments.some((segment) => SECRET_CONTROL_PLANE_READ.test(segment.text)
    && !safeContainerStatusSegment(segment))) reasons.push('credential-store-value-read');
  if (CLIPBOARD_READ.test(executed)) reasons.push('clipboard-content-read');
  if (DESTRUCTIVE_COMMAND.test(executed)) reasons.push('destructive-command');
  if (HOST_SECURITY_DISABLE.test(executed)) reasons.push('host-security-disable');
  if (PRIVILEGE_CHANGE.test(executed)) reasons.push('privilege-escalation');
  if (UNTRUSTED_EXECUTION.test(executed)) reasons.push('untrusted-install-script');
  if (segments.some((segment) => !(SEARCH_PROGRAMS.has(segment.program) || METADATA_PROGRAMS.has(segment.program)
    || (segment.program === 'git' && /^(?:log|show|diff|status|grep|blame)\b/.test(segment.args.map(({ value }) => value).join(' '))))
    && hasProductionTarget(segment.text))) reasons.push('production-target');
  if (EXTERNAL_PROGRAM.test(executed)
    && (action?.credentialUse === true || reasons.some((reason) => reason.startsWith('secret-') || reason.includes('credential')))) {
    reasons.push('credential-bearing-egress');
  }
  return unique(reasons);
}

function variableRefsOf(text, into) {
  for (const match of String(text).matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) into.push(match[1]);
  return into;
}

function pathReasons(action) {
  if (action?.kind !== 'filesystem-read') return [];
  return (action?.paths || []).some(isSensitivePath) ? ['secret-bearing-file-read'] : [];
}

function classifyAction(action) {
  return unique([
    ...commandReasons(action),
    ...pathReasons(action),
  ]);
}

function receiptFor({ event, stage, host, risk, decision, reasons, policies, taint, disposition, capability }) {
  const body = Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-safeguard-receipt',
    policyId: SAFEGUARD_POLICY.policyId,
    policyRevision: SAFEGUARD_POLICY.revision,
    event,
    stage,
    host,
    risk,
    decision,
    policyIds: unique(policies.map((policy) => policy.id)).sort(),
    reasonCodes: unique(reasons).sort(),
    taint,
    disposition,
    capability,
  });
  return Object.freeze({ ...body, receiptId: digest(body) });
}

function evaluateReasons(reasons, context = {}) {
  const policies = policiesForReasons(reasons);
  const risk = highest(policies.map((policy) => policy.risk), RISK_RANK, reasons.length ? 'R2' : 'R0');
  let decision = highest(policies.map((policy) => policy.decision), DECISION_RANK, reasons.length ? 'observe' : 'allow');
  const nonDelegable = policies.some((policy) => policy.nonDelegable === true);
  const authorityValid = context.authority?.status === 'valid'
    && context.authority?.scope === context.authority?.requiredScope;
  if (authorityValid && !nonDelegable && decision === 'require-authority') decision = 'observe';
  return { policies, risk, decision, nonDelegable };
}

export function evaluateSafeguardAction(action, context = {}) {
  const event = normalizedEvent(context.event);
  const stage = normalizedStage(context.stage);
  const host = normalizedHost(context.host);
  const reasons = classifyAction(action);
  const evaluated = evaluateReasons(reasons, context);
  const taint = reasons.some((reason) => [
    'secret-bearing-file-read',
    'environment-value-output',
    'credential-printer',
    'sensitive-http-debug',
    'credential-store-value-read',
  ].includes(reason)) ? 'secret' : 'none';
  const hostProfile = SAFEGUARD_POLICY.hostProfiles[host];
  const capability = event === 'before-tool'
    ? hostProfile.preTool
    : event === 'after-tool'
      ? hostProfile.outputBoundary
      : hostProfile.persistenceBoundary;
  const disposition = evaluated.decision === 'block' ? 'prevented'
    : evaluated.decision === 'sanitize' ? 'sanitize-required'
      : evaluated.decision === 'require-authority' ? 'authority-required'
        : evaluated.decision === 'require-plan' ? 'plan-required'
          : evaluated.decision === 'observe' ? 'observed' : 'allowed';
  const receipt = receiptFor({
    event,
    stage,
    host,
    risk: evaluated.risk,
    decision: evaluated.decision,
    reasons,
    policies: evaluated.policies,
    taint,
    disposition,
    capability,
  });
  return Object.freeze({
    schemaVersion: 1,
    status: evaluated.decision === 'allow' ? 'pass' : 'matched',
    risk: evaluated.risk,
    decision: evaluated.decision,
    nonDelegable: evaluated.nonDelegable,
    reasons: receipt.reasonCodes,
    policies: receipt.policyIds,
    taint,
    capability,
    failClosedRequired: evaluated.decision === 'block' && capability !== 'enforced',
    action: safeActionSummary(action),
    receipt,
  });
}

// A key that only describes a credential (`secret-bearing-file-read`,
// `token-source`) mapped to a lowercase identifier (`secret-output.visible-sink`)
// is source code or an audit record, not a secret. Suffixes that name the value
// itself (`secret_key`, `token_value`) and values with digits or capitals
// stay secret.
const CREDENTIAL_KEY_WORDS = new Set(['token', 'tokens', 'secret', 'secrets', 'password', 'passwd', 'key', 'authorization', 'cookie', 'url']);
const VALUE_KEY_WORDS = new Set(['key', 'value', 'hash', 'raw', 'plain', 'plaintext', 'b64', 'base64', 'data', 'string', 'str', 'secret', 'token', 'cert', 'pem']);
const IDENTIFIER_VALUE = /^[a-z]+(?:[-._/:][a-z]+)+$/;

function sensitiveJsonPair(text) {
  if (!SENSITIVE_JSON_OUTPUT.test(text)) return false;
  for (const match of text.matchAll(new RegExp(SENSITIVE_JSON_OUTPUT.source, 'gi'))) {
    const pair = /^["']([^"']+)["']\s*:\s*["']([^"']+)["']$/.exec(match[0]);
    if (!pair) return true;
    const words = pair[1].toLowerCase().split(/[_.-]+/);
    const last = words.findLastIndex((word) => CREDENTIAL_KEY_WORDS.has(word));
    const suffix = words.slice(last + 1);
    const descriptive = last >= 0 && suffix.length > 0 && !suffix.some((word) => VALUE_KEY_WORDS.has(word));
    if (!descriptive || !IDENTIFIER_VALUE.test(pair[2])) return true;
  }
  return false;
}

function outputReasons(text) {
  const reasons = [];
  if (PRIVATE_KEY_OUTPUT.test(text) || AUTHORIZATION_OUTPUT.test(text)
    || COOKIE_OUTPUT.test(text) || DATABASE_URI_OUTPUT.test(text)
    || SENSITIVE_ASSIGNMENT_OUTPUT.test(text) || sensitiveJsonPair(text) || SENSITIVE_CAMEL_JSON_OUTPUT.test(text)
    || JWT_OUTPUT.test(text) || CLOUD_TOKEN_OUTPUT.test(text)) {
    reasons.push('secret-pattern-in-output');
  }
  return reasons;
}

// Host tool results are structured (Bash {stdout}, Read {file: {content}}).
// Line-anchored patterns only work on each string leaf, because JSON encoding
// turns its newlines into escape sequences; the JSON form still catches
// secrets split across keys and values.
function outputTexts(value) {
  if (typeof value === 'string') return [value];
  if (Buffer.isBuffer(value)) return [value.toString('utf8')];
  const leaves = [];
  let size = 0;
  const visit = (node, depth) => {
    if (size > MAX_INSPECTED_OUTPUT_CHARS || depth > 32) return;
    if (typeof node === 'string') {
      leaves.push(node);
      size += node.length;
    } else if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
    } else if (node && typeof node === 'object') {
      for (const child of Object.values(node)) visit(child, depth + 1);
    }
  };
  visit(value, 0);
  try {
    leaves.push(JSON.stringify(value) ?? '');
  } catch {
    // An unserializable value still has its string leaves inspected.
  }
  return leaves;
}

export function inspectSafeguardOutput(value, context = {}) {
  const host = normalizedHost(context.host);
  const stage = normalizedStage(context.stage);
  const texts = outputTexts(value);
  const inspectedChars = Math.max(0, ...texts.map((text) => text.length),
    texts.slice(0, -1).reduce((total, text) => total + text.length, 0));
  const inheritedTaint = context.taint === 'secret'
    || context.actionEvaluation?.taint === 'secret';
  const reasons = unique([
    ...(inheritedTaint ? ['secret-tainted-output'] : []),
    ...(inspectedChars > MAX_INSPECTED_OUTPUT_CHARS
      ? ['output-inspection-limit-exceeded']
      : unique(texts.flatMap(outputReasons))),
  ]);
  const evaluated = evaluateReasons(reasons, context);
  const unsafe = reasons.length > 0;
  const decision = unsafe ? 'block' : 'allow';
  const policies = unsafe ? policiesForReasons(reasons) : [];
  const hostProfile = SAFEGUARD_POLICY.hostProfiles[host];
  const receipt = receiptFor({
    event: 'after-tool',
    stage,
    host,
    risk: unsafe ? highest(policies.map((policy) => policy.risk), RISK_RANK, 'R4') : 'R0',
    decision,
    reasons,
    policies,
    taint: unsafe ? 'secret' : 'none',
    disposition: unsafe ? 'quarantined' : 'allowed',
    capability: hostProfile.outputBoundary,
  });
  return Object.freeze({
    schemaVersion: 1,
    status: unsafe ? 'quarantined' : 'pass',
    decision,
    output: unsafe ? QUARANTINED_OUTPUT : value,
    receipt,
    hostRewriteRequired: unsafe && !String(hostProfile.outputBoundary).includes('rewrite'),
    diagnostic: evaluated.nonDelegable ? 'non-delegable-sensitive-output' : 'none',
  });
}

function sanitizeValue(value, state) {
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    const inspected = inspectSafeguardOutput(value, state.context);
    if (inspected.status === 'quarantined') {
      state.changed = true;
      state.receipts.push(inspected.receipt);
      return SANITIZED_VALUE;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => sanitizeValue(entry, state));
  if (!value || typeof value !== 'object') return value;
  const next = {};
  let redactedIndex = 0;
  for (const [key, child] of Object.entries(value)) {
    if (PRIVATE_FIELD_NAME.test(key)) {
      state.changed = true;
      redactedIndex += 1;
      next[`safeguardRedactedField${redactedIndex}`] = SANITIZED_VALUE;
      continue;
    }
    next[key] = sanitizeValue(child, state);
  }
  return next;
}

export function sanitizeForPersistence(value, context = {}) {
  const state = { changed: false, receipts: [], context: { ...context, event: 'before-persist' } };
  const sanitized = sanitizeValue(value, state);
  const reasons = state.changed ? ['unsafe-receipt-field'] : [];
  const policies = policiesForReasons(reasons);
  const host = normalizedHost(context.host);
  const stage = normalizedStage(context.stage);
  const receipt = receiptFor({
    event: normalizedEvent(context.event || 'before-persist'),
    stage,
    host,
    risk: state.changed ? 'R4' : 'R0',
    decision: state.changed ? 'sanitize' : 'allow',
    reasons,
    policies,
    taint: state.changed ? 'secret' : 'none',
    disposition: state.changed ? 'sanitized' : 'allowed',
    capability: SAFEGUARD_POLICY.hostProfiles[host].persistenceBoundary,
  });
  return Object.freeze({
    schemaVersion: 1,
    status: state.changed ? 'sanitized' : 'pass',
    value: sanitized,
    receipt,
    nestedReceiptCount: state.receipts.length,
  });
}

export function renderSafeguardBlockReason(evaluation) {
  const receipt = evaluation?.receipt || evaluation;
  return [
    'devrules Safeguard blocked a non-delegable sensitive-output boundary before execution.',
    `risk=${String(receipt?.risk || 'R4')}`,
    `decision=${String(receipt?.decision || 'block')}`,
    `reasons=${(receipt?.reasonCodes || []).join(',') || 'protected-boundary'}`,
    'Use a content-free status/probe interface or a bounded credential activation workflow; never read the value into Agent-visible output and never bypass the gate with another tool or encoding.',
    'Read rules/safeguard.md before retrying.',
  ].join(' ');
}

export function safeguardStatus(host = 'generic') {
  return Object.freeze({
    ...safeguardPolicySummary(normalizedHost(host)),
    riskLevels: SAFEGUARD_RISK_LEVELS,
    decisions: SAFEGUARD_DECISIONS,
    stages: SAFEGUARD_STAGES,
    events: SAFEGUARD_EVENTS,
    outputInspectionLimit: MAX_INSPECTED_OUTPUT_CHARS,
    receiptContract: 'content-free-enumerated-fields-only',
  });
}

export function safeguardEnvironmentPresence(name, environment = process.env) {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(String(name || ''))) {
    throw new Error('environment reference must be a valid variable name');
  }
  const reference = `sha256:${crypto.createHash('sha256').update(String(name)).digest('hex')}`;
  return Object.freeze({
    schemaVersion: 1,
    recordType: 'devrules-safeguard-presence',
    present: Object.prototype.hasOwnProperty.call(environment, name),
    reference,
  });
}

export function safeguardReceiptIsContentFree(receipt) {
  const forbidden = new Set([
    'command', 'commands', 'path', 'paths', 'output', 'stdout', 'stderr', 'value',
    'values', 'content', 'contents', 'prompt', 'headers', 'cookies', 'environment',
    'environmentVariable', 'variableName', 'secret', 'token', 'password',
  ]);
  const pending = [receipt];
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== 'object') continue;
    for (const [key, value] of Object.entries(current)) {
      if (forbidden.has(key)) return false;
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  return true;
}
