#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  clearCredentialEnvironment,
  executeCredentialProfile,
  inspectCredentialProfile,
  materializeCredentialEnvironment,
  resolveCredentialProfile,
  storeCredentialProfile,
} from './devrules-lib/developer-service-credentials.mjs';
import {
  accountRecord,
  credentialReference,
  FIXTURE_VALUE,
  PROFILE_ID,
  SOURCE_VARIABLE,
  TARGET_VARIABLE,
  testGitHubCliProfileAdapterContract,
  testAppleSecureArtifactAdapterContract,
  testKeychainAdapterContract,
  testUnifiedCli,
  testValidationBoundaries,
} from './devrules-lib/developer-service-credentials-selftest-support.mjs';
import { writeJson } from './devrules-lib/selftest-utils.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MAIN_CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function createFixture(root) {
  const accountsDir = path.join(root, 'accounts');
  const repo = path.join(root, 'project');
  await writeJson(path.join(accountsDir, 'cloudflare.json'), accountRecord());
  await fs.mkdir(repo, { recursive: true });
  await fs.writeFile(path.join(repo, '.gitignore'), '.env.local\n', 'utf8');
  await execFileAsync('git', ['init', '--quiet', repo]);
  return { accountsDir, repo };
}

function fakeBackend() {
  let present = false;
  return {
    kind: 'selftest-memory',
    canStore: true,
    async status() {
      return { state: present ? 'present' : 'absent' };
    },
    async storeInteractive() {
      const replaced = present;
      present = true;
      return { state: 'present', replaced };
    },
    async read() {
      if (!present) throw new Error('selftest credential absent');
      return FIXTURE_VALUE;
    },
  };
}

async function testCoreLifecycle(accountsDir, repo) {
  const resolved = await resolveCredentialProfile({ accountsDir, profileId: PROFILE_ID });
  const backend = fakeBackend();

  const planned = await storeCredentialProfile(resolved, { backend });
  assert.equal(planned.action, 'planned');
  assert.equal(JSON.stringify(planned).includes(FIXTURE_VALUE), false);
  assert.equal((await backend.status()).state, 'absent');

  let nonWritableStatusReads = 0;
  await assert.rejects(
    storeCredentialProfile(resolved, {
      backend: {
        kind: 'selftest-external',
        canStore: false,
        async status() {
          nonWritableStatusReads += 1;
          return { state: 'externally-managed' };
        },
      },
    }),
    /not writable through devrules/,
  );
  assert.equal(nonWritableStatusReads, 0);

  const stored = await storeCredentialProfile(resolved, { backend, apply: true });
  assert.equal(stored.action, 'stored');
  assert.equal((await inspectCredentialProfile(resolved, { backend })).state, 'present');
  await assert.rejects(
    executeCredentialProfile(resolved, [], { backend }),
    /requires a command after --/,
  );

  const marker = path.join(repo, 'exec-marker');
  const child = [
    process.execPath,
    '-e',
    [
      "const fs=require('node:fs');",
      `if(process.env.${TARGET_VARIABLE} !== '${FIXTURE_VALUE}') process.exit(17);`,
      `if(process.env.${SOURCE_VARIABLE} !== undefined) process.exit(20);`,
      "fs.writeFileSync(process.argv[1], 'injected');",
    ].join(''),
    marker,
  ];
  const executed = await executeCredentialProfile(resolved, child, {
    backend,
    apply: true,
    cwd: repo,
  });
  assert.equal(executed.status, 0);
  assert.equal(await fs.readFile(marker, 'utf8'), 'injected');
  await assert.rejects(
    executeCredentialProfile(resolved, child, {
      backend,
      apply: true,
      cwd: repo,
      inheritEnvironment: [SOURCE_VARIABLE],
    }),
    /protected source variable may not be inherited/,
  );

  if (process.platform === 'win32') {
    let reads = 0;
    await assert.rejects(
      materializeCredentialEnvironment(resolved, {
        backend: {
          kind: 'selftest-no-read',
          async read() {
            reads += 1;
            return FIXTURE_VALUE;
          },
        },
        repo,
        output: '.env.local',
        apply: true,
      }),
      /unsupported on Windows/,
    );
    assert.equal(reads, 0);
    return;
  }

  const plannedMaterialization = await materializeCredentialEnvironment(resolved, {
    backend,
    repo,
    output: '.env.local',
  });
  assert.equal(plannedMaterialization.action, 'planned');
  assert.equal(
    await fs.access(path.join(repo, '.env.local')).then(() => true).catch(() => false),
    false,
  );

  const materialized = await materializeCredentialEnvironment(resolved, {
    backend,
    repo,
    output: '.env.local',
    apply: true,
  });
  assert.equal(materialized.action, 'materialized');
  const envPath = path.join(repo, '.env.local');
  const envContent = await fs.readFile(envPath, 'utf8');
  assert.match(envContent, /DEVRULES:CREDENTIAL:/);
  assert.match(envContent, new RegExp(`^${TARGET_VARIABLE}=`, 'm'));
  assert.equal((await fs.stat(envPath)).mode & 0o777, 0o600);

  await fs.appendFile(envPath, `\n${envContent}`, 'utf8');
  const deduplicated = await materializeCredentialEnvironment(resolved, {
    backend,
    repo,
    output: '.env.local',
    apply: true,
  });
  assert.equal(deduplicated.action, 'materialized');
  assert.equal(
    (await fs.readFile(envPath, 'utf8')).match(/DEVRULES:CREDENTIAL:.*-START/g)?.length,
    1,
  );
  assert.equal((await materializeCredentialEnvironment(resolved, {
    backend,
    repo,
    output: '.env.local',
    apply: true,
  })).action, 'current');

  let windowsUnsafeReads = 0;
  await assert.rejects(
    materializeCredentialEnvironment(resolved, {
      backend: {
        kind: 'selftest-no-read',
        async read() {
          windowsUnsafeReads += 1;
          return FIXTURE_VALUE;
        },
      },
      repo,
      output: '.env.local',
      platform: 'win32',
      apply: true,
    }),
    /unsupported on Windows/,
  );
  assert.equal(windowsUnsafeReads, 0);

  assert.equal((await clearCredentialEnvironment(resolved, {
    repo,
    output: '.env.local',
  })).action, 'planned');
  const cleared = await clearCredentialEnvironment(resolved, {
    repo,
    output: '.env.local',
    platform: 'win32',
    apply: true,
  });
  assert.equal(cleared.action, 'cleared');
  assert.equal(await fs.access(envPath).then(() => true).catch(() => false), false);

  let unsafeReads = 0;
  const mustNotReadBackend = {
    kind: 'selftest-no-read',
    async read() {
      unsafeReads += 1;
      throw new Error('unsafe preflight retrieved the synthetic credential');
    },
  };
  await fs.writeFile(envPath, `${TARGET_VARIABLE}='human-owned'\n`, 'utf8');
  await assert.rejects(
    materializeCredentialEnvironment(resolved, {
      backend: mustNotReadBackend,
      repo,
      output: '.env.local',
      apply: true,
    }),
    /human-owned entry/,
  );
  assert.equal(unsafeReads, 0);
  await fs.rm(envPath);

  const outsidePath = path.join(path.dirname(repo), 'outside.env');
  await fs.writeFile(outsidePath, 'outside-content\n', 'utf8');
  try {
    await fs.symlink(outsidePath, envPath);
    await assert.rejects(
      materializeCredentialEnvironment(resolved, {
        backend: mustNotReadBackend,
        repo,
        output: '.env.local',
        apply: true,
      }),
      /never a symlink/,
    );
    assert.equal(unsafeReads, 0);
    assert.equal(await fs.readFile(outsidePath, 'utf8'), 'outside-content\n');
  } catch (error) {
    if (error?.code !== 'EPERM') throw error;
  } finally {
    await fs.rm(envPath, { force: true });
    await fs.rm(outsidePath, { force: true });
  }

  await assert.rejects(
    materializeCredentialEnvironment(resolved, {
      backend: mustNotReadBackend,
      repo,
      output: '.env.exposed',
      apply: true,
    }),
    /Git does not ignore/,
  );
  assert.equal(unsafeReads, 0);
}

async function testDirectApiOutputBoundary(accountsDir, repo) {
  const resolved = await resolveCredentialProfile({ accountsDir, profileId: PROFILE_ID });
  const backend = { read: async () => FIXTURE_VALUE };
  let reads = 0;
  const planned = await executeCredentialProfile(resolved, [process.execPath, '--version', 'private-argument'], { backend: { read: async () => { reads++; return FIXTURE_VALUE; } } });
  assert.equal(reads, 0);
  for (const field of ['command', 'profileId', 'accountRef', 'credentialId', 'environmentVariable']) assert.equal(field in planned, false);
  assert.equal(JSON.stringify(planned).includes('private-argument'), false);
  await assert.rejects(executeCredentialProfile(resolved, [process.execPath, '--version'], { apply: true, backend: { read: async () => { throw new Error(FIXTURE_VALUE); } } }), error => !error.message.includes(FIXTURE_VALUE) && /diagnostic withheld/.test(error.message));
  await assert.rejects(executeCredentialProfile(resolved, [process.execPath, '--version'], { apply: true, backend, spawnSyncImpl: () => { throw new Error(FIXTURE_VALUE); } }), error => !error.message.includes(FIXTURE_VALUE) && /diagnostic withheld/.test(error.message));

  const child = path.join(repo, 'tainted-consumer.mjs');
  await fs.writeFile(child, `const value = process.env[${JSON.stringify(TARGET_VARIABLE)}]; process.stdout.write(value.repeat(20000)); process.stderr.write(Buffer.from(value).toString('base64'));`);
  const driver = path.join(repo, 'direct-api-driver.mjs');
  const api = new URL('./devrules-lib/developer-service-credentials.mjs', import.meta.url).href;
  await fs.writeFile(driver, `import {executeCredentialProfile} from ${JSON.stringify(api)}; const result=await executeCredentialProfile(${JSON.stringify(resolved)},[process.execPath,${JSON.stringify(child)}],{apply:true,backend:{read:async()=>${JSON.stringify(FIXTURE_VALUE)}}}); process.stdout.write(JSON.stringify(result));`);
  const completed = await execFileAsync(process.execPath, [driver], { encoding: 'utf8', maxBuffer: 100000, timeout: 15000 });
  assert.equal(completed.stderr, '');
  const result = JSON.parse(completed.stdout);
  assert.equal(result.status, 0);
  assert.equal(result.outputDisposition, 'quarantined');
  assert.equal(result.outputBoundary, 'child-before-visible');
  for (const value of [FIXTURE_VALUE, Buffer.from(FIXTURE_VALUE).toString('base64'), TARGET_VARIABLE, PROFILE_ID]) assert.equal(completed.stdout.includes(value), false);
  await fs.writeFile(child, `process.stdout.write(process.env[${JSON.stringify(TARGET_VARIABLE)}]); setTimeout(()=>{},60000);`);
  await assert.rejects(executeCredentialProfile(resolved, [process.execPath, child], { apply: true, backend, timeoutMs: 100 }), /timed out and was stopped/);
}

async function testProtectedFileCleanup(accountsDir, repo) {
  const record = accountRecord();
  record.automationProfiles[0].profileId = 'cloudflare:selftest-account:protected-file';
  record.automationProfiles[0].credentialRef = credentialReference({
    credentialId: 'cloudflare:selftest-account:protected-file',
    activation: {
      defaultMode: 'protected-file',
      allowedModes: ['protected-file'],
      environmentVariable: 'DEVRULES_CREDENTIAL_SELFTEST_PATH',
      fileName: 'credential.txt',
    },
  });
  await writeJson(path.join(accountsDir, 'cloudflare.json'), record);
  const resolved = await resolveCredentialProfile({
    accountsDir,
    profileId: record.automationProfiles[0].profileId,
  });
  const backend = fakeBackend();
  await backend.storeInteractive();

  if (process.platform === 'win32') {
    let reads = 0;
    await assert.rejects(
      executeCredentialProfile(resolved, [process.execPath, '--version'], {
        backend: {
          kind: 'selftest-no-read',
          async read() {
            reads += 1;
            return FIXTURE_VALUE;
          },
        },
        apply: true,
      }),
      /unsupported on Windows/,
    );
    assert.equal(reads, 0);
    return;
  }

  const marker = path.join(repo, 'protected-path-marker');
  const child = [
    process.execPath,
    '-e',
    [
      "const fs=require('node:fs');",
      "const p=process.env.DEVRULES_CREDENTIAL_SELFTEST_PATH;",
      `if(fs.readFileSync(p,'utf8') !== '${FIXTURE_VALUE}') process.exit(18);`,
      "fs.writeFileSync(process.argv[1],p);",
    ].join(''),
    marker,
  ];
  const result = await executeCredentialProfile(resolved, child, {
    backend,
    apply: true,
    cwd: repo,
  });
  assert.equal(result.status, 0);
  const protectedPath = await fs.readFile(marker, 'utf8');
  assert.equal(await fs.access(protectedPath).then(() => true).catch(() => false), false);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'developer-service-credentials-selftest-'));
  try {
    const { accountsDir, repo } = await createFixture(root);
    await testCoreLifecycle(accountsDir, repo);
    await testDirectApiOutputBoundary(accountsDir, repo);
    await testProtectedFileCleanup(accountsDir, repo);
    await testKeychainAdapterContract();
    await testGitHubCliProfileAdapterContract();
    await testAppleSecureArtifactAdapterContract(root);
    await testUnifiedCli(accountsDir, repo, MAIN_CLI);
    await testValidationBoundaries();
    process.stdout.write('developer-service credentials selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`developer-service credentials selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
