import path from 'node:path';

import { runReleaseSmoke } from './release-smoke.mjs';
import { resolveTemplateSourceLocation } from './runtime-location.mjs';
import { fetchTemplateSource, templateAuthorityIssues } from './template-authority.mjs';
import {
  collectRegisteredProjectIdentifiers,
  inspectManagedTemplatePayloadGenericity,
} from './template-genericity.mjs';
import { collectManagedTemplateFiles, readTemplateSource } from './template-sync.mjs';
import { auditPersonalDataManifest } from './personal-data-manifest.mjs';

function versionAtLeast(value, minimum) {
  const parse = (input) => String(input || '').split('.').slice(0, 3).map(Number);
  const left = parse(value);
  const right = parse(minimum);
  if (left.length !== 3 || right.length !== 3 || [...left, ...right].some((part) => !Number.isInteger(part))) return false;
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] > right[index];
  }
  return true;
}

function failedGenericityObservation(error) {
  return {
    schemaVersion: 1,
    status: 'error',
    candidateCount: 0,
    scannedFileCount: 0,
    binaryFileCount: 0,
    matches: [],
    observationError: error?.message || String(error || ''),
  };
}

async function inspectGenericity(managedFiles, sourceRoot, context) {
  try {
    const templateFile = managedFiles.find((file) => file.relPath === 'template.json');
    if (!templateFile) throw new Error('managed template payload is missing template.json');
    const templateMetadata = JSON.parse(Buffer.from(templateFile.content).toString('utf8'));
    const projects = await collectRegisteredProjectIdentifiers({
      templateRoot: sourceRoot,
      sourceRoot,
      workspaceRoots: context.workspaceRoots,
      excludedPaths: [sourceRoot, context.templateRoot],
    });
    if (projects.unavailableWorkspaceRoots.length) {
      const roots = projects.unavailableWorkspaceRoots.map(({ workspaceRoot }) => workspaceRoot).join(', ');
      return {
        ...failedGenericityObservation(new Error(`workspace observation unavailable: ${roots}`)),
        unavailableWorkspaceRoots: projects.unavailableWorkspaceRoots,
      };
    }
    return {
      ...inspectManagedTemplatePayloadGenericity(managedFiles, projects.identifiers, {
        excludedIdentifiers: [
          path.basename(sourceRoot),
          path.basename(context.templateRoot),
          context.templateId.split('/').at(-1),
        ],
        scopedIdentifierExemptions: templateMetadata.genericity?.scopedIdentifierExemptions,
      }),
      unavailableWorkspaceRoots: projects.unavailableWorkspaceRoots,
    };
  } catch (error) {
    return { ...failedGenericityObservation(error), unavailableWorkspaceRoots: [] };
  }
}

export async function runTemplateReleaseAuditCommand(options, context) {
  const prePublication = options['pre-publication'] === true;
  const sourceLocation = await resolveTemplateSourceLocation(context.runtimeLocation, {
    sourceRoot: options.sourceRoot ?? options['source-root'],
  });
  const sourceRoot = sourceLocation.sourceRoot;
  const managedFiles = await collectManagedTemplateFiles(
    sourceRoot,
    context.directoryNames,
    context.rootFiles,
  );
  // Fast checkpoint gate: the same project-identifier scan as a release, for
  // an ordinary shared-template push, without version, tag or smoke checks.
  if (options['genericity-only'] === true) {
    const genericity = await inspectGenericity(managedFiles, sourceRoot, context);
    const issues = genericity.status === 'error'
      ? [{ code: 'template-genericity-observation', message: `managed template payload genericity observation failed: ${genericity.observationError}` }]
      : genericity.matches.map((match) => ({
        code: 'project-specific-template-payload',
        message: `managed template payload ${match.relPath}:${match.line} contains registered project identifier ${match.projectIdentifier}`,
      }));
    const result = { schemaVersion: 1, command: 'template release-audit', phase: 'genericity-only',
      status: issues.length ? 'fail' : 'pass', templateRoot: sourceRoot, managedFileCount: managedFiles.length, genericity, issues };
    context.output(result, options, (data) => {
      console.log(`Template genericity check: ${data.status} (${data.managedFileCount} managed files)`);
      for (const issue of data.issues) console.log(`- [${issue.code}] ${issue.message}`);
    });
    if (issues.length) process.exitCode = 1;
    return result;
  }
  const fetchResult = await fetchTemplateSource(sourceRoot);
  const source = await readTemplateSource(sourceRoot, managedFiles, {
    verifyRemoteTag: !prePublication && fetchResult.ok === true,
  });
  const genericity = await inspectGenericity(managedFiles, sourceRoot, context);
  const personalData = await auditPersonalDataManifest(sourceRoot);
  const personalDataRequired = versionAtLeast(source.version, '5.14.0');
  const issues = templateAuthorityIssues(source, {
    mode: prePublication ? 'pre-publication' : 'release',
    fetchFailed: fetchResult.ok !== true,
    remoteVerificationRequested: !prePublication,
  });
  if (genericity.status === 'error') {
    issues.push({
      code: 'template-genericity-observation',
      message: `managed template payload genericity observation failed: ${genericity.observationError}`,
    });
  }
  issues.push(...genericity.matches.map((match) => ({
    code: 'project-specific-template-payload',
    message: `managed template payload ${match.relPath}:${match.line} contains registered project identifier ${match.projectIdentifier}`,
  })));
  if (personalDataRequired) {
    issues.push(...personalData.issues.map((entry) => ({
      code: entry.code,
      message: entry.message,
    })));
  }
  const { projectShowcaseReleaseIssues } = await import('./project-showcase/core.mjs');
  issues.push(...(await projectShowcaseReleaseIssues(sourceRoot)).map((message) => ({
    code: 'system-showcase-stale',
    message,
  })));
  // Behavior evidence: the declared smoke set must pass on the exact
  // committed candidate before its branch and tag are published.
  const releaseSmoke = prePublication
    ? await (context.runReleaseSmoke || runReleaseSmoke)(sourceRoot)
    : { status: 'not-run' };
  if (releaseSmoke.status === 'fail') {
    issues.push({
      code: 'release-smoke',
      message: releaseSmoke.reason || `release smoke failed: ${releaseSmoke.failed.map((test) => test.file).join(', ')}`,
    });
  }

  const result = {
    schemaVersion: 1,
    command: 'template release-audit',
    phase: prePublication ? 'pre-publication' : 'published-release',
    releaseVerified: !prePublication && issues.length === 0,
    status: issues.length ? 'fail' : 'pass',
    templateRoot: sourceRoot,
    runtimeTemplateRoot: context.templateRoot,
    managedFileCount: managedFiles.length,
    remoteVerification: { attempted: true, ok: fetchResult.ok === true },
    genericity,
    personalData,
    personalDataRequired,
    releaseSmoke,
    source,
    issues,
  };
  context.output(result, options, (data) => {
    console.log(`Template release audit: ${data.status}`);
    console.log(`Source: ${data.templateRoot}`);
    console.log(`Template: ${data.source.templateId || 'unknown'} ${data.source.version || ''} revision=${data.source.revision}`);
    console.log(`Commit: ${data.source.commit || 'none'}`);
    console.log(`Remote: ${data.source.remote || 'none'}`);
    console.log(`Remote verification: ${data.remoteVerification.ok ? 'verified' : 'failed'}`);
    if (!data.issues.length) console.log(prePublication
      ? 'Committed candidate payload verified; publication and tag remain unverified.'
      : 'Release authority verified.');
    else for (const issue of data.issues) console.log(`- [${issue.code}] ${issue.message}`);
  });
  if (issues.length) process.exitCode = 1;
  return result;
}
