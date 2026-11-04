#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  analyzeArtifactCoverageSource,
  auditTaskArtifactCoverage,
} from './devrules-lib/task-artifact-coverage.mjs';

async function main() {
  const xcode = analyzeArtifactCoverageSource(
    'scripts/build.sh',
    'xcodebuild -derivedDataPath \"$CUSTOM_DD\" build',
  );
  assert.deepEqual(xcode.materialSignals, ['xcode-derived-data']);
  assert.equal(xcode.managed, false);

  const windowsManaged = analyzeArtifactCoverageSource(
    'scripts/verify.ps1',
    '$env:CARGO_TARGET_DIR = Join-Path $env:TEMP \"qa-target\"\n'
      + 'devrules idle artifact-run --artifact-path $env:CARGO_TARGET_DIR -- fixture.exe',
  );
  assert.equal(windowsManaged.managed, true);
  assert(windowsManaged.materialSignals.includes('cargo-target'));
  assert(!windowsManaged.materialSignals.includes('temporary-directory'));

  const smallTemporaryFile = analyzeArtifactCoverageSource(
    'scripts/audit.sh',
    'audit_report="${TMPDIR}/project-audit.txt"\nprintf "%s\\n" "$result" > "$audit_report"',
  );
  assert.equal(
    smallTemporaryFile,
    null,
    'an ordinary file under TMPDIR must not imply a material directory lifecycle',
  );

  const temporaryDirectory = analyzeArtifactCoverageSource(
    'scripts/fixture.sh',
    'mkdir -p "${TMPDIR}/project-build"',
  );
  assert.deepEqual(temporaryDirectory.materialSignals, ['temporary-directory']);

  const windowsDirectory = analyzeArtifactCoverageSource(
    'scripts/fixture.ps1',
    'New-Item -ItemType Directory -Path (Join-Path $env:TEMP "project-build")',
  );
  assert.deepEqual(windowsDirectory.materialSignals, ['temporary-directory']);

  const gradle = analyzeArtifactCoverageSource(
    'scripts/gradle.sh',
    'GRADLE_USER_HOME="${TMPDIR}/gradle-cache" ./gradlew test',
  );
  assert(gradle.materialSignals.includes('gradle-cache'));
  assert(!gradle.materialSignals.includes('temporary-directory'));

  const roots = [path.resolve('/fixture/unmanaged'), path.resolve('/fixture/managed')];
  const files = new Map([
    [roots[0], ['scripts/build.sh', 'devrules/rules.md', 'package-lock.json']],
    [roots[1], ['scripts/test.ps1']],
  ]);
  const contents = new Map([
    [path.join(roots[0], 'scripts/build.sh'), 'mktemp -d /tmp/project-build.XXXXXX'],
    [path.join(roots[1], 'scripts/test.ps1'), '$env:CARGO_TARGET_DIR = \"$env:TEMP\\\\target\"\ndevrules idle artifact-run -- command.exe'],
  ]);
  const result = await auditTaskArtifactCoverage({
    roots,
    registry: { artifacts: [{ projectId: 'managed' }] },
    listFiles: async (root) => files.get(root),
    stat: async () => ({ isFile: () => true, size: 100 }),
    readFile: async (file) => contents.get(file),
  });
  assert.equal(result.status, 'gap');
  assert.equal(result.summary.projects, 2);
  assert.equal(result.summary.materialPathFiles, 2);
  assert.equal(result.summary.managedLifecycleFiles, 1);
  assert.equal(result.summary.unmanagedFiles, 1);
  assert.equal(result.projects[1].registryRecords, 1);
  assert.equal(result.projects[0].findings[0].path, 'scripts/build.sh');
  process.stdout.write('task artifact coverage selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`task artifact coverage selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
