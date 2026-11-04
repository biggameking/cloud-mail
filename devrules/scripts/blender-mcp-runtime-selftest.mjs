import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const result = spawnSync('python3', ['-B', '-m', 'unittest', 'discover', '-s', 'integrations/blender-mcp/tests', '-q'], {
  cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
});
assert.equal(result.error, undefined, 'Python runtime unit test process must start');
assert.equal(result.status, 0, result.stderr || 'Blender runtime unit tests failed');
assert.match(result.stderr, /Ran \d+ tests[\s\S]*OK/);
console.log('Blender MCP runtime selftest: PASS (synthetic archive, ownership, drift, privacy and asset-plan boundaries; no Blender launch or install)');
