#!/usr/bin/env node
import assert from 'node:assert/strict';
import { inspectHostBootSession } from './devrules-lib/host-boot-session.mjs';

const windows = await inspectHostBootSession({
  platform: 'win32',
  runCapture: async () => ({ ok: true, stdout: '2026-08-11T00:00:00.0000000Z\r\n' }),
});
assert.equal(windows.bootId, 'win32:2026-08-11T00:00:00.0000000Z');
const linux = await inspectHostBootSession({ platform: 'linux', readText: async () => 'boot-uuid\n' });
assert.equal(linux.bootId, 'linux:boot-uuid');
const darwin = await inspectHostBootSession({
  platform: 'darwin', runCapture: async () => ({ ok: true, stdout: '{ sec = 12345, usec = 0 }' }),
});
assert.equal(darwin.bootId, 'darwin:12345');
const unavailable = await inspectHostBootSession({ platform: 'win32', runCapture: async () => ({ ok: false }) });
assert.equal(unavailable.available, false);
process.stdout.write('host boot session selftest: PASS\n');
