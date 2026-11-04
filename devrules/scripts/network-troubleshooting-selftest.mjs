import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFile(path.join(root, relativePath), 'utf8');
const readJson = async (relativePath) => JSON.parse(await read(relativePath));

const [manifest, route, workflow, rule, templateIndex, eligibilityCase, aiTemplate, dnsTemplate, mobileTemplate, incidentTemplate, externalWorkflow, workrulesReadme, workrulesMap, systemMap, lessons, tunTemplate] = await Promise.all([
  readJson('modules/network-troubleshooting/module.json'),
  readJson('routing/domains/network-operations.json'),
  read('workflows/network-troubleshooting.md'),
  read('rules/network-operations.md'),
  read('templates/network/README.md'),
  read('templates/network/provider-eligibility-case.example.md'),
  read('templates/network/mihomo/ai-routing.override.js'),
  read('templates/network/mihomo/dns-optimization.override.js'),
  read('templates/network/mobile-vpn-verification.md'),
  read('templates/network/network-incident-record.template.md'),
  read('workflows/external-gemini-cli-routing.md'),
  read('workrules/README.md'),
  read('docs/workrules-knowledge-compiler/workrules-capability-map.md'),
  read('system-map.md'),
  read('memory/lessons.md'),
  read('templates/network/tun-runtime-verification.md'),
]);

assert.equal(manifest.id, 'network-troubleshooting');
assert.deepEqual(manifest.activation.routes, ['network-troubleshooting']);
assert.equal(manifest.interfaces.workflow.resource, 'workflow');
assert.equal(manifest.policy.globalMutation, 'forbidden');
assert.equal(manifest.policy.background, 'forbidden');
assert.ok(manifest.resources.some(({ kind, source }) => kind === 'rule' && source === 'rules/network-operations.md'));
assert.ok(manifest.resources.some(({ kind, source }) => kind === 'template' && source === 'templates/network'));
assert.ok(route.nodes.some(({ id }) => id === 'network-troubleshooting'));

for (const [label, text] of [
  ['workflow', workflow],
  ['rule', rule],
  ['template index', templateIndex],
  ['provider eligibility case', eligibilityCase],
  ['AI template', aiTemplate],
  ['DNS template', dnsTemplate],
  ['mobile template', mobileTemplate],
  ['tun runtime template', tunTemplate],
  ['WorkRules README', workrulesReadme],
  ['WorkRules capability map', workrulesMap],
  ['template lessons', lessons],
]) {
  assert.doesNotMatch(text, /(?:^|["'=])(?:[A-Za-z0-9+/]{20,}|\d{1,3}(?:\.\d{1,3}){3})(?:$|["'])/m,
    `${label} contains a hard-coded credential-shaped or exit-IP value`);
  assert.doesNotMatch(text, /\/Users\/jojonax|Nutstore Files\/工作文件\/日常脚本/,
    `${label} contains a private local path`);
}

assert.match(workflow, /final merged configuration/i);
assert.match(workflow, /Mihomo\s+supports `yaml`, `text`, and `mrs`[\s\S]*format` defaults to `yaml`/i);
assert.match(workflow, /format: mrs/i);
assert.match(workflow, /file must have a payload field/i);
assert.match(workflow, /do not add a YAML `payload` wrapper to[\s\S]*binary MRS/i);
assert.match(workflow, /host file[\s\S]*ConfigMap[\s\S]*chart\/operator/i);
assert.match(workflow, /ConfigMap alone is not[\s\S]*runtime evidence/i);
assert.match(workflow, /VpnService/);
assert.match(workflow, /sanitized record/i);
assert.match(workflow, /service eligibility/i);
assert.match(workflow, /same-condition\s+A\/B/i);
assert.match(workflow, /same authorized account, model, runner/i);
assert.match(workflow, /artifact\s+bytes/i);
assert.match(workflow, /control plane/i);
assert.match(workflow, /known-good baseline/i);
assert.match(workflow, /isolated\s+process\/profile/i);
assert.match(workflow, /restore the exact pre-change state/i);
assert.match(workflow, /original caller operation/i);
assert.match(workflow, /network as the last possibility/i);
assert.match(workflow, /rule-only\s+global module/i);
assert.match(workflow, /tun-excluded-routes/i);
assert.match(workflow, /DOMAIN-SUFFIX,cn,DIRECT[\s\S]*do not create a kernel route/i);
assert.match(workflow, /ipv6=false[\s\S]*prefer-ipv6=false/i);
assert.match(workflow, /at least three comparable/i);
assert.match(workflow, /single timeout, reconnect/i);
assert.match(workflow, /test that may\s+disconnect the conversation is invalid/i);
assert.match(workflow, /network-unverified/i);
assert.match(workflow, /keep the parent task intact/i);
assert.match(workflow, /stale update source|file-backed update source/i);
assert.match(workflow, /block-quic=all-proxy/i);
assert.match(workflow, /same cold-start request/i);
assert.match(templateIndex, /network is the last thing to suspect/i);
assert.match(templateIndex, /active\s+conversation must remain connected/i);
assert.match(rule, /Network is the last hypothesis/i);
assert.match(rule, /Mihomo accepts\s+`yaml`, `text`, and `mrs`[\s\S]*defaults to `yaml`/i);
assert.match(rule, /format: mrs/i);
assert.match(rule, /file must have a payload field/i);
assert.match(rule, /payload` field in Mihomo's provider[\s\S]*type: inline/i);
assert.match(rule, /host configuration file[\s\S]*ConfigMap[\s\S]*chart\/operator/i);
assert.match(rule, /ConfigMap update alone[\s\S]*live merged config/i);
assert.match(rule, /current conversation must stay alive/i);
assert.match(rule, /test that can disconnect it is not a valid test/i);
assert.match(rule, /task must remain the same task/i);
assert.match(rule, /persistent, reproducible failure/i);
assert.match(rule, /fake-ip-filter.*wildcard|wildcard.*fake-ip-filter/i);
assert.match(rule, /credentials belong to the user's existing credential authority/i);
assert.match(rule, /upstream_route_eligibility/i);
assert.match(rule, /country (?:name|label)/i);
assert.match(rule, /control-plane/i);
assert.match(rule, /standalone network task/i);
assert.match(rule, /never keep changing[\s\S]*conversation is disconnected/i);
assert.match(rule, /Policy plane and subscription data plane/i);
assert.match(rule, /subscription data plane/i);
assert.match(rule, /not decoupled/i);
assert.match(rule, /fail closed[\s\S]*identity-sensitive class/i);
assert.match(rule, /ipv6=false/i);
assert.match(rule, /dns-direct-system=true/i);
assert.match(rule, /dns-direct-fallback-proxy=false/i);
assert.match(rule, /rule-engine action[\s\S]*physical-interface bypass/i);
assert.match(rule, /physical-bypass-unverified/i);
assert.match(rule, /iOS\/Shadowrocket policy-module boundary/i);
assert.match(rule, /tun-excluded-routes/i);
assert.match(rule, /static\/AI node is a real chain target/i);
assert.match(rule, /prefer-ipv6=false/i);
assert.match(rule, /stale source|update-source drift/i);
assert.match(rule, /block-quic=all-proxy/i);
assert.match(eligibilityCase, /same-condition A\/B/i);
assert.match(eligibilityCase, /does not prove[\s\S]*permanent country/i);
assert.match(incidentTemplate, /Parent task and current phase/i);
assert.match(incidentTemplate, /Exact resume point/i);
assert.match(incidentTemplate, /Known-good control-plane baseline/i);
assert.match(incidentTemplate, /Why network was considered/i);
assert.match(incidentTemplate, /Conversation-safe test/i);
assert.match(externalWorkflow, /bounded substep/i);
assert.match(externalWorkflow, /caller continuity/i);
assert.match(externalWorkflow, /Never reload Mihomo\/Clash/i);
assert.match(externalWorkflow, /restore the exact pre-change state/i);
assert.match(externalWorkflow, /network as the last hypothesis/i);
assert.match(externalWorkflow, /network test\s+that can disconnect it is invalid/i);
assert.match(externalWorkflow, /independent\s+control channel/i);
assert.match(aiTemplate, /persistent\.oaistatic\.com/);
assert.match(aiTemplate, /openspeech\.bytedance\.com/);
assert.match(aiTemplate, /no real airport\/front candidate found/);
assert.match(aiTemplate, /policy is independent of the subscription data/i);
assert.match(aiTemplate, /proxies: \[RESIDENTIAL_NAME\]/);
assert.match(aiTemplate, /proxies: \[GENERAL_NAME\]/);
assert.doesNotMatch(aiTemplate, /proxies: \[RESIDENTIAL_NAME, FRONT_GROUP\]/);
assert.doesNotMatch(aiTemplate, /proxies: \[GENERAL_NAME, FRONT_GROUP\]/);
assert.match(aiTemplate, /RESIDENTIAL_GENERAL_GROUP/);
assert.match(aiTemplate, /DOMAIN-KEYWORD,openai/);
assert.match(aiTemplate, /DOMAIN-SUFFIX,muse\.ai/);
assert.match(aiTemplate, /GEOSITE,google/);
assert.match(aiTemplate, /GEOSITE,cn,DIRECT/);
assert.match(dnsTemplate, /entry !== "\*"/);
assert.match(mobileTemplate, /VPN CONNECTED/);
assert.match(mobileTemplate, /tun0/);
assert.match(mobileTemplate, /subscription\/provider list and the routing policy as separate/i);
assert.match(mobileTemplate, /default\.conf/);
assert.match(mobileTemplate, /dns-direct-system=true/);
assert.match(mobileTemplate, /dns-direct-fallback-proxy=false/);
assert.match(mobileTemplate, /one-profile-only attachment[\s\S]*not[\s\S]*decoupled/i);
assert.match(mobileTemplate, /Rule action[\s\S]*System capture[\s\S]*Physical bypass[\s\S]*Upstream egress/i);
assert.match(mobileTemplate, /`DIRECT` proves only the first field/i);
assert.match(mobileTemplate, /physical-bypass-unverified/i);
assert.match(mobileTemplate, /global policy\s+layer/i);
assert.match(mobileTemplate, /tun-excluded-routes/i);
assert.match(mobileTemplate, /virtual AI nodes/i);
assert.match(mobileTemplate, /file-backed update source/i);
assert.match(mobileTemplate, /block-quic=all-proxy/i);
assert.match(incidentTemplate, /Tunnel-exclusion mechanism/i);
assert.match(incidentTemplate, /Policy module versus subscription data/i);
assert.match(incidentTemplate, /Physical-interface control and bypass proof/i);
assert.match(incidentTemplate, /Rule action versus capture path/i);
assert.match(incidentTemplate, /VPN-off\/direct-control versus VPN-on path/i);
assert.match(incidentTemplate, /Physical-interface bypass proof/i);
assert.match(incidentTemplate, /File-backed update-source drift/i);
assert.match(incidentTemplate, /Proxy transport control and readback/i);
assert.match(workrulesReadme, /Live network diagnosis and configuration remain owned/i);
assert.match(workrulesReadme, /does not copy network policy[\s\S]*bind a subscription/i);
assert.match(workrulesReadme, /four separate observations[\s\S]*physical-interface bypass/i);
assert.match(workrulesMap, /network-operations\.md` \+ `network-troubleshooting\.md/);
assert.match(workrulesMap, /redacted network incident/i);
assert.match(workrulesMap, /no subscription, node,[\s\S]*static-exit identity/i);
assert.match(workrulesMap, /rule action[\s\S]*physical\s+interface[\s\S]*upstream egress/i);
assert.match(systemMap, /Network policy, subscription data, and runtime proof/i);
assert.match(systemMap, /final merged client configuration[\s\S]*fresh redacted egress observation/i);
assert.match(systemMap, /fails closed[\s\S]*does not fall back/i);
assert.match(systemMap, /`DIRECT` rule match[\s\S]*physical-interface bypass/i);
assert.match(lessons, /A mobile DIRECT match is not physical-bypass proof/i);
assert.match(lessons, /engine-direct \/ physical-bypass-unverified/i);
assert.match(lessons, /iOS always-on speed needs a policy module/i);
assert.match(lessons, /tun-excluded-routes/i);
assert.match(lessons, /proxy transport stall can masquerade as a policy failure/i);

assert.match(workflow, /Capture-path durability: the runtime is the state, not the file/i);
assert.match(workflow, /Global mode, resolver self-loop, and inert rules/i);
assert.match(workflow, /Local fault budget: log level, fallback resolver, concurrency/i);
assert.match(workflow, /AI access: challenge, eligibility, and the resolver leg/i);
assert.match(workflow, /five\s+things must agree/i);
assert.match(workflow, /Distinguish a shell from a working path/i);
assert.match(workflow, /counters are not evidence/i);
assert.match(workflow, /a settings echo is not a repair/i);
assert.match(workflow, /resolver fails for every name[\s\S]*direct egress delay test still passes/i);
assert.match(workflow, /in-memory change\s+is not persistence/i);
assert.match(workflow, /mitigation header/i);
assert.match(workflow, /resolver path for exactly the domains under test/i);

assert.match(rule, /TUN runtime durability and the config\/runtime divergence/i);
assert.match(rule, /All runtime indicators must agree/i);
assert.match(rule, /is a shell/i);
assert.match(rule, /Two observations are not failure evidence/i);
assert.match(rule, /partial settings write may not be able to rebuild the capture path/i);
assert.match(rule, /Mode, rule inertness, and the resolver self-loop/i);
assert.match(rule, /Resolver upstream audit/i);
assert.match(rule, /Local fault budget: logging, resolvers, concurrency/i);
assert.match(rule, /Count by severity, not by message text/i);
assert.match(rule, /A measurement belongs to the environment it was taken in/i);
assert.match(rule, /bot-management challenge/i);

assert.match(tunTemplate, /All five indicators must agree/i);
assert.match(tunTemplate, /capture-shell/i);
assert.match(tunTemplate, /Two observations that are not failure evidence/i);
assert.match(tunTemplate, /partial settings write may be unable to rebuild the capture path/i);
assert.match(tunTemplate, /reload the whole merged configuration/i);
assert.match(tunTemplate, /settings echo/i);
assert.match(templateIndex, /tun-runtime-verification\.md/);
assert.ok(
  route.nodes.find(({ id }) => id === 'network-troubleshooting').read
    .some(({ target }) => target === 'devrules/templates/network/tun-runtime-verification.md'),
  'the routing domain must load the capture-path template conditionally',
);

const networkFixture = {
  proxies: [{ name: 'airport-1', type: 'socks5' }],
  'proxy-groups': [],
  rules: ['MATCH,airport-1'],
};
const networkSandbox = { CHANGE_ME_PORT: 8080, CHANGE_ME_GENERAL_PORT: 8081 };
vm.runInNewContext(`${aiTemplate}\nthis.__networkMain = main;`, networkSandbox);
const mergedFixture = networkSandbox.__networkMain(networkFixture);
const frontFixture = mergedFixture['proxy-groups'].find(({ name }) => name === 'AI_FRONT_PROXY_GROUP');
const residentialFixture = mergedFixture['proxy-groups'].find(({ name }) => name === 'RESIDENTIAL_AI_GROUP');
const generalFixture = mergedFixture['proxy-groups'].find(({ name }) => name === 'RESIDENTIAL_GENERAL_GROUP');
assert.deepEqual(Array.from(frontFixture.proxies), ['airport-1']);
assert.deepEqual(Array.from(residentialFixture.proxies), ['RESIDENTIAL_AI_EGRESS']);
assert.deepEqual(Array.from(generalFixture.proxies), ['RESIDENTIAL_GENERAL_EGRESS']);
const domesticRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'DOMAIN,openspeech.bytedance.com,DIRECT');
const aiRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'DOMAIN-SUFFIX,openai.com,RESIDENTIAL_AI_GROUP');
const generalAiRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'DOMAIN-SUFFIX,claude.ai,RESIDENTIAL_GENERAL_GROUP');
const museRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'DOMAIN-SUFFIX,muse.ai,RESIDENTIAL_GENERAL_GROUP');
const generalIpRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'DOMAIN-SUFFIX,ipinfo.io,RESIDENTIAL_GENERAL_GROUP');
const generalGoogleRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'AND,((NETWORK,TCP),(GEOSITE,google)),RESIDENTIAL_GENERAL_GROUP');
const fallbackRuleIndex = mergedFixture.rules.findIndex((entry) => entry === 'MATCH,airport-1');
const aiUdpGuardIndex = mergedFixture.rules.findIndex((entry) => entry === 'AND,((NETWORK,UDP),(DOMAIN-SUFFIX,openai.com)),REJECT');
const generalUdpGuardIndex = mergedFixture.rules.findIndex((entry) => entry === 'AND,((NETWORK,UDP),(DOMAIN-SUFFIX,claude.ai)),REJECT');
assert.ok(domesticRuleIndex >= 0 && aiRuleIndex >= 0 && domesticRuleIndex < aiRuleIndex);
assert.ok(aiRuleIndex < generalAiRuleIndex && generalAiRuleIndex < generalIpRuleIndex);
assert.ok(museRuleIndex >= 0 && museRuleIndex < generalIpRuleIndex);
assert.ok(generalGoogleRuleIndex >= 0);
assert.ok(aiUdpGuardIndex >= 0 && aiUdpGuardIndex < aiRuleIndex);
assert.ok(generalUdpGuardIndex >= 0 && generalUdpGuardIndex < generalAiRuleIndex);
assert.ok(generalAiRuleIndex < fallbackRuleIndex);
assert.doesNotMatch(mergedFixture.rules.join('\n'), /NETWORK,UDP\),\(DOMAIN-SUFFIX,google\.com\)\),REJECT/);
assert.equal(mergedFixture.proxies.find(({ name }) => name === 'RESIDENTIAL_AI_EGRESS').port, 8080);
assert.equal(mergedFixture.proxies.find(({ name }) => name === 'RESIDENTIAL_GENERAL_EGRESS').port, 8081);

const udpCapableTemplate = aiTemplate.replace(
  'name: GENERAL_NAME,\n    type: "http",',
  'name: GENERAL_NAME,\n    type: "socks5",\n    udp: true,'
);
assert.notEqual(udpCapableTemplate, aiTemplate);
const udpSandbox = { CHANGE_ME_PORT: 8080, CHANGE_ME_GENERAL_PORT: 8081 };
vm.runInNewContext(`${udpCapableTemplate}\nthis.__networkMain = main;`, udpSandbox);
const udpRules = udpSandbox.__networkMain({
  proxies: [{ name: 'airport-1', type: 'socks5' }],
  'proxy-groups': [],
  rules: ['MATCH,airport-1'],
}).rules;
assert.ok(udpRules.includes('DOMAIN-SUFFIX,claude.ai,RESIDENTIAL_GENERAL_GROUP'));
assert.ok(!udpRules.includes('AND,((NETWORK,UDP),(DOMAIN-SUFFIX,claude.ai)),REJECT'));
assert.ok(udpRules.includes('AND,((NETWORK,UDP),(DOMAIN-SUFFIX,openai.com)),REJECT'));
assert.match(rule, /TCP and UDP separately/);
assert.match(workflow, /fresh browser QUIC\/UDP connection/);
assert.match(rule, /`dns-hijack` captures only DNS packets that enter the TUN/);
assert.match(workflow, /OS DNS bypassing the TUN/);
assert.match(workflow, /do not pin the OS resolver/);
assert.match(workflow, /Rejected repairs/);
assert.match(rule, /Do not pin the OS resolver/);
assert.match(lessons, /One blocked service hangs because OS DNS bypasses the TUN/);
assert.match(lessons, /Pinning the OS resolver/);
assert.doesNotMatch(workflow, /disable the client's automatic system-DNS toggle/);
assert.doesNotMatch(rule, /disable client-managed system-DNS toggling/);

assert.ok(route.signals.promptPatterns.some((pattern) => /Antigravity/.test(pattern) && /location/.test(pattern)));
const networkNode = route.nodes.find(({ id }) => id === 'network-troubleshooting');
assert.ok(networkNode.outputs.some((output) => /control-plane preservation/i.test(output)));
assert.ok(networkNode.verification.some((check) => /incidental global network mutation/i.test(check)));
assert.ok(networkNode.outputs.some((output) => /network-last-resort/i.test(output)));
assert.ok(networkNode.verification.some((check) => /single transient failure/i.test(check)));

console.log('network troubleshooting selftest: PASS');
