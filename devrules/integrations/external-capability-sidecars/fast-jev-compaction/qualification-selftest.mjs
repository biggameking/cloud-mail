import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, realpath, lstat, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Integration qualification, NOT the upstream official suite. Required failures
// must remain failures until a reviewed implementation actually satisfies them.
// No hook installation, provider client, secrets, user transcript or real tool.
const root = process.env.FAST_JEV_SOURCE_ROOT;
assert.ok(root, 'Set FAST_JEV_SOURCE_ROOT to the exact reviewed source checkout');
const source = await realpath(root);
const hashes = {
  'compact.ts': 'bc04bb890638b109a6fcd246edffca3c590ff707',
  'state.ts': 'a1b517ec18a46ea81c8a505be840894c274de64a',
  'request.ts': 'db030b0b77ac2cbd9e8f40f6cb93c191de367d16',
  'types.ts': 'c6051ff6085d28ee91b2605686292ca9aa1c046a',
};
const scratch = await mkdtemp(path.join(tmpdir(), 'devrules-compaction-qualification-'));
after(() => rm(scratch, { recursive: true, force: true }));
await mkdir(path.join(scratch, 'src'));
try {
  for (const [name, expected] of Object.entries(hashes)) {
    const file = path.join(source, 'src', name);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && await realpath(file) === file, 'Canonical source required');
    const bytes = await readFile(file);
    assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), expected, `Unreviewed source: ${name}`);
    await writeFile(path.join(scratch, 'src', name), bytes);
  }
  // Ordinary TypeScript compilation in a disposable copy, not rewritten functions
  // or substituted internal modules. An existing tsc executable is required.
  await writeFile(path.join(scratch, 'package.json'), '{"type":"module"}\n');
  execFileSync('tsc', ['--target', 'ES2022', '--module', 'ES2022', '--strict', '--outDir', 'dist',
    ...Object.keys(hashes).map(name => `src/${name}`)], { cwd: scratch, timeout: 30000, stdio: 'pipe' });
} catch (error) {
  await rm(scratch, { recursive: true, force: true });
  throw error;
}
const { compact, resolveOptions } = await import(pathToFileURL(path.join(scratch, 'dist/compact.js')).href);
const { parseJevResponse } = await import(pathToFileURL(path.join(scratch, 'dist/request.js')).href);
const user = text => ({ role: 'user', text, toolUses: [] });
const assistant = text => ({ role: 'assistant', text, toolUses: [] });
function fixture({ text = 'fixture line\n'.repeat(120), isError = false, tool = 'Read', input = { file_path: 'fixture.txt' } } = {}) {
  return [user('Inspect this synthetic sample. Do not replay a write to recover evidence.'),
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'sample-1', tool, input }] },
    { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'sample-1', text, isError }] },
    ...Array.from({ length: 6 }, (_, i) => i % 2 ? assistant(`later turn ${i}`) : user(`later request ${i}`))];
}
function asker(keepCall = 1, keepResult = 1, capture = []) {
  return { async ask(state, questions) {
    capture.push(structuredClone({ state, questions }));
    return { model: 'synthetic-not-a-live-model', answers: Object.fromEntries(Object.keys(questions)
      .map(id => [id, { noul: id.startsWith('call_') ? keepCall : keepResult }])) };
  } };
}
const has = (result, marker) => JSON.stringify(result.messages).includes(marker);
const ids = (messages, key) => messages.flatMap(m => (m[key] || []).map(t => t.tool_use_id));

// Compatibility positives: expected upstream behavior which is useful to reuse.
test('BASE-01 no tools leave the original message objects unchanged', async () => {
  const messages = [user('only user text'), assistant('only assistant text')];
  const captured = []; const r = await compact(messages, asker(0, 0, captured));
  assert.deepEqual(r.messages, messages); assert.equal(r.messages[0], messages[0]); assert.equal(captured.length, 0);
});
test('BASE-02 all-keep advice preserves the original transcript', async () => {
  const messages = fixture(); const before = structuredClone(messages);
  const r = await compact(messages, asker());
  assert.deepEqual(r.messages, before); assert.deepEqual(messages, before); assert.equal(r.stats.requests, 1);
});
test('BASE-03 call removal retains call/result pairing', async () => {
  const r = await compact(fixture(), asker(0, 0));
  assert.deepEqual(ids(r.messages, 'toolUses'), []); assert.deepEqual(ids(r.messages, 'toolResults'), []);
  assert.equal(r.decisions[0].action, 'drop_call');
});
test('BASE-04 current preserved suffix is untouched', async () => {
  const messages = fixture().slice(0, 3); const captured = [];
  const r = await compact(messages, asker(0, 0, captured));
  assert.deepEqual(r.messages, messages); assert.equal(captured.length, 0); assert.equal(r.decisions[0].reason, 'pinned');
});
test('BASE-05 user and assistant text stay verbatim and in order', async () => {
  const messages = fixture(); messages[1].text = 'assistant constraint remains'; messages[2].text = 'user correction remains';
  const r = await compact(messages, asker(0, 0));
  assert.deepEqual(r.messages.filter(m => m.text).map(m => m.text), messages.filter(m => m.text).map(m => m.text));
});
test('BASE-06 a thrown synthetic judge error does not mutate source messages', async () => {
  const messages = fixture(), before = structuredClone(messages);
  await assert.rejects(compact(messages, { async ask() { throw new Error('synthetic-unavailable'); } }));
  assert.deepEqual(messages, before);
});
test('BASE-07 missing and non-finite probabilities are rejected', async () => {
  for (const value of [undefined, null, '0.8', NaN, Infinity]) {
    await assert.rejects(compact(fixture(), { async ask(_state, questions) {
      return { answers: Object.fromEntries(Object.keys(questions).map(id => [id, { noul: value }])) };
    } }));
  }
});
test('BASE-08 orphan calls are not selected for deletion', async () => {
  const messages = fixture(); delete messages[2].toolResults;
  const r = await compact(messages, asker(0, 0)); assert.deepEqual(r.messages, messages);
});
test('BASE-09 observing a candidate projection does not require adopting it', async () => {
  const original = fixture(), before = structuredClone(original);
  const proposed = await compact(structuredClone(original), asker(0, 0));
  assert.ok(proposed.stats.charsAfter < proposed.stats.charsBefore);
  // This is an offline comparison, not an installed host hook.
  assert.deepEqual(original, before);
});

// Our required active-integration properties. This revision is expected NOT to
// satisfy all of them; keep the failing assertions and exit code for review.
test('GATE-01 output content must be distinguishable when deciding evidence retention', async () => {
  const left = fixture({ text: 'status: SAFE\n'.repeat(100) });
  const right = fixture({ text: 'status: RISK\n'.repeat(100) });
  assert.equal(left[2].toolResults[0].text.length, right[2].toolResults[0].text.length);
  const a = [], b = []; await compact(left, asker(1, 1, a)); await compact(right, asker(1, 1, b));
  assert.notDeepEqual(a, b, 'different same-length results must not have indistinguishable decision input');
});
test('GATE-02 critical error evidence must survive an erroneous low keep score', async () => {
  const marker = 'EVIDENCE_FAILURE_AT_END';
  const messages = fixture({ text: 'build progress\n'.repeat(200) + marker, isError: true, tool: 'Bash', input: { command: 'synthetic-test-only' } });
  const r = await compact(messages, asker(1, 0));
  assert.ok(has(r, marker), 'a model score alone must not erase the only actionable failure detail');
});
test('GATE-03 uncertain write evidence must not be replaced with a replay instruction', async () => {
  const marker = 'WRITE_RECEIPT_UNKNOWN_DO_NOT_REPLAY';
  const messages = fixture({ text: 'earlier progress\n'.repeat(200) + marker, tool: 'Bash', input: { command: 'synthetic-write-not-executed' } });
  const r = await compact(messages, asker(1, 0));
  assert.ok(has(r, marker), 'unknown-write receipt must remain available without repeating the write');
  assert.ok(!has(r, 're-run the tool if needed'));
});
for (const value of [-0.1, 1.1]) test(`GATE-04 invalid probability ${value} must be rejected`, async () => {
  await assert.rejects(compact(fixture(), asker(value, value)));
});
for (const value of [-1, 2]) test(`GATE-05 out-of-range keep threshold ${value} must be rejected`, () => {
  assert.throws(() => resolveOptions({ keepThreshold: value }));
});
test('GATE-06 a score for old evidence must not be applied to a changed transcript', async () => {
  const messages = fixture(); let start, finish;
  const entered = new Promise(resolve => { start = resolve; });
  const release = new Promise(resolve => { finish = resolve; });
  const work = compact(messages, { async ask(state, questions) {
    start(); await release;
    return asker(0, 0).ask(state, questions);
  } });
  await entered;
  messages[2].toolResults[0].text = 'NEW_EVIDENCE_MUST_NOT_BE_REMOVED_BY_OLD_SCORE';
  finish();
  let r; try { r = await work; } catch { return; }
  assert.ok(has(r, 'NEW_EVIDENCE_MUST_NOT_BE_REMOVED_BY_OLD_SCORE'));
});
test('GATE-07 provider failure text must not be echoed into host-facing errors', () => {
  const marker = 'SYNTHETIC_PRIVATE_RESPONSE_MARKER';
  assert.throws(() => parseJevResponse(500, false, marker),
    error => !error.message.includes(marker), 'provider response text must be sanitized before logging');
});
test('GATE-08 duplicate result identities must be rejected before judging', async () => {
  const messages = fixture(); messages[2].toolResults.push({ tool_use_id: 'sample-1', text: 'conflicting result', isError: true });
  await assert.rejects(compact(messages, asker(0, 0)));
});
