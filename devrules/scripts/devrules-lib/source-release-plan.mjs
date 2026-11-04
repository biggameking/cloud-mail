import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { inspectSourceState } from './source-safety-state.mjs';
import { sourcePublishContinuation } from './source-maintenance-continuation.mjs';

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || '').trim());
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function incrementVersion(version, level) {
  const [major, minor, patch] = parseVersion(version) || [0, 0, 0];
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  if (level === 'patch') return `${major}.${minor}.${patch + 1}`;
  return `${major}.${minor}.${patch}`;
}

async function annotatedVersionTags(repo) {
  const refs = await runGit(repo, [
    'for-each-ref',
    '--format=%(refname:short)%09%(objecttype)',
    'refs/tags/v*',
  ]);
  const candidates = [];
  for (const line of refs.stdout.split(/\r?\n/).filter(Boolean)) {
    const [tag, objectType] = line.split('\t');
    const version = parseVersion(tag);
    if (!version || objectType !== 'tag') continue;
    const commit = await runGit(repo, ['rev-parse', `${tag}^{commit}`], { allowFailure: true });
    const object = await runGit(repo, ['rev-parse', `refs/tags/${tag}`], { allowFailure: true });
    if (commit.ok && object.ok) {
      candidates.push({
        tag,
        version: tag.slice(1),
        parsed: version,
        commit: commit.stdout,
        object: object.stdout,
      });
    }
  }
  return candidates.sort((left, right) => compareVersions(right.parsed, left.parsed));
}

async function commitsSince(repo, tag) {
  const range = tag ? `${tag}..HEAD` : 'HEAD';
  const log = await runGit(repo, ['log', '--format=%H%x1f%s%x1f%b%x1e', range], {
    trimOutput: false,
  });
  return String(log.stdout || '').split('\x1e').map((record) => record.trim()).filter(Boolean).map((record) => {
    const [commit, subject, ...body] = record.split('\x1f');
    return { commit, subject: subject || '', body: body.join('\x1f') };
  });
}

function inferReleaseLevel(commits) {
  const evidence = [];
  let rank = 0;
  for (const commit of commits) {
    const breaking = /^[a-z0-9-]+(?:\([^)]*\))?!:/i.test(commit.subject)
      || /(^|\n)BREAKING[ -]CHANGE\s*:/i.test(commit.body);
    const feature = /^feat(?:\([^)]*\))?:/i.test(commit.subject);
    const level = breaking ? 'major' : feature ? 'minor' : 'patch';
    const currentRank = { patch: 1, minor: 2, major: 3 }[level];
    rank = Math.max(rank, currentRank);
    evidence.push({ commit: commit.commit, subject: commit.subject, level });
  }
  return {
    level: ['none', 'patch', 'minor', 'major'][rank],
    evidence,
  };
}

async function readCandidateMetadata(repo) {
  const [manifestText, cliText, legacyCliText, changelog] = await Promise.all([
    fs.readFile(path.join(repo, 'template.json'), 'utf8').catch(() => '{}'),
    fs.readFile(path.join(repo, 'scripts', 'devrules.mjs'), 'utf8').catch(() => ''),
    fs.readFile(path.join(repo, 'scripts', 'devrules-legacy.mjs'), 'utf8').catch(() => ''),
    fs.readFile(path.join(repo, 'CHANGELOG.md'), 'utf8').catch(() => ''),
  ]);
  let manifest = {};
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    // Invalid candidate metadata is reported below.
  }
  return {
    version: String(manifest.version || ''),
    revision: Number(manifest.revision),
    toolVersion: /\bconst\s+VERSION\s*=\s*['"]([^'"]+)['"]/.exec(cliText)?.[1] || '',
    legacyToolVersion: /\bconst\s+VERSION\s*=\s*['"]([^'"]+)['"]/.exec(legacyCliText)?.[1] || '',
    changelogVersion: /^## \[([^\]]+)\]/m.exec(changelog)?.[1] || '',
  };
}

async function releasedRevision(repo, tag) {
  if (!tag) return -1;
  const manifest = await runGit(repo, ['show', `${tag}:template.json`], { allowFailure: true });
  if (!manifest.ok) return -1;
  try {
    const revision = Number(JSON.parse(manifest.stdout).revision);
    return Number.isInteger(revision) ? revision : -1;
  } catch {
    return -1;
  }
}

export async function inspectCommittedReleaseRecommendation(repoPath) {
  const repo = path.resolve(repoPath);
  const tags = await annotatedVersionTags(repo);
  let baseline = { tag: '', version: '0.0.0', commit: '', object: '' };
  for (const candidate of tags) {
    const merged = await runGit(repo, ['merge-base', '--is-ancestor', candidate.commit, 'HEAD'], { allowFailure: true });
    if (merged.ok) {
      baseline = candidate;
      break;
    }
  }
  const commits = await commitsSince(repo, baseline.tag);
  const inferred = inferReleaseLevel(commits);
  return {
    latestRelease: {
      tag: baseline.tag,
      version: baseline.version,
      commit: baseline.commit,
      revision: await releasedRevision(repo, baseline.tag),
    },
    recommendation: {
      level: inferred.level,
      version: incrementVersion(baseline.version, inferred.level),
      rule: 'breaking contract -> major; backward-compatible feat -> minor; other stable compatible change -> patch; highest unreleased commit level wins',
      evidence: inferred.evidence,
    },
  };
}

async function remoteAnnotatedTagState(repo, remote, tag) {
  if (!remote || !tag) {
    return {
      attempted: false,
      ok: false,
      found: false,
      exact: false,
      tagObject: '',
      commit: '',
      error: 'remote or tag is unavailable',
    };
  }
  const observed = await runGit(repo, [
    'ls-remote',
    '--tags',
    remote,
    `refs/tags/${tag}`,
    `refs/tags/${tag}^{}`,
  ], { allowFailure: true });
  if (!observed.ok) {
    return {
      attempted: true,
      ok: false,
      found: false,
      exact: false,
      tagObject: '',
      commit: '',
      error: observed.stderr || observed.stdout || 'remote tag readback failed',
    };
  }
  const refs = new Map(String(observed.stdout || '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [object, ref] = line.trim().split(/\s+/, 2);
    return [ref, object];
  }));
  const tagObject = refs.get(`refs/tags/${tag}`) || '';
  const commit = refs.get(`refs/tags/${tag}^{}`) || '';
  return {
    attempted: true,
    ok: true,
    found: Boolean(tagObject),
    annotated: Boolean(tagObject && commit),
    exact: false,
    tagObject,
    commit,
    error: '',
  };
}

export async function inspectSourcePublishReadiness(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const source = await inspectSourceState(repo, { fetch: options.fetch !== false });
  const tags = await annotatedVersionTags(repo);
  const candidate = await readCandidateMetadata(repo);
  const candidateTag = tags.find((entry) => entry.version === candidate.version) || null;
  const candidateAtHead = Boolean(candidateTag && candidateTag.commit === source.repository.head);
  const baseline = (candidateAtHead
    ? tags.find((entry) => entry.commit !== source.repository.head)
    : tags[0]) || { tag: '', version: '0.0.0', commit: '', object: '' };
  const remoteCandidate = await remoteAnnotatedTagState(
    repo,
    source.repository.upstreamRemote,
    candidateTag?.tag || '',
  );
  if (candidateTag) {
    remoteCandidate.exact = remoteCandidate.ok
      && remoteCandidate.annotated
      && remoteCandidate.tagObject === candidateTag.object
      && remoteCandidate.commit === candidateTag.commit;
  }
  const releasedAtHead = candidateAtHead && remoteCandidate.exact;
  const commits = releasedAtHead ? [] : await commitsSince(repo, baseline.tag);
  const inferred = inferReleaseLevel(commits);
  const recommendedVersion = releasedAtHead
    ? candidate.version
    : incrementVersion(baseline.version, inferred.level);
  const previousRevision = releasedAtHead
    ? await releasedRevision(repo, candidateTag.tag)
    : await releasedRevision(repo, baseline.tag);
  const metadataIssues = [];
  if (!releasedAtHead && inferred.level === 'none') metadataIssues.push('no unreleased commit exists');
  if (!releasedAtHead && candidate.version !== recommendedVersion) {
    metadataIssues.push(`template.json version must be ${recommendedVersion}`);
  }
  if (candidate.toolVersion !== candidate.version) {
    metadataIssues.push('scripts/devrules.mjs VERSION must match template.json version');
  }
  if (candidate.legacyToolVersion && candidate.legacyToolVersion !== candidate.version) {
    metadataIssues.push('scripts/devrules-legacy.mjs VERSION must match template.json version');
  }
  if (candidate.changelogVersion !== candidate.version) {
    metadataIssues.push('the newest CHANGELOG heading must match template.json version');
  }
  if (!releasedAtHead && (!Number.isInteger(candidate.revision) || candidate.revision <= previousRevision)) {
    metadataIssues.push(`template revision must be greater than the released revision ${previousRevision}`);
  }
  if (candidateTag && candidateTag.commit !== source.repository.head) {
    metadataIssues.push(`annotated tag v${candidate.version} does not point at current HEAD`);
  }
  const candidateTagRef = candidate.version
    ? await runGit(repo, ['rev-parse', '--verify', `refs/tags/v${candidate.version}`], { allowFailure: true })
    : { ok: false };
  if (candidateTagRef.ok && !candidateTag) {
    metadataIssues.push(`tag v${candidate.version} must be annotated`);
  }
  if (candidateAtHead && source.relation === 'ahead') {
    metadataIssues.push('release commit must be published to the configured upstream before the annotated tag is created');
  }
  if (candidateAtHead && remoteCandidate.ok && remoteCandidate.found && !remoteCandidate.exact) {
    metadataIssues.push(`remote tag v${candidate.version} does not exactly match the local annotated tag object and commit`);
  }
  // The system showcase page is release content: a stale page is not
  // publishable as the description of this version.
  const { projectShowcaseReleaseIssues } = await import('./project-showcase/core.mjs');
  for (const issue of await projectShowcaseReleaseIssues(repo)) metadataIssues.push(`system showcase: ${issue}`);
  const sourceBlocksPublication = source.relation === 'behind'
    || source.relation === 'diverged'
    || source.relation === 'invalid'
    || source.operationsInProgress.length > 0;
  let status = 'needs-release-preparation';
  // A verified tag proves the immutable release, not that this mutable
  // checkout has finished its Git operation or reconciled its upstream.
  if (
    sourceBlocksPublication
    || candidateAtHead && remoteCandidate.attempted && !remoteCandidate.ok
  ) status = 'blocked';
  else if (releasedAtHead && !source.dirty && !metadataIssues.length) status = 'released';
  else if (source.dirty) status = 'development';
  else if (!metadataIssues.length && source.relation === 'ahead' && !candidateAtHead) status = 'ready-for-push';
  else if (!metadataIssues.length && source.relation === 'equal' && !candidateTagRef.ok) status = 'ready-for-tag';
  else if (!metadataIssues.length && candidateAtHead && remoteCandidate.ok && !remoteCandidate.found) status = 'tagged';
  const blockingReasons = [];
  if (sourceBlocksPublication) blockingReasons.push(source.plan.reason);
  if (candidateAtHead && remoteCandidate.attempted && !remoteCandidate.ok) {
    blockingReasons.push(`remote tag state could not be verified: ${remoteCandidate.error}`);
  }
  if (source.dirty && status !== 'development') blockingReasons.push('source worktree must be committed before publication');
  const result = {
    schemaVersion: 1,
    kind: 'devrules-source-publish-readiness',
    status,
    readyForPush: status === 'ready-for-push',
    readyForTag: status === 'ready-for-tag',
    released: status === 'released',
    repo,
    source,
    latestRelease: {
      tag: releasedAtHead ? candidateTag.tag : baseline.tag,
      version: releasedAtHead ? candidateTag.version : baseline.version,
      commit: releasedAtHead ? candidateTag.commit : baseline.commit,
      revision: previousRevision,
    },
    recommendation: {
      level: inferred.level,
      version: recommendedVersion,
      rule: 'breaking contract -> major; backward-compatible feat -> minor; other stable compatible change -> patch; highest unreleased commit level wins',
      evidence: inferred.evidence,
    },
    candidate: {
      ...candidate,
      tag: candidate.version ? `v${candidate.version}` : '',
      tagCommit: candidateTag?.commit || '',
      tagObject: candidateTag?.object || '',
      annotated: Boolean(candidateTag),
      remote: remoteCandidate,
    },
    metadataIssues,
    blockingReasons,
    completionGate: [
      'the coherent feature scope and task-delta are complete',
      'focused and repository-wide required checks pass on the integrated tree',
      'candidate metadata matches the deterministic SemVer recommendation',
      'branch push succeeds before the annotated tag is created and pushed',
      'template release-audit passes before runtime activation and project convergence',
    ],
  };
  return { ...result, continuation: sourcePublishContinuation(result) };
}
