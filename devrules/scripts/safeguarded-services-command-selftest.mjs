#!/usr/bin/env node
import assert from 'node:assert/strict';

import { runSafeguardedServicesCli } from './devrules-lib/safeguarded-services-command.mjs';

async function invoke(argv, result) {
  let stdout = '';
  let stderr = '';
  const execution = await runSafeguardedServicesCli(argv, {
    stdout(value) { stdout += value; },
    stderr(value) { stderr += value; },
  }, {
    inspectOutputImpl(value, context) {
      const unsafe = context.taint === 'secret' || /(?:Authorization|Set-Cookie):/i.test(value);
      return {
        status: unsafe ? 'quarantined' : 'pass',
        decision: unsafe ? 'block' : 'allow',
        receipt: {
          schemaVersion: 1,
          recordType: 'devrules-safeguard-receipt',
          policyIds: unsafe ? ['secret-output.source-to-visible-sink'] : [],
          reasonCodes: unsafe ? [context.taint === 'secret' ? 'secret-tainted-output' : 'secret-pattern-in-output'] : [],
        },
      };
    },
    receiptValidatorImpl() { return true; },
    spawnSyncImpl(command, args, options) {
      assert.equal(command, process.execPath);
      assert.equal(args[1], 'services');
      assert.equal(options.stdio[0], 'inherit');
      assert.equal(options.stdio[1], 'pipe');
      assert.equal(options.stdio[2], 'pipe');
      return result;
    },
  });
  return { execution, stdout, stderr };
}

async function main() {
  const synthetic = ['synthetic-', 'credential-', 'material'].join('');
  const credential = await invoke([
    'credential', 'exec', '--profile', 'fixture', '--apply', '--', 'fixture-command',
  ], {
    status: 0,
    signal: null,
    stdout: `Authorization: Bearer ${synthetic}\nchild completed\n`,
    stderr: '',
  });
  assert.equal(credential.execution.exitCode, 0);
  const credentialResult = JSON.parse(credential.stdout);
  assert.equal(credentialResult.status, 'executed-output-quarantined');
  assert.equal(credentialResult.outputDisposition, 'quarantined');
  assert.equal(credentialResult.commandClass, 'credential-exec');
  assert.equal(credential.stdout.includes(synthetic), false);
  assert.equal(credential.stdout.includes('fixture'), false);
  assert.equal(credential.stderr, '');
  assert.equal(Object.prototype.hasOwnProperty.call(credentialResult, 'arguments'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(credentialResult, 'command'), false);

  const quietCredential = await invoke(['credential', 'exec', '--apply'], {
    status: 0, signal: null, stdout: '', stderr: '',
  });
  assert.equal(JSON.parse(quietCredential.stdout).status, 'executed');
  assert.equal(JSON.parse(quietCredential.stdout).outputDisposition, 'none');

  const plannedCredential = await invoke(['credential', 'exec', '--profile', 'fixture'], {
    status: 0, signal: null, stdout: '{"action":"planned"}\n', stderr: '',
  });
  assert.equal(plannedCredential.stdout, '{"action":"planned"}\n');

  const ordinary = await invoke(['validate', '--json'], {
    status: 0, signal: null, stdout: '{"status":"pass"}\n', stderr: '',
  });
  assert.equal(ordinary.execution.exitCode, 0);
  assert.equal(ordinary.stdout, '{"status":"pass"}\n');

  const unsafeOrdinary = await invoke(['inspect'], {
    status: 0, signal: null, stdout: `Set-Cookie: session=${synthetic}\n`, stderr: '',
  });
  assert.equal(unsafeOrdinary.execution.exitCode, 78);
  assert.equal(JSON.parse(unsafeOrdinary.stdout).status, 'output-quarantined');
  assert.equal(unsafeOrdinary.stdout.includes(synthetic), false);

  const overflow = await invoke(['credential', 'exec', '--apply'], {
    status: null,
    signal: null,
    stdout: synthetic,
    stderr: synthetic,
    error: Object.assign(new Error('buffer overflow'), { code: 'ENOBUFS' }),
  });
  assert.equal(overflow.execution.exitCode, 78);
  assert.equal(JSON.parse(overflow.stdout).status, 'output-limit-exceeded');
  assert.equal(overflow.stdout.includes(synthetic), false);

  console.log('Safeguarded services command selftest passed');
}

main();
