import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = await readFile(path.join(root, 'docs/clash-party-templates/edge-backup-override.js.template'), 'utf8');
const run = (address, config) => {
  const source = template.replaceAll('__EDGE_IP_1__', address);
  return vm.runInNewContext(`${source}\nmain`, {})(config);
};

const config = {
  proxies: [{ name: 'unrelated', server: 'untouched' }],
  'proxy-groups': [{ name: '__US_GROUP__', proxies: ['unrelated'] }],
};
run('2001:db8::1', config);
run('2001:db8::2', config);
run('2001:db8::2', config);

assert.equal(config.proxies.filter(proxy => proxy.name === '🛰️ edge-A').length, 1);
assert.equal(config.proxies.find(proxy => proxy.name === '🛰️ edge-A').server, '2001:db8::2');
assert.equal(config.proxies.find(proxy => proxy.name === 'unrelated').server, 'untouched');
assert.equal(config['proxy-groups'].filter(group => group.name === '🛰️ edge-自动').length, 1);
assert.equal(config['proxy-groups'].find(group => group.name === '__US_GROUP__').proxies.filter(name => name === '🛰️ edge-自动').length, 1);
assert.equal(config['proxy-groups'].find(group => group.name === '🛰️ edge-自动').proxies.length, 5);

console.log('Clash Party edge backup selftest: PASS');
