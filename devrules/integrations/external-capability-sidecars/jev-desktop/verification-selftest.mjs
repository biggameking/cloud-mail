import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createVerifiedDesktopSession } from './verified-session.mjs';

// Explicit local source input, not an installer, downloader or default service.
// All transitively imported upstream JS bytes must match the reviewed revision.
const root = process.env.JEV_DESKTOP_SOURCE_ROOT;
assert.ok(root, 'Set JEV_DESKTOP_SOURCE_ROOT to the reviewed plugin directory containing scripts/');
const source = await realpath(root);
const hashes = {
  'runner.mjs': '633f28517dd63537b1044c4c5f78e59e6f78b2d4',
  'client.mjs': '7c002aafcf71d54f80aabde5e92affc49ee4701b',
  'policy.mjs': 'fc51fd1e09ea3e609ada5cd5afbcc6d85ad2c14d',
  'transport.mjs': '9f3e0fcd1132f6918990929f657cff0b2f52c88c',
};
for (const [name, expected] of Object.entries(hashes)) {
  const file = path.join(source, 'scripts', name);
  const stat = await lstat(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && await realpath(file) === file);
  const bytes = await readFile(file);
  assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), expected, `Unreviewed source: ${name}`);
}
const { createSession } = await import(pathToFileURL(path.join(source, 'scripts/runner.mjs')).href);
const guarded = process.env.JEV_DESKTOP_VERIFY_GUARD !== '0';
const make = opts => guarded ? createVerifiedDesktopSession(createSession, opts) : createSession(opts);
const START = '[1] window Fixture\n  [2] button Preview';
const DONE = '[1] window Fixture\n  [2] text Complete';
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
function fixture(extra = {}) {
  let raw = START, mutations = 0, requests = 0, reads = 0;
  const target = {
    async getAXState() { reads++; return raw; },
    async click() { mutations++; raw = DONE; },
  };
  const client = async (_state, questions) => {
    requests++;
    return { answers: Object.fromEntries(Object.entries(questions).map(([id, q]) => {
      const choice = id === 'operation' ? 'CLICK' : Object.keys(q.criteria)[0];
      return [id, { choice, confidence: 1, probabilities: Object.fromEntries(Object.keys(q.criteria).map(k => [k, k === choice ? 1 : 0])) }];
    })) };
  };
  const options = { target, kind: 'app', targetName: 'Fixture', goal: 'Preview synthetic fixture',
    shareWithTypeSafe: true, clickLabels: ['Preview'], client, verify: raw => raw === DONE,
    scopeCheck: raw => raw.startsWith('[1] window Fixture'), ...extra };
  return { options, counts: () => ({ mutations, requests, reads }), setRaw: value => { raw = value; } };
}

test('verified completion preserves the native action and independent result', async () => {
  const f = fixture(); const r = await make(f.options).run();
  assert.equal(r.status, 'done'); assert.equal(r.verified, true);
  assert.equal(f.counts().mutations, 1); assert.equal(f.counts().requests, 1);
});
test('cancellation while initial verification is pending cannot become DONE', async () => {
  const entered = deferred(), release = deferred();
  const f = fixture({ verify: () => { entered.resolve(); return release.promise; } });
  const s = make(f.options), pending = s.run(); await entered.promise;
  s.cancel(); release.resolve(true); const r = await pending;
  assert.equal(r.status, 'cancelled'); assert.notEqual(r.verified, true);
  assert.equal(f.counts().requests, 0); assert.equal(f.counts().mutations, 0);
});
test('cancellation while post-action verification is pending cannot become DONE or replay', async () => {
  const entered = deferred(), release = deferred();
  const f = fixture({ verify: raw => raw === START ? false : (entered.resolve(), release.promise) });
  const s = make(f.options), pending = s.run(); await entered.promise;
  s.cancel(); release.resolve(true); const r = await pending;
  assert.equal(r.status, 'cancelled'); assert.notEqual(r.verified, true);
  await s.run(); assert.equal(f.counts().mutations, 1);
});
test('out-of-scope initial evidence cannot become DONE', async () => {
  const f = fixture({ scopeCheck: () => false, verify: () => true });
  const r = await make(f.options).run(); assert.equal(r.status, 'scope_changed'); assert.notEqual(r.verified, true);
  assert.equal(f.counts().requests, 0); assert.equal(f.counts().mutations, 0);
});
test('post-action scope change cannot become DONE', async () => {
  const f = fixture({ scopeCheck: raw => raw === START, verify: raw => raw === DONE });
  const r = await make(f.options).run(); assert.equal(r.status, 'scope_changed'); assert.notEqual(r.verified, true);
  assert.equal(f.counts().mutations, 1);
});
for (const value of [{ completed: false }, 'false', 1, []]) {
  test(`nonboolean verifier ${JSON.stringify(value)} cannot assert completion`, async () => {
    const f = fixture({ verify: () => value }); const r = await make(f.options).run();
    assert.notEqual(r.status, 'done'); assert.notEqual(r.verified, true); assert.equal(f.counts().mutations, 0);
  });
}
test('cancelled false verifier cannot forward a new decision request', async () => {
  let s;
  const f = fixture({ verify: () => { s.cancel(); return false; } });
  s = make(f.options); const r = await s.run();
  assert.equal(r.status, 'cancelled'); assert.equal(f.counts().requests, 0);
});
test('completion snapshot changed while verifier waited is not accepted', async () => {
  const f = fixture(); f.setRaw(DONE);
  f.options.verify = async () => { f.setRaw('[1] window Fixture\n  [2] text Reverted'); return true; };
  const r = await make(f.options).run(); assert.notEqual(r.status, 'done'); assert.notEqual(r.verified, true);
  assert.equal(f.counts().requests, 0);
});
test('failure to refresh completion evidence cannot turn into a successful result', async () => {
  const f = fixture({ verify: () => true }); let reads = 0;
  f.options.target.getAXState = async () => { if (++reads > 1) throw new Error('private-state-not-for-output'); return START; };
  const r = await make(f.options).run(); assert.notEqual(r.status, 'done'); assert.notEqual(r.verified, true);
  assert.ok(!JSON.stringify(r).includes('private-state-not-for-output'));
});
test('uncertain mutation retains needs_inspection and is never replayed', async () => {
  const f = fixture(); let attempts = 0;
  f.options.target.click = async () => { attempts++; throw new Error('uncertain synthetic action'); };
  const s = make(f.options); const r = await s.run(); assert.equal(r.status, 'needs_inspection');
  const again = await s.run(); assert.equal(again.status, 'needs_inspection'); assert.equal(attempts, 1);
});
test('no permissive scope conversion from nonboolean callback', async () => {
  const f = fixture({ scopeCheck: () => ({ allowed: false }), verify: () => true });
  const r = await make(f.options).run(); assert.notEqual(r.status, 'done'); assert.notEqual(r.verified, true);
});
test('scoped synchronous callbacks remain supported', async () => {
  const f = fixture({ guardMode: 'scoped', decisionContext: () => ({ page: 'fixture' }) });
  const r = await make(f.options).run(); assert.equal(r.status, 'done'); assert.equal(f.counts().mutations, 1);
});
test('callback exceptions remain sanitized', async () => {
  const f = fixture({ verify: () => { throw new Error('private verifier state'); } });
  const r = await make(f.options).run(); assert.notEqual(r.status, 'done');
  assert.ok(!JSON.stringify(r).includes('private verifier state'));
});
for (const field of ['minConfidence', 'minProbability']) for (const value of [NaN, Infinity, '0.7', -1, 2]) {
  test(`invalid ${field} ${String(value)} cannot bypass the comparison`, () => {
    const f = fixture({ [field]: value }); assert.throws(() => make(f.options));
  });
}
test('cancellation before run does not observe or call the supplied client', async () => {
  const f = fixture(), s = make(f.options); s.cancel(); const r = await s.run();
  assert.equal(r.status, 'cancelled'); assert.deepEqual(f.counts(), { mutations: 0, requests: 0, reads: 0 });
});
test('guard status does not resurrect invalid completion', async () => {
  const f = fixture({ verify: () => ({ completed: false }) }), s = make(f.options);
  await s.run(); assert.notEqual(s.status().status, 'done'); assert.notEqual(s.status().verified, true);
});

test('unknown action remains inspection-required after cancellation', async () => {
  const f = fixture(); let attempts = 0;
  f.options.target.click = async () => { attempts++; throw new Error('partial action'); };
  const s = make(f.options); assert.equal((await s.run()).status, 'needs_inspection');
  assert.equal(s.cancel().status, 'needs_inspection');
  assert.equal((await s.run()).status, 'needs_inspection'); assert.equal(attempts, 1);
});
test('editing a returned report cannot change private guard state', async () => {
  const f = fixture(); f.options.target.click = async () => { throw new Error('partial action'); };
  const s = make(f.options); const r = await s.run(); r.status = 'done'; r.verified = true;
  assert.equal(s.status().status, 'needs_inspection'); assert.notEqual(s.status().verified, true);
});
test('the guarded integration requires an actual local scope predicate', () => {
  const f = fixture(); delete f.options.scopeCheck; assert.throws(() => make(f.options));
});
test('wrong upstream facade is rejected rather than treated as a compatible session', () => {
  assert.throws(() => createVerifiedDesktopSession(() => ({ run: async () => ({ status: 'done' }) }), fixture().options));
});
test('cancellation while scope check waits blocks subsequent verifier and client calls', async () => {
  const entered = deferred(), release = deferred(); let verifies = 0;
  const f = fixture({ scopeCheck: () => { entered.resolve(); return release.promise; }, verify: () => { verifies++; return false; } });
  const s = make(f.options), pending = s.run(); await entered.promise; s.cancel(); release.resolve(true);
  const r = await pending; assert.equal(r.status, 'cancelled');
  assert.equal(verifies, 0); assert.equal(f.counts().requests, 0);
});
test('later changes to input callbacks cannot replace the captured verifier', async () => {
  const f = fixture(); const s = make(f.options); f.options.verify = () => ({ completed: false });
  const r = await s.run(); assert.equal(r.status, 'done'); assert.equal(r.verified, true);
});

test('cancellation during an in-flight mutation retains inspection until explicitly reconciled', async () => {
  const entered = deferred(), release = deferred(); let attempts = 0;
  const f = fixture();
  f.options.target.click = async () => { attempts++; entered.resolve(); await release.promise; f.setRaw(DONE); };
  const s = make(f.options), pending = s.run(); await entered.promise;
  const cancelled = s.cancel(); release.resolve(); const final = await pending;
  assert.equal(cancelled.status, 'needs_inspection'); assert.equal(final.status, 'needs_inspection');
  assert.notEqual(final.verified, true); await s.run(); assert.equal(attempts, 1);
});

test('re-reading a completed session preserves its prior verified result without another action', async () => {
  const f = fixture(), s = make(f.options); const first = await s.run();
  assert.equal(first.verified, true); const counts = f.counts();
  const second = await s.run(); assert.equal(second.status, 'done'); assert.equal(second.verified, true);
  assert.deepEqual(f.counts(), counts);
});
