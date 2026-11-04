#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  mergeProxyEnvironment,
  parseSystemProxy,
  proxyEnvironment,
  readSystemProxy,
  systemProxyEnvironment,
} from './devrules-lib/system-proxy.mjs';
import { resolveGitEnvironment } from './devrules-lib/git-repository.mjs';

const macProxyOutput = `
<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7890
  HTTPSProxy : 127.0.0.1
}
`;

assert.deepEqual(parseSystemProxy(macProxyOutput), {
  http: 'http://127.0.0.1:7890',
  https: 'http://127.0.0.1:7890',
});
assert.deepEqual(proxyEnvironment({ http: 'http://127.0.0.1:7890' }), {
  HTTP_PROXY: 'http://127.0.0.1:7890',
  HTTPS_PROXY: 'http://127.0.0.1:7890',
  NO_PROXY: 'localhost,127.0.0.1,::1',
});
assert.deepEqual(readSystemProxy({ platform: 'linux', execFileSync: () => { throw new Error('must not run on linux'); } }), {});
assert.deepEqual(systemProxyEnvironment({ platform: 'darwin', raw: macProxyOutput }), {
  HTTP_PROXY: 'http://127.0.0.1:7890',
  HTTPS_PROXY: 'http://127.0.0.1:7890',
  NO_PROXY: 'localhost,127.0.0.1,::1',
});
assert.deepEqual(parseSystemProxy('HTTPEnable : 1\nHTTPProxy : 192.168.1.5\nHTTPPort : 7890\n'), {});
assert.deepEqual(parseSystemProxy('HTTPEnable : 1\nHTTPProxy : 127.0.0.1\nHTTPPort : 7890junk\n'), {});
assert.deepEqual(mergeProxyEnvironment({ PATH: '/usr/bin' }, {
  HTTP_PROXY: 'http://127.0.0.1:7890',
}), {
  PATH: '/usr/bin',
  HTTP_PROXY: 'http://127.0.0.1:7890',
});
assert.deepEqual(mergeProxyEnvironment({ http_proxy: 'http://explicit.invalid:1' }, {
  HTTP_PROXY: 'http://127.0.0.1:7890',
}), {
  http_proxy: 'http://explicit.invalid:1',
});

const injected = resolveGitEnvironment({ PATH: '/usr/bin' }, { GIT_TERMINAL_PROMPT: '0' }, {
  HTTP_PROXY: 'http://127.0.0.1:7890',
  HTTPS_PROXY: 'http://127.0.0.1:7890',
});
assert.equal(injected.HTTP_PROXY, 'http://127.0.0.1:7890');
assert.equal(injected.HTTPS_PROXY, 'http://127.0.0.1:7890');
assert.equal(injected.GIT_TERMINAL_PROMPT, '0');
assert.equal(injected.GIT_NO_REPLACE_OBJECTS, '1');
assert.equal(injected.GIT_GRAFT_FILE, process.platform === 'win32' ? '\\\\.\\nul' : '/dev/null');

const explicit = resolveGitEnvironment({ http_proxy: 'http://explicit.invalid:1' }, {}, {
  HTTP_PROXY: 'http://127.0.0.1:7890',
});
assert.equal(explicit.http_proxy, 'http://explicit.invalid:1');
assert.equal(explicit.HTTP_PROXY, undefined);

process.stdout.write('system-proxy selftest: PASS\n');
