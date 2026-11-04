import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { generateTextVariants } from './devrules-lib/generative-test-contract.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const id = 'olares-service-access';
const positives = [
  '怎么通过 Olares 的 app 形式用子域名访问服务',
  '在 Olares 上部署宿主机服务并配置入口',
  'Expose an Olares app entrance subdomain',
  'Reach my Olares service through LarePass VPN',
  '配置 olares.local 的访问 URL',
];
const negatives = [
  '为网站配置子域名', '设计应用入口页面', '部署内网服务',
  'Expose a Kubernetes service through an ingress subdomain',
  'Package an app with a subdomain entrance',
  'Configure Authelia authentication', 'Publish a Cloudflare service',
  '不使用 Olares，配置网站子域名',
];
let observations = 0;
for (const [expected, prompts] of [[true, positives], [false, negatives]]) {
  for (const source of prompts) {
    for (const prompt of generateTextVariants(source, { seed: source, count: 4 })) {
      const routed = routeFractalContext(root, { prompt, maxRoutes: 8 });
      const ids = (expected ? routed.routes : routed.receipt.candidateRoutes).map((route) => route.id);
      assert.equal(ids.includes(id), expected, `${expected ? 'missing' : 'unrelated'} Olares route: ${prompt}`);
      observations += 1;
    }
  }
}
const genericCommand = routeFractalContext(root, { command: 'kubectl get applications', maxRoutes: 8 });
assert(!genericCommand.receipt.candidateRoutes.some((route) => route.id === id));
const ownedPath = routeFractalContext(root, { relPaths: ['chart/OlaresManifest.yaml'], maxRoutes: 8 });
assert(ownedPath.routes.some((route) => route.id === id));
const workflow = fs.readFileSync(new URL('../workflows/olares-service-access.md', import.meta.url), 'utf8');
assert.match(workflow, /read back the actual entrance URL/i);
assert.match(workflow, /redirect alone does not prove/i);
assert.match(workflow, /internal[\s\S]*without authentication[\s\S]*LAN\/VPN/i);
assert.match(workflow, /direct backend access[\s\S]*denied/i);
assert.match(workflow, /No live deployment is implied/i);
assert.doesNotMatch(workflow, /192\.168\.1\.236|jojonass|47836|md5\(appname\)|chroot \/host/);
console.log(`Olares service access selftest: PASS (${observations} prompt variants, path/command boundaries, exposure contract)`);
