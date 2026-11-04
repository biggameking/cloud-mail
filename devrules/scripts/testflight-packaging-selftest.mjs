#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const templatePath = path.join(scriptDirectory, '..', 'templates', 'ops', 'testflight-packaging.md');
const appleLaunchPath = path.join(scriptDirectory, '..', 'workflows', 'apple-app-store-launch.md');
const appleAutomationPath = path.join(scriptDirectory, '..', 'workflows', 'apple-developer-api-automation.md');
const template = await fs.readFile(templatePath, 'utf8');
const appleLaunch = await fs.readFile(appleLaunchPath, 'utf8');
const appleAutomation = await fs.readFile(appleAutomationPath, 'utf8');
const testFlightControl = await fs.readFile(
  path.join(scriptDirectory, '..', 'workflows', 'apple-testflight-release-control.md'),
  'utf8',
);

assert.match(template, /exact final signed artifact that\s+will be uploaded/);
assert.match(template, /CODE_SIGNING_ALLOWED=NO/);
assert.match(template, /Never weaken the distribution validator to let an unsigned archive pass/);
assert.match(template, /Export the signed IPA locally, validate it,\s+hash it, and upload that exact artifact/);
assert.match(template, /Read effective entitlements from the final signed app inside the IPA/);
assert.match(template, /Record the validated IPA's SHA-256/);
assert.match(template, /retrieve the submitted crash log\s+from App Store Connect/);
assert.match(template, /Require an approved App Store Connect API key for routine upload automation/);
assert.match(template, /Upload the exact validated IPA through Transporter/);
assert.match(template, /API 403[\s\S]*`BLOCKED_BY_API_PERMISSION`[\s\S]*do not silently use a broader browser identity/);
assert.match(template, /existing verified default internal group[\s\S]*Do not ask for separate approval/);
assert.match(template, /sole\s+accepted tester returned by the stable internal-group readback[\s\S]*do not ask the user to repeat or\s+reconfirm it/);
assert.match(template, /Do not assign a build to an\s+external group[\s\S]*without an explicit request for external\s+TestFlight testing/);
assert.match(template, /reuse the existing verified[\s\S]*assign the build[\s\S]*without requesting another approval/);
assert.match(template, /First-time internal-group creation[\s\S]*notification-setting change require separate explicit\s+approval/);
assert.match(appleLaunch, /default to the verified internal lane[\s\S]*first-time internal-group creation[\s\S]*external-group assignment/);
assert.match(appleAutomation, /## TestFlight Distribution Defaults/);
assert.match(appleAutomation, /Creating the first internal group[\s\S]*notification setting remains a separate\s+explicitly approved action/);
assert.match(appleAutomation, /sole accepted tester returned by that group's provider readback[\s\S]*without another\s+approval prompt/);
assert.match(appleAutomation, /External TestFlight is never implied[\s\S]*explicit request for external TestFlight\s+testing/);
assert.match(testFlightControl, /## Internal Distribution Completion Contract/);
assert.match(testFlightControl, /one bounded provider resend[\s\S]*read it back again/);
assert.match(appleAutomation, /### Coordinator handoff and invitation repair/);
assert.match(appleAutomation, /project-scoped group\/member\/invitation repair/);
assert.match(template, /internal distribution result is incomplete until the readback covers/);
assert.match(template, /Physical-device verification is intentionally downstream of internal\s+distribution/);
assert.match(appleLaunch, /Real-device acceptance follows successful internal TestFlight distribution[\s\S]*does not\s+block implementation/);
assert.match(template, /execution leaf of `apple-testflight-release-control\.md`/);
assert.match(template, /Apple\s+Launch does not approve or coordinate ordinary TestFlight iteration/);
assert.match(template, /product's first Internal Build, require current Beta Entry evidence/);
assert.match(testFlightControl, /sole coordinator from an accepted Beta Entry Gate[\s\S]*Build 1\.\.N iteration/);
assert.match(testFlightControl, /builds, archives,[\s\S]*has a demo/);
assert.match(appleLaunch, /Do not use this workflow for early product implementation[\s\S]*ordinary Build 1\.\.N beta iteration/);

process.stdout.write('TestFlight packaging selftest: PASS\n');
