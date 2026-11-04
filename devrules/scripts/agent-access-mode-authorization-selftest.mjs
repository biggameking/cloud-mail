#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFile(path.join(templateRoot, relative), 'utf8');

const [
  entry,
  rule,
  registryRule,
  registryReadme,
  services,
  appleAutomation,
  apple,
  revenueCat,
  revenueCatCredentials,
  validation,
  accountValidation,
  serviceSchema,
  globalInstaller,
  hooksText,
  decisions,
] = await Promise.all([
  read('always-readme.md'),
  read('rules/agent-access-mode-authorization.md'),
  read('rules/developer-service-registry-governance.md'),
  read('registry/developer-account-records/README.md'),
  read('workflows/developer-service-configuration-governance.md'),
  read('workflows/apple-developer-api-automation.md'),
  read('workflows/apple-app-store-launch.md'),
  read('workflows/revenuecat-integration.md'),
  read('templates/commerce/revenuecat-credentials.md'),
  read('scripts/devrules-lib/developer-services-validation.mjs'),
  read('scripts/devrules-lib/developer-services-account-validation.mjs'),
  read('templates/ops/schemas/developer-service-account.schema.json'),
  Promise.all([
    read('scripts/global-devrules.mjs'),
    read('scripts/global-devrules-core.mjs'),
    read('scripts/devrules-lib/global-managed-entry.mjs'),
  ]).then((parts) => parts.join('\n')),
  read('hooks/hooks.json'),
  read('memory/decisions.md'),
]);

assert.match(rule, /^ownership: shared$/m);
assert.match(rule, /^governs: agent$/m);
assert.match(rule, /^activation: conditional$/m);
assert.match(rule, /^enforcement: hard$/m);
assert.match(rule, /full access[\s\S]*dangerous[\s\S]*danger-full-access[\s\S]*unrestricted/i);
assert.match(rule, /without asking the user to confirm[\s\S]*确认创建/i);
assert.match(rule, /creating the CloudKit Development Schema is auto-authorized/i);
assert.match(rule, /does not authorize deploying that schema to\s+Production/i);
assert.match(rule, /Production mutation[\s\S]*destructive[\s\S]*purchase[\s\S]*Keychain[\s\S]*scope/i);
assert.match(rule, /task-owned process control/);
assert.match(rule, /routine phase transitions,[\s\S]*quality-review decisions,[\s\S]*low-risk confirmations/i);
assert.match(rule, /## Technical Approval Mechanism/);
assert.match(rule, /invoke the approval mechanism directly[\s\S]*instead of first asking a textual question/i);
assert.match(rule, /continue the action automatically after the\s+host grants it/i);
assert.match(rule, /do not\s+blind-retry[\s\S]*approval loop/i);
assert.match(rule, /Separate a quality review from an authority approval/i);
assert.match(rule, /bounded read-only review to another Agent/i);
assert.match(rule, /do not wait for a person to acknowledge[\s\S]*routine intermediate output/i);
assert.match(rule, /ask for the exact decision\s+once/i);
assert.match(rule, /Do not poll,[\s\S]*repeat the request[\s\S]*duplicate approval loops/i);
assert.match(rule, /another user,[\s\S]*task,[\s\S]*Agent,[\s\S]*project,[\s\S]*process,[\s\S]*device/i);
assert.match(rule, /target, environment, cost, blast radius,[\s\S]*materially changes/i);

assert.match(entry, /agent-access-mode-authorization\.md/);
assert.match(rule, /bounded, non-production development, test, or sandbox external mutations/i);
assert.match(rule, /A quality review checks evidence against acceptance criteria/i);
assert.match(entry, /Internal role names never create external authority or required human review/i);
assert.match(entry, /Use available host approval directly for already-authorized routine work/i);
assert.match(rule, /Do not poll, repeat the request/i);
assert.match(rule, /## Material Product Choice[\s\S]*price\/payment[\s\S]*acceptance criteria/);
assert.match(rule, /without changing those criteria or the\s+authorized product scope/);
assert.match(registryRule, /do not request duplicate approval[\s\S]*non-production[\s\S]*Development\/test\/sandbox write/i);
assert.match(registryReadme, /without a duplicate question/i);
assert.match(services, /current task[\s\S]*pre-authorizes[\s\S]*non-production Development\/test\/sandbox writes/i);
assert.match(services, /do not ask for a duplicate confirmation/i);
assert.match(appleAutomation, /Browser use preserves all normal external-write,[\s\S]*credential,[\s\S]*legal,[\s\S]*financial/i);
assert.match(appleAutomation, /Browser use[\s\S]*not a\s+source of extra authority/i);
assert.match(apple, /CloudKit\s+Development Schema[\s\S]*without asking the user to reply `确认创建`/i);
assert.match(apple, /Never infer permission to register an App ID,[\s\S]*team-level capability,[\s\S]*Production/i);
assert.match(apple, /App ID registration and team-level capability changes require[\s\S]*exact action/i);
assert.match(apple, /Credential changes[\s\S]*Unrestricted mode[\s\S]*alone does not satisfy/i);
assert.match(revenueCat, /bounded Test Store,[\s\S]*needs no duplicate\s+question/i);
assert.match(revenueCatCredentials, /unrestricted access[\s\S]*alone is insufficient[\s\S]*without a duplicate\s+question/i);
assert.doesNotMatch(registryReadme, /Remote writes always require explicit approval/i);
assert.doesNotMatch(revenueCat, /Confirm external-mutation approval/i);
assert.doesNotMatch(revenueCatCredentials, /explicit approval[\s\S]{0,30}mandatory/i);
const validationText = `${validation}\n${accountValidation}`;
assert.match(validationText, /prohibit ambient authority and require resolved task authorization/i);
assert.doesNotMatch(validationText, /remote writes must require explicit approval/i);
assert.match(serviceSchema, /this field does not require a duplicate confirmation/i);
assert.match(globalInstaller, /full\/unrestricted\/dangerous\/danger-full-access[\s\S]*no-prompt mode[\s\S]*permissions inside the[\s\S]*current task as granted/i);
assert.match(globalInstaller, /invoke the host approval mechanism directly once[\s\S]*preliminary textual question[\s\S]*continue automatically after grant/i);
assert.match(decisions, /Unrestricted Agent access resolves routine execution permission/);
assert.match(decisions, /Agent-owned at every task size/i);
assert.match(decisions, /invoke it directly once without a preliminary\s+textual permission question/i);

const hooks = JSON.parse(hooksText);
for (const hookId of [
  'ios-account-data-model-gate',
  'developer-service-configuration-governance',
  'apple-developer-api-automation',
  'apple-app-store-launch',
]) {
  const hook = hooks.hooks.find((candidate) => candidate.id === hookId);
  assert(hook, `${hookId} hook must exist`);
  const accessRoute = hook.read.find(
    (route) => route.target === 'devrules/rules/agent-access-mode-authorization.md',
  );
  assert(accessRoute, `${hookId} must route unrestricted-mode authorization semantics`);
  assert.equal(accessRoute.activation, 'always', `${hookId} access route must always activate`);
}
const iosHook = hooks.hooks.find((candidate) => candidate.id === 'ios-account-data-model-gate');
assert(iosHook.promptPatterns.some((pattern) => pattern.includes('CloudKit')));

process.stdout.write('agent access mode authorization selftest: PASS\n');
