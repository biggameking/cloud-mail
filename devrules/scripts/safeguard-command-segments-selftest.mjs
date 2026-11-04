#!/usr/bin/env node
// Shell commands are judged per parsed segment (audit G02/G20): heredoc bodies,
// search patterns, commit messages and interpreter code are data unless a
// shell runs them; a program that names a secret-bearing path is a read unless
// it only reports metadata. Runs through the full Claude Code hook chain so the
// compiled gate registry cannot reintroduce a whole-text false block.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { normalizeHostAction } from '../hooks/action-envelope.mjs';
import { loadClaudeCodeSafeguardRuntime, runClaudeCodeSafeguardHook } from '../hooks/claude-code-safeguard-hook.mjs';
import { evaluateSafeguardAction, secretVariableName } from '../hooks/safeguard-core.mjs';
import { parseShellCommand } from '../hooks/safeguard-shell-segments.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = await loadClaudeCodeSafeguardRuntime(pathToFileURL(path.join(root, 'hooks', 'claude-code-safeguard-hook.mjs')));

function decide(command) {
  const result = runClaudeCodeSafeguardHook({
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    cwd: root,
  }, { runtime });
  return result?.hookSpecificOutput?.permissionDecision === 'deny' ? 'deny' : 'allow';
}

function reasons(command) {
  return evaluateSafeguardAction(normalizeHostAction('bash', { command }, { cwd: root, repoRoot: root }), { host: 'claude-code' }).reasons;
}

// Each entry was a real false block in a session (audit G20) or a close variant.
const ALLOWED = [
  'F=${ENV_FILE:-.env.local}; ls -la "$F"',
  'F=${ENV_FILE:-.env.local}; echo ok',
  "tail -40 memory/evolution-suggestions.md; ls hooks | head -50; grep -rln 'credential-inventory\\|\\.envrc\\|dev\\.vars' hooks scripts .cursor 2>/dev/null | head -30",
  "git ls-files | grep -i 'credential-inventory\\|dev.vars\\|envrc' | head; git check-ignore -v memory/credential-inventory.local.md",
  "grep -c 'git-credentials' hooks/*.mjs",
  "cat > /tmp/x.mjs <<'EOF'\nconst c = 'rm -rf build && sudo chmod 777 x && gh auth token && docker inspect y';\nconsole.log(process.env.GITHUB_TOKEN ? 'set' : 'unset');\nEOF\nnode --check /tmp/x.mjs",
  'rm -rf /tmp/devrules-probe && printf "%s\\n" "$count"',
  'N=3; echo "done $N files"; echo $CLAUDE_PROJECT_DIR',
  'git commit -m "docs: explain why gh auth token and printenv are blocked"',
  'grep -rn "docker inspect" docs | head',
  'test -e .env && echo present',
  'stat -f %z .env.local',
  'git check-ignore -q .envrc',
  'ls -la ~/.kube',
  'chmod 600 .dev.vars',
  'cp .env.example .env',
  'find . -name ".env*" -maxdepth 2',
  'echo ".env.local" >> .gitignore',
  'node scripts/run-selftests.mjs --match "gh auth token"',
  'TOKEN_COUNT=3; echo $TOKEN_COUNT',
  'devrules safeguard path-status --path .env --json',
  'devrules services credential exec --profile example --dry-run -- node --version',
  'devrules safeguard run --host codex --stage implementation -- node --version',
  'devrules safeguard run --host codex --stage implementation -- devrules services credential exec --profile example --dry-run -- node --version',
  'ls hooks/*.mjs | head',
  'cat docs/*.md | wc -l',
  "node -e 'console.log(1)'",
  "python3 - <<'PY'\nimport subprocess\npaths = sorted(set(subprocess.check_output(['git', 'status', '--short'], text=True).splitlines()))\nprint(len(paths))\nPY",
];
// The nearest dangerous neighbours: reads, prints and shell hand-offs that must stay blocked.
const BLOCKED = [
  'set',
  'sh -c "set"',
  "python3 - <<'PY'\nimport subprocess, os\npaths = set(['README.md'])\nprint(os.environ)\nPY",
  // Parameter-expansion defaults name the file the command reads (audit G20).
  'F=${ENV_FILE:-.env.local}; cat "$F"',
  'F="${ENV_FILE:=.dev.vars}"; head "$F"',
  'cat ${CREDS:-~/.git-credentials}',
  'nl .env',
  'tac .envrc',
  'diff .env .env.example',
  'git show HEAD:.env',
  'python3 tools/dump.py .dev.vars',
  'cp .env /tmp/leak.txt',
  'less memory/credential-inventory.local.md',
  'cat ~/.config/gh/hosts.yml',
  'cat ~/.docker/config.json',
  'head ~/.kube/config',
  'cat .claude/settings.local.json',
  'echo "$(cat .env)"',
  'cat <<EOF\n$(cat .env)\nEOF',
  'bash <<EOF\ncat .env\nEOF',
  'sh -c "cat ../.env.local"',
  'F=.env; cat $F',
  'for f in .env .env.local; do cat "$f"; done',
  'while read l; do echo $l; done < .env',
  'devrules safeguard status && cat .env',
  'echo $GITHUB_TOKEN',
  'X=$OPENAI_API_KEY; echo "$X"',
  'cat <<EOF\n$GITHUB_TOKEN\nEOF',
  'printf "gh auth token" | sh',
  'echo "$(gh auth token)"',
  'python3 -c "import subprocess; subprocess.run(\'cat .env\', shell=True)"',
  'grep -r TOKEN --include=.env* .',
  'rg -g .dev.vars KEY .',
  'source .envrc',
  '. .env',
  'devrules services credential exec --profile example --apply -- head -1 .env.local',
  'devrules services credential exec --profile example --apply -- node -e "console.log(process.env.EXAMPLE_TOKEN)"',
  'devrules services credential exec --profile example --credential-env-file .env.local --dry-run -- node --version',
  'devrules content read --file .env.local',
  'devrules safeguard run --host codex --stage implementation -- cat .env.local',
  'devrules safeguard run --host codex --stage implementation -- devrules services credential exec --profile example --apply -- head -1 .env.local',
  'Get-ChildItem env:',
  'cat .env*',
  'head -5 ./**/.dev.vars',
  'cat {.envrc,README.md}',
];

for (const command of ALLOWED) assert.equal(decide(command), 'allow', `false block: ${command}`);
for (const command of BLOCKED) assert.equal(decide(command), 'deny', `missed: ${command}`);

// Reasons stay specific: a metadata query is not a read, a message is not a command.
assert.deepEqual(reasons('git check-ignore -q .envrc'), []);
assert.deepEqual(reasons('git commit -m "remove the rm -rf fallback"'), []);
assert.deepEqual(reasons('devrules services credential exec --profile example --dry-run -- node --version'), []);
assert.deepEqual(reasons('devrules safeguard run --host codex --stage implementation -- devrules services credential exec --profile example --dry-run -- node --version'), []);
assert.ok(reasons('nl .env').includes('secret-bearing-file-read'));
assert.ok(reasons('devrules services credential exec --profile example --apply -- curl -H "Authorization: Bearer placeholder" https://example.invalid').includes('credential-bearing-egress'));
assert.ok(reasons('devrules safeguard run --host codex --stage implementation -- curl -H "Authorization: Bearer placeholder" https://example.invalid').includes('sensitive-http-debug'));
assert.ok(reasons('devrules safeguard run --host codex --stage implementation -- devrules services credential exec --profile example --apply -- curl -H "Authorization: Bearer placeholder" https://example.invalid').includes('credential-bearing-egress'));
assert.ok(reasons('echo "rm -rf /tmp/x" | sh').includes('destructive-command'));

// Secret variable names come from a word list, not letter case.
for (const name of ['GITHUB_TOKEN', 'api_key', 'mySecret', 'DEPLOY_HOOK_URL', 'DATABASE_URL', 'STRIPE_SK', 'GH_PAT']) {
  assert.equal(secretVariableName(name), true, name);
}
for (const name of ['CLAUDE_PROJECT_DIR', 'TOKEN_COUNT', 'AUTH_TOKEN_FILE', 'SESSION_ID', 'PATH', 'BASE_URL', 'count']) {
  assert.equal(secretVariableName(name), false, name);
}

// An unterminated heredoc or quote cannot be segmented; whole-text checks apply.
assert.equal(parseShellCommand("cat <<'EOF'\nno terminator").complete, false);
assert.ok(reasons("cat .env '").includes('secret-bearing-file-read'));

console.log('safeguard-command-segments-selftest: ok');
