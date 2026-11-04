#!/usr/bin/env node
// Precision regressions for the command and output classifiers: each benign case
// was a real false block observed in a session, and each sensitive case is its
// nearest dangerous neighbour that must still be caught.
import assert from 'node:assert/strict';

import { quarantineClaudeToolOutput } from '../hooks/claude-code-safeguard-adapter.mjs';
import { evaluateSafeguardAction, inspectSafeguardOutput } from '../hooks/safeguard-core.mjs';
import { evaluatePreToolGate } from '../hooks/codex-global-code-health-context.mjs';

const command = (text) => evaluateSafeguardAction({ kind: 'shell', command: text }, { event: 'before-tool', host: 'claude-code' });
const reasons = (text) => command(text).reasons;
const quarantined = (text) => inspectSafeguardOutput(text, { host: 'claude-code' }).status === 'quarantined';

const benignCommands = [
  // Child-process environment spread and path lookups are not value output.
  "node -e 'const env = { ...process.env, XDG_STATE_HOME: \"/tmp/x\" }; run(env)'",
  "node -e 'const s=require(process.env.HOME+\"/.claude/settings.json\"); console.log(Object.keys(s))'",
  // A variable assigned by the same command, and well-known non-secret ones.
  'F=$(grep -rl "interface ToolDefinition" dist | head -1); echo $F',
  'echo "$HOME" && echo $PATH',
  'for FILE in a b; do echo $FILE; done',
  // grep -i after curl, and http:// URLs, are not HTTP header dumps.
  'curl -sL https://code.claude.com/docs/en/hooks.md -o /tmp/hooks.md; grep -n -i "decision" /tmp/hooks.md',
  'grep -i "http://example.com" notes.txt',
  'curl -V',
  'cat .ssh/id_ed25519.pub',
  'cat src/secrets.ts',
  'cat src/credentials.ts',
  'docker inspect --format "{{.State.Status}}" dev-container',
  'docker inspect --format "{{.State.Health.Status}}" dev-container',
  "podman inspect -f '{{ .State.Running }}' dev-container",
  "docker inspect --format='{{.State.ExitCode}}' dev-container",
  "curl -sSI -o /dev/null -w '%{http_code}' https://example.invalid",
  "curl --head --silent --output /dev/null --write-out '%{http_code}' https://example.invalid",
];
for (const text of benignCommands) {
  assert.deepEqual(reasons(text).filter((reason) => ['environment-value-output', 'sensitive-http-debug'].includes(reason)), [], text);
}
for (const text of benignCommands) {
  assert.equal(command(text).decision, 'allow', text);
  const gate = evaluatePreToolGate({ tool_name: 'exec_command', tool_input: { cmd: text } }, '/tmp/fixture', '');
  assert.notEqual(gate?.mode, 'enforce', `Codex pre-tool must allow ${text}`);
}
assert.equal(command('git log --oneline --grep=production').decision, 'allow', 'history search does not change production');
assert.equal(command('ps -eo pid,etime,args').decision, 'allow', 'POSIX -e selects processes without dumping environment');
assert.ok(reasons('ps auxe').includes('environment-value-output'), 'BSD environment dump remains blocked');
assert.ok(reasons('git push production main').includes('production-target'), 'an actual production target is still reviewed');

const sensitiveCommands = [
  ["node -e 'console.log(process.env)'", 'environment-value-output'],
  ["node -e 'console.log(JSON.stringify(process.env))'", 'environment-value-output'],
  ["python3 -c 'import os; print(dict(os.environ))'", 'environment-value-output'],
  ["node -e 'console.log(process.env.OPENAI_API_KEY)'", 'environment-value-output'],
  ["python3 -c 'import os; print(os.environ[\"GITHUB_TOKEN\"])'", 'environment-value-output'],
  ['echo $GITHUB_TOKEN', 'environment-value-output'],
  ['echo $DEPLOY_HOOK_URL', 'environment-value-output'],
  ['TOKEN=$(cat secret); echo $TOKEN', 'environment-value-output'],
  ['printenv', 'environment-value-output'],
  ['curl -v https://api.example.com', 'sensitive-http-debug'],
  ['curl -i https://api.example.com | head', 'sensitive-http-debug'],
  ['curl -H "Authorization: Bearer x" https://api.example.com', 'sensitive-http-debug'],
  ['curl --header="AUTHORIZATION: Bearer x" https://api.example.com', 'sensitive-http-debug'],
  ["curl -H'Authorization: Bearer x' https://api.example.com", 'sensitive-http-debug'],
  ['cat .ssh/id_ed25519', 'secret-bearing-file-read'],
  ['cat secrets/secrets.ts', 'secret-bearing-file-read'],
  ['docker inspect dev-container', 'credential-store-value-read'],
  ['docker inspect --format "{{.Config.Env}}" dev-container', 'credential-store-value-read'],
  ['docker inspect --format "{{.State.Status}}{{.Config.Env}}" dev-container', 'credential-store-value-read'],
  ['docker inspect --format "$FORMAT" dev-container', 'credential-store-value-read'],
  ['docker inspect --format "{{.State.Status}}" dev-container; cat .env', 'secret-bearing-file-read'],
  ['curl -I https://example.invalid', 'sensitive-http-debug'],
  ['curl --head https://example.invalid', 'sensitive-http-debug'],
  ["curl -I -o /dev/null -w '%{header_json}' https://example.invalid", 'sensitive-http-debug'],
  ["curl -vI -o /dev/null -w '%{http_code}' https://example.invalid", 'sensitive-http-debug'],
  ["curl -I -o /dev/null -w '%{http_code}' --write-out '%{header_json}' https://example.invalid", 'sensitive-http-debug'],
  ["curl -I -o /dev/null -w '%{http_code}' https://example.invalid; printenv", 'environment-value-output'],
];
for (const [text, reason] of sensitiveCommands) {
  assert.ok(reasons(text).includes(reason), `${text} must report ${reason}`);
}

// Output inspection: real credential shapes are caught, code and placeholders are not.
const leaked = [
  '{ "env": { "ANTHROPIC_AUTH_TOKEN": "0123456789abcdef.FAKEfixtureValue" } }',
  '"github_token": "ghx_abcdefghijklmnop1234"',
  "{ 'apiKey': 'sk-live-abcdefghijklmnop' }",
  '"password": "hunter2hunter2"',
  '"password": "fixture"',
  '"token": "redacted-but-sensitive-fixture"',
  '"apiKey": "test123"',
];
for (const text of leaked) assert.equal(quarantined(text), true, text);
const harmless = [
  "const taint = ok ? 'secret' : 'none';",
  '"token": "<your-token>"',
  '"api_key": "${API_KEY}"',
  '"tokenizer": "cl100k_base_encoding"',
  '"token": "redacted"',
  '"password": "none"',
  '"max_tokens": "1000000000"',
  // Source maps from reason codes to policy ids, and audit records naming them.
  "  'secret-bearing-file-read': 'secret-output.source-to-visible-sink',",
  '{"token-source": "env-file", "secret_scan_mode": "leaf-strings"}',
];
for (const text of harmless) assert.equal(quarantined(text), false, text);
// A value-naming suffix, digits or capitals keep the pair secret.
for (const text of [
  '"secret_key": "correct-horse-battery"',
  '"token_source": "ab12-cd34-ef56"',
  '"password": "correct-horse-battery"',
  '"secret-bearing-file-read": "Secret-Output.Sink"',
]) assert.equal(quarantined(text), true, text);

// A quarantined Read result keeps the host's output shape so the replacement
// is actually applied; only content-bearing fields are replaced.
const readResult = { type: 'text', file: { filePath: '/repo/settings.json', content: 'leaked', numLines: 3, startLine: 1, totalLines: 3 } };
const replaced = quarantineClaudeToolOutput(readResult);
assert.equal(replaced.type, 'text');
assert.equal(replaced.file.filePath, '/repo/settings.json');
assert.notEqual(replaced.file.content, 'leaked');
assert.equal(typeof replaced.file.numLines, 'number');

console.log('safeguard precision selftest: PASS');
