#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildRetrospectiveAgentSpec, retrospectiveAgentStatus } from './devrules-lib/retrospective-agent.mjs';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-registration-'));
const failures = [];
let checks = 0;
try {
  const launcher = path.join(temp, 'launcher.mjs');
  await fs.writeFile(launcher, '// synthetic launcher; never executed\n');
  const options = {
    platform: 'win32', homeDir: temp, configRoot: path.join(temp, 'config'),
    dataRoot: path.join(temp, 'data'), launcherPath: launcher, nodePath: process.execPath,
  };
  const spec = buildRetrospectiveAgentSpec(options);
  for (const [file, content] of [
    [spec.policyPath, JSON.stringify(spec.policy)],
    [spec.wrapper, spec.wrapperContent], [spec.taskXmlPath, spec.taskXmlContent],
  ]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  const original = spec.taskXmlContent;
  const triggers = [...original.matchAll(/<CalendarTrigger>([\s\S]*?)<\/CalendarTrigger>/gu)].map(match => match[0]);
  assert.equal(triggers.length, 2);
  // Real `schtasks /Query /XML` exports omit default-true <Enabled> elements,
  // re-indent the payload, and surround the managed triggers, settings, and
  // action with principal/identity detail the generated definition never had.
  const schtasksExportShape = (xml) => xml
    .replaceAll('<Enabled>true</Enabled>', '')
    .replace('<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
      '<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n  <RegistrationInfo>\n    <URI>\\devrules-retrospective</URI>\n  </RegistrationInfo>\n  <Principals>\n    <Principal id="Author">\n      <UserId>S-1-5-21-323130391-4138748464-2742077042-1002</UserId>\n      <LogonType>InteractiveToken</LogonType>\n    </Principal>\n  </Principals>')
    .replace('<Settings>', '<Settings>\n    <IdleSettings>\n      <StopOnIdleEnd>true</StopOnIdleEnd>\n      <RestartOnIdle>false</RestartOnIdle>\n    </IdleSettings>\n    <UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>')
    .replaceAll('><', '>\n  <');
  const cases = [
    ['current', original, true],
    ['formatting', original.replaceAll('><', '>\n  <'), true],
    ['UTF-16 query text', [...original].join('\0'), true],
    ['trigger order', original.replace(triggers.join('\n'), [...triggers].reverse().join('\n')), true],
    ['schtasks export omits default Enabled elements', schtasksExportShape(original), true],
    ['daily time drift', original.replace('T03:30:00', 'T04:31:00'), false],
    ['weekly time drift', original.replace('T09:00:00', 'T11:17:00'), false],
    ['deferred start date', original.replace('2000-01-03T03', '2099-01-03T03'), false],
    ['daily recurrence', original.replace('<DaysInterval>1', '<DaysInterval>2'), false],
    ['weekly recurrence', original.replace('<WeeksInterval>1', '<WeeksInterval>2'), false],
    ['wrong weekday', original.replace('<Monday/>', '<Tuesday/>'), false],
    ['extra weekday', original.replace('<Monday/>', '<Monday/><Tuesday/>'), false],
    ['disabled trigger', original.replace('<Enabled>true', '<Enabled>false'), false],
    ['missing daily trigger', original.replace(triggers[0], ''), false],
    ['duplicate weekly trigger', original.replace('</Triggers>', `${triggers[1]}</Triggers>`), false],
    ['duplicate time field', original.replace('<StartBoundary>', '<StartBoundary>2000-01-03T03:30:00</StartBoundary><StartBoundary>'), false],
    ['commented daily trigger', original.replace(triggers[0], `<!--${triggers[0]}-->`), false],
    ['wrong executable', original.replace('<Command>powershell.exe', '<Command>other.exe'), false],
    ['changed arguments', original.replace('-NonInteractive', '-Interactive'), false],
    ['disabled task', original.replace('<Enabled>true</Enabled><Hidden>', '<Enabled>false</Enabled><Hidden>'), false],
    ['parallel instances', original.replace('IgnoreNew', 'Parallel'), false],
    ['changed power policy', original.replace('<DisallowStartIfOnBatteries>false', '<DisallowStartIfOnBatteries>true'), false],
    ['extra execution action', original.replace('</Actions>', '<Exec><Command>other.exe</Command><Arguments>extra</Arguments></Exec></Actions>'), false],
    ['extra boot trigger', original.replace('</Triggers>', '<BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>'), false],
    ['extra COM action', original.replace('</Actions>', '<ComHandler><ClassId>synthetic-class</ClassId></ComHandler></Actions>'), false],
    ['schtasks export with explicit disabled task', schtasksExportShape(original).replace('</Settings>', '  <Enabled>false</Enabled>\n  </Settings>'), false],
    ['schtasks export with explicitly disabled daily trigger', schtasksExportShape(original).replace('</ScheduleByDay>', '</ScheduleByDay>\n    <Enabled>false</Enabled>'), false],
  ];
  for (const [name, registeredXml, expected] of cases) {
    checks += 1;
    try {
      const calls = [];
      const status = await retrospectiveAgentStatus({
        ...options,
        launcherProbe: async () => ({ ok: true, stdout: 'devrules retrospective scheduled-tick', stderr: '' }),
        runCapture: async (command, args) => {
          calls.push({ command, args });
          return { ok: true, stdout: registeredXml, stderr: '' };
        },
      });
      assert.equal(status.configurationCurrent, true);
      assert.equal(status.registrationCurrent, expected);
      assert.equal(status.healthy, expected);
      assert.deepEqual(calls, [{ command: 'schtasks.exe', args: ['/Query', '/TN', spec.taskName, '/XML'] }]);
      assert.equal(await fs.readFile(spec.taskXmlPath, 'utf8'), original);
    } catch (error) {
      failures.push(name);
      process.stderr.write(`FAIL ${name}: ${error.message}\n`);
    }
  }
  if (process.platform === 'win32') {
    for (const [name, exitCode] of [['stderr success', 0], ['stderr failure', 7]]) {
      checks += 1;
      try {
        await fs.writeFile(launcher, `process.stderr.write('native stderr\\n'); process.exit(${exitCode});\n`);
        const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', spec.wrapper], {
          encoding: 'utf8', windowsHide: true,
        });
        assert.equal(run.status, exitCode, run.stderr);
        assert.match((await fs.readFile(spec.logPath)).toString('utf16le'), /native stderr/u);
      } catch (error) {
        failures.push(name);
        process.stderr.write(`FAIL ${name}: ${error.message}\n`);
      }
    }
  }
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
const macTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-mac-registration-'));
try {
  const launcher = path.join(macTemp, 'launcher.mjs');
  await fs.writeFile(launcher, '// synthetic launcher; never executed\n');
  const options = {
    platform: 'darwin', homeDir: macTemp, configRoot: path.join(macTemp, 'config'),
    dataRoot: path.join(macTemp, 'data'), launcherPath: launcher, nodePath: process.execPath,
  };
  const spec = buildRetrospectiveAgentSpec(options);
  for (const [file, content] of [
    [spec.policyPath, JSON.stringify(spec.policy)], [spec.wrapper, spec.wrapperContent], [spec.plist, spec.plistContent],
  ]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  const daily = 'descriptor = {\n "Minute" => 30\n "Hour" => 3\n}';
  const weekly = 'descriptor = {\n "Minute" => 0\n "Hour" => 9\n "Weekday" => 1\n}';
  const original = `arguments = {\n /bin/bash\n ${spec.wrapper}\n}\nevent triggers = {\n daily = {\n ${daily}\n }\n weekly = {\n ${weekly}\n }\n}\n`;
  const cases = [
    ['mac current', original, true],
    ['mac trigger order', original.replace(daily, '__DAILY__').replace(weekly, daily).replace('__DAILY__', weekly), true],
    ['mac whitespace', original.replaceAll(' => ', '   =>   '), true],
    ['mac equals fields', original.replaceAll(' => ', ' = '), true],
    ['mac crossed minutes', original.replace('"Minute" => 30', '"Minute" => 0').replace('"Hour" => 9', '"Minute" => 30\n "Hour" => 9').replace('"Minute" => 0\n "Minute" => 30', '"Minute" => 30'), false],
    ['mac crossed weekdays', original.replace(daily, `${daily.slice(0, -1)} "Weekday" => 1\n}`).replace(weekly, weekly.replace(' "Weekday" => 1\n', '')), false],
    ['mac missing daily', original.replace(daily, ''), false],
    ['mac extra trigger', `${original}\n${daily}\n`, false],
    ['mac duplicate minute', original.replace('"Minute" => 30', '"Minute" => 30\n "Minute" => 0'), false],
    ['mac extra calendar constraint', original.replace('"Minute" => 30', '"Day" => 15\n "Minute" => 30'), false],
    ['mac wrong weekday', original.replace('"Weekday" => 1', '"Weekday" => 2'), false],
    ['mac missing minute', original.replace(' "Minute" => 0\n', ''), false],
    ['mac decimal minute', original.replace('"Minute" => 30', '"Minute" => 30.5'), false],
    ['mac negative minute', original.replace('"Minute" => 30', '"Minute" => -30'), false],
    ['mac unrelated time fields', original.replace(daily, '').concat('\nHour = 3\nMinute = 30\n'), false],
    ['mac nested descriptor', original.replace('"Minute" => 30', 'nested = { "Minute" => 30 }'), false],
    ['mac wrong executable', original.replace('/bin/bash', '/bin/zsh'), false],
    ['mac extra arguments', original.replace('/bin/bash', '/bin/bash\n -c'), false],
    ['mac wrapper prefix', original.replace(spec.wrapper, `${spec.wrapper}.other`), false],
    ['mac duplicate arguments', `${original}\narguments = {\n /bin/bash\n ${spec.wrapper}\n}\n`, false],
  ];
  for (const [name, output, expected] of cases) {
    checks += 1;
    try {
      const calls = [];
      const status = await retrospectiveAgentStatus({
        ...options,
        launcherProbe: async () => ({ ok: true, stdout: 'devrules retrospective scheduled-tick', stderr: '' }),
        runCapture: async (command, args) => { calls.push({ command, args }); return { ok: true, stdout: output, stderr: '' }; },
      });
      assert.equal(status.configurationCurrent, true);
      assert.equal(status.registrationCurrent, expected);
      assert.equal(status.healthy, expected);
      assert.deepEqual(calls, [{ command: 'launchctl', args: ['print', `gui/${process.getuid?.() ?? 0}/${spec.label}`] }]);
      assert.equal(await fs.readFile(spec.plist, 'utf8'), spec.plistContent);
    } catch (error) {
      failures.push(name);
      process.stderr.write(`FAIL ${name}: ${error.message}\n`);
    }
  }
} finally {
  await fs.rm(macTemp, { recursive: true, force: true });
}
if (failures.length) throw new Error(`${failures.length}/${checks} registration checks failed`);
process.stdout.write(`retrospective-agent-registration-selftest: PASS (${checks} checks)\n`);
