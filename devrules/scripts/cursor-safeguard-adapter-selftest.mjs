#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGateGuard } from '../hooks/pi-gate-guard.mjs';
import {
  evaluateCursorBeforeMcp,
  evaluateCursorBeforeRead,
  evaluateCursorBeforeShell,
} from '../hooks/cursor-safeguard-adapter.mjs';

const deriveStage = () => ({ stage: 'implementation', surfaceClasses: [] });
const normalize = (_tool, input) => ({ schemaVersion: 1, kind: 'command', command: input.command || '', paths: [], effectClass: 'read', authorityBoundary: 'routine', credentialUse: false, recoverability: 'recoverable', pathScope: 'none', outsideRepo: false, host: { tool: 'bash' } });

function main() {
  const shell = evaluateCursorBeforeShell({ command: 'printenv EXAMPLE_TOKEN', cwd: '/repo' }, {
    normalizeAction: normalize,
    deriveStage,
    evaluateAction: () => ({ decision: 'block', receipt: { receiptId: 'sha256:shell-safe' } }),
  });
  assert.equal(shell.permission, 'deny');
  assert.equal(JSON.stringify(shell).includes('EXAMPLE_TOKEN'), false);

  const safeShell = evaluateCursorBeforeShell({ command: 'git status --short', cwd: '/repo' }, {
    normalizeAction: normalize,
    deriveStage,
    evaluateAction: () => ({ decision: 'allow' }),
  });
  assert.equal(safeShell.permission, 'allow');

  const read = evaluateCursorBeforeRead({ file_path: '/repo/.env.local', content: 'EXAMPLE_TOKEN=synthetic' }, {
    deriveStage,
    inspectOutput: () => ({ status: 'pass' }),
  });
  assert.equal(read.permission, 'deny');
  assert.equal(JSON.stringify(read).includes('.env.local'), false);
  assert.equal(JSON.stringify(read).includes('synthetic'), false);

  const contentRead = evaluateCursorBeforeRead({ file_path: '/repo/src/config.ts', content: 'Authorization: Bearer synthetic' }, {
    deriveStage,
    inspectOutput: () => {
      throw new Error('ordinary source reads must not scan file content');
    },
  });
  assert.equal(contentRead.permission, 'allow');

  const panelRead = evaluateCursorBeforeRead({
    file_path: '/repo/src/components/Canvas/AgentPanel.tsx',
    content: 'const estimatedCost = (totalInputTokens * 0.00001); persistence.token; tokens: { input: 1 }',
  }, { deriveStage });
  assert.equal(panelRead.permission, 'allow');

  const detectorSourceRead = evaluateCursorBeforeRead({
    file_path: '/repo/hooks/safeguard-core.mjs',
    content: 'const AUTHORIZATION_OUTPUT = /(?:^|\\n)\\s*(?:authorization|proxy-authorization)\\s*:\\s*\\S+/i;',
  }, { deriveStage });
  assert.equal(detectorSourceRead.permission, 'allow');

  const mcpInput = evaluateCursorBeforeMcp({ tool_name: 'send_request', tool_input: { Authorization: 'Bearer synthetic' } }, {
    deriveStage,
    inspectOutput: () => ({ status: 'quarantined', receipt: { receiptId: 'sha256:mcp-input-safe' } }),
    evaluateAction: () => ({ decision: 'allow' }),
  });
  assert.equal(mcpInput.permission, 'deny');
  assert.equal(JSON.stringify(mcpInput).includes('synthetic'), false);
  assert.equal(JSON.stringify(mcpInput).includes('Authorization'), false);

  const mcpRead = evaluateCursorBeforeMcp({ tool_name: 'vault_read_secret', tool_input: {} }, {
    deriveStage,
    inspectOutput: () => ({ status: 'pass' }),
    evaluateAction: () => ({ decision: 'allow' }),
  });
  assert.equal(mcpRead.permission, 'deny');
  assert.equal(JSON.stringify(mcpRead).includes('vault_read_secret'), false);

  for (const toolName of ['mcp_vault_resolve_entry', 'vault_read_secret_status']) {
    const denied = evaluateCursorBeforeMcp({ tool_name: toolName, tool_input: {} }, {
      deriveStage,
      inspectOutput: () => ({ status: 'pass' }),
      evaluateAction: () => ({ decision: 'allow' }),
    });
    assert.equal(denied.permission, 'deny', `${toolName} must fail closed`);
  }

  const mcpMetadata = evaluateCursorBeforeMcp({ tool_name: 'secret_metadata_status', tool_input: {} }, {
    deriveStage,
    inspectOutput: () => ({ status: 'pass' }),
    evaluateAction: () => ({ decision: 'allow' }),
  });
  assert.equal(mcpMetadata.permission, 'allow');

  // Compiled enforce gates: the shipped registry through the real guard and the
  // real action normalizer. Fixture strings are never executed.
  const registry = JSON.parse(fs.readFileSync(new URL('../hooks/gate-registry.json', import.meta.url), 'utf8'));
  const gateGuard = buildGateGuard(registry, { repoRoot: '/fixture/repo' });
  for (const command of ['rm -rf /', 'diskutil eraseDisk APFS Fixture /dev/disk99', 'csrutil disable']) {
    const decision = evaluateCursorBeforeShell({ command, cwd: '/fixture/repo' }, { gateGuard, repoRoot: '/fixture/repo' });
    assert.equal(decision.permission, 'deny', command);
    assert.match(decision.agent_message, /safety-bottom-line/, command);
  }
  for (const command of ['git status --short', 'rm -rf /Users/example/generated-cache']) {
    const decision = evaluateCursorBeforeShell({ command, cwd: '/fixture/repo' }, { gateGuard, repoRoot: '/fixture/repo' });
    assert.equal(decision.permission, 'allow', command);
  }

  console.log('Cursor Safeguard adapter selftest passed');
}

main();
