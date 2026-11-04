#!/usr/bin/env node
// Lessons absorbed from the 2026-09-28 conversation retrospective must stay in
// their canonical owners. Each case names the recurring failure it prevents.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8').replace(/\s+/g, ' ');

const cases = [
  ['workflows/code-change.md', 'installed instance, not the build artifact', [
    /## User-Visible Delivery/,
    /closest proof is the user's running instance/,
    /declared release and test-run modes/,
    /Stop only the exact old instance of the same variant/,
    /do not present source code as the result/,
    /will not see the change yet/,
  ]],
  ['workflows/code-change.md', 'whole reported class, bounded runs and quiet watchers', [
    /one instance of an explicit class is current evidence for that class/,
    /interactive programs during verification only with a time bound/,
    /notify on new errors or state changes/,
  ]],
  ['rules/design-agent-rules.md', 'stated constraints and reference fidelity', [
    /## Stated-Constraint Ledger/,
    /including ones from earlier turns/,
    /Change only the attributes the user named/,
    /never self-declare a reference replication as passed/,
    /readiness claim requires a fresh runtime capture/,
  ]],
  ['rules/design-agent-rules.md', 'minimal surfaces and one entry point', [
    /## Minimal Product Surfaces/,
    /no explanatory or meta copy/,
    /no wrapper card/,
    /each capability keeps one entry point/,
    /preview is built on a capture of the current UI/,
  ]],
  ['rules/design-agent-rules.md', 'point-of-use access and stable identity', [
    /## Operating-System Access And App Identity/,
    /only from the user action that needs them/,
    /stable signing identity/,
    /never read the release build's keychain items/,
    /device-specific adjustment is not a fix/,
  ]],
  ['rules/first-principles-development.md', 'evidence for absence, capability and rule claims', [
    /### Absence, capability, and rule claims/,
    /standard recovery step once/,
    /version actually installed/,
    /quote its current text and path/,
    /do not persist device-specific absolute paths/,
  ]],
  ['rules/goal-first-autonomous-continuation/blocking-authority.md', 'proportionate handoff', [
    /### Proportionate handoff/,
    /trivial UI action/,
    /fresh MFA, passkey, or credential prompt/,
    /failed twice for different reasons/,
    /still fetched, not requested/,
  ]],
  ['rules/delivery-validation-lanes.md', 'real host proof for automation', [
    /simulated handler invocation proves handler logic only/,
    /real host invocation of the installed version/,
  ]],
  ['workflows/ios-simulator-authentication-state.md', 'internal-testing paid capability on devices', [
    /internal-testing channel/,
    /TestFlight internal testers/,
    /never a production entitlement/,
  ]],
  ['workflows/pr-lifecycle.md', 'host task PR attachments after merge', [
    /Host task PR attachment/,
    /stale attachment makes the user think the PR is still open/,
  ]],
  ['workflows/android-emulator-handoff.md', 'internal-testing paid capability on devices', [
    /internal-testing channel/,
    /Keep Production and public\/external distribution fail-closed/,
  ]],
];

let failures = 0;
for (const [file, lesson, patterns] of cases) {
  const text = read(file);
  const missing = patterns.filter((pattern) => !pattern.test(text));
  if (missing.length) {
    failures += 1;
    console.error(`not ok - ${file}: ${lesson}\n  missing: ${missing.map(String).join(', ')}`);
  } else {
    console.log(`ok - ${file}: ${lesson}`);
  }
}
assert.equal(failures, 0, `${failures} absorbed lesson(s) are missing from their owners`);
