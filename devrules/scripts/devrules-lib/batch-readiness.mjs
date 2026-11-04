import path from 'node:path';
import { summarizeActions } from './repo-template-sync.mjs';
import { mapWithConcurrency } from './fs-actions.mjs';
import { inspectGitRepository, parseGitHubRemote } from './git-repository.mjs';
import { normalizeAdoptionProfile } from './repo-config.mjs';
import { findGitRepos } from './repo-discovery.mjs';
import { auditRepo, initializeRepo, scanRepo } from './repo-init-audit.mjs';
import { isApply, output } from './cli-io.mjs';

const MAX_READY_ANCHOR_CANDIDATES = 50;
export const DEFAULT_SCAN_CONCURRENCY = 8;

function gitStatusSummary(status, fetchRequested) {
  const localReasons = [];
  const github = parseGitHubRemote(status?.remote);
  if (!status || status.unborn) localReasons.push('repository has no commits');
  if (!status || status.detached) localReasons.push('HEAD is detached');
  if (!status?.upstream) localReasons.push('branch has no upstream');
  if (status?.upstream && status.upstreamRemote === '') localReasons.push('upstream is not backed by a fetchable Git remote');
  if (status?.upstreamRemote && status.remoteTopologyValid === false) localReasons.push(`upstream remote ${status.upstreamRemote} has ambiguous fetch URLs`);
  if (status?.remoteTopologyValid !== false && !github) localReasons.push('upstream remote is not a registered GitHub repository');
  if (status?.upstream && !status.upstreamSha) localReasons.push('upstream commit could not be resolved');
  if (status?.dirty) localReasons.push(`worktree has ${status.dirtyCount} uncommitted path(s)`);
  if ((status?.ahead || 0) > 0 && (status?.behind || 0) > 0) {
    localReasons.push(`branch diverged: ahead ${status.ahead}, behind ${status.behind}`);
  } else if ((status?.behind || 0) > 0) {
    localReasons.push(`branch is behind upstream by ${status.behind}`);
  } else if ((status?.ahead || 0) > 0) {
    localReasons.push(`branch has ${status.ahead} unpushed commit(s)`);
  }

  const fetchAttempted = status?.fetch?.attempted === true;
  const fetchOk = fetchAttempted && status?.fetch?.ok === true;
  const locallyReady = localReasons.length === 0;
  const freshness = fetchAttempted ? fetchOk ? 'verified' : 'failed' : 'unchecked';
  const reasons = [...localReasons];
  if (fetchAttempted && !fetchOk) reasons.unshift('fetch failed; remote state is not trustworthy');
  if (!fetchAttempted && locallyReady) reasons.push('remote freshness unchecked; rerun with --fetch before relying on write eligibility');
  if (!status) reasons.unshift('Git inspection failed');

  return {
    state: locallyReady && fetchOk ? 'gitReady' : 'deferredGit',
    ready: locallyReady && fetchOk,
    locallyReady,
    freshness,
    fetchRequested: fetchRequested === true,
    branch: status?.branch || '',
    upstream: status?.upstream || '',
    upstreamRemote: status?.upstreamRemote || '',
    head: status?.head || '',
    upstreamSha: status?.upstreamSha || '',
    ahead: status?.ahead || 0,
    behind: status?.behind || 0,
    dirty: status?.dirty === true,
    dirtyCount: status?.dirtyCount || 0,
    detached: status?.detached !== false,
    unborn: status?.unborn !== false,
    remote: status?.remote || '',
    github,
    remoteTopologyValid: status?.remoteTopologyValid !== false,
    fetch: status?.fetch || { attempted: false, ok: false, error: '' },
    reasons: [...new Set(reasons)],
  };
}

async function inspectGitWriteReadiness(repo, fetchRequested) {
  try {
    const status = await inspectGitRepository(repo, { fetch: fetchRequested === true });
    return gitStatusSummary(status, fetchRequested);
  } catch (error) {
    return {
      ...gitStatusSummary(null, fetchRequested),
      freshness: fetchRequested ? 'failed' : 'unchecked',
      fetch: {
        attempted: fetchRequested === true,
        ok: false,
        error: error?.message || String(error),
      },
      reasons: [`Git inspection failed: ${error?.message || error}`],
    };
  }
}

async function assessBatchRepo(repo, options, context) {
  const [status, git] = await Promise.all([
    scanRepo(repo),
    inspectGitWriteReadiness(repo, options.fetch === true),
  ]);
  const audit = await auditRepo(repo, status);
  const errorIssues = audit.issues.filter((issue) => issue.severity === 'error');
  const reasons = [];
  if (status.configMalformed) reasons.push('malformed config');
  const targetProfile = status.adoptionProfile
    || normalizeAdoptionProfile(options.profile, options.maturity);
  const requiresAnchors = targetProfile === 'full';
  if (requiresAnchors && !status.sourceRoots.length) reasons.push('full profile selected but no source roots detected');
  if (requiresAnchors && status.anchorTargets.length > 30) reasons.push(`high automatic anchor count: ${status.anchorTargets.length}`);
  if (requiresAnchors && status.anchorCandidates.length > MAX_READY_ANCHOR_CANDIDATES) reasons.push(`high anchor candidate count: ${status.anchorCandidates.length}`);
  if (errorIssues.length && status.hasDevRulesInstance) reasons.push(`${errorIssues.length} existing devrules error(s)`);

  const profileRequirementsMet = status.hasDevRulesInstance
    && status.hasManifest
    && status.entryBindings.AGENTS.valid
    && (!requiresAnchors || (status.maturityLevel >= 3 && status.missingAnchors.length === 0));
  const compliant = profileRequirementsMet && errorIssues.length === 0;
  const item = {
    repo,
    name: path.basename(repo),
    maturityLevel: status.maturityLevel,
    adoptionProfile: targetProfile,
    satisfiesRequirements: compliant,
    complianceStatus: compliant
      ? 'compliant'
      : status.hasDevRulesInstance
        ? 'incomplete-instance'
        : 'not-adopted',
    sourceRoots: status.sourceRoots,
    anchorTargets: status.anchorTargets.length,
    anchorCandidates: status.anchorCandidates.length,
    hasDevRulesInstance: status.hasDevRulesInstance,
    hasAgents: status.hasAgents,
    hasClaude: status.hasClaude,
    git,
    gitReady: git.ready,
    gitLocallyReady: git.locallyReady,
    gitFreshness: git.freshness,
    gitReasons: git.reasons,
    actionSummary: summarizeActions([]),
    reasons,
  };

  if (compliant) {
    return { group: 'alreadyReady', item, status, audit };
  }
  if (reasons.length) {
    return { group: 'needsReview', item, status, audit };
  }
  const dryRun = await initializeRepo(repo, {
    ...options,
    apply: false,
    'dry-run': true,
    'sync-template': status.hasDevRulesInstance,
  }, context);
  item.actionSummary = summarizeActions(dryRun.actions);
  return { group: 'readyToApply', item, status, audit };
}

async function buildBatchReadiness(root, options, context) {
  const repos = await findGitRepos(root, options.recursive === true);
  const groups = {
    alreadyReady: [],
    readyToApply: [],
    needsReview: [],
    gitReady: [],
    deferredGit: [],
  };
  const assessments = await mapWithConcurrency(repos, DEFAULT_SCAN_CONCURRENCY, (repo) => assessBatchRepo(repo, options, context));

  for (const assessment of assessments) {
    groups[assessment.group].push(assessment.item);
    if (assessment.group === 'readyToApply') {
      groups[assessment.item.gitReady ? 'gitReady' : 'deferredGit'].push(assessment.item);
    }
  }

  return {
    root,
    count: repos.length,
    groups,
    assessments,
    summary: {
      alreadyReady: groups.alreadyReady.length,
      readyToApply: groups.readyToApply.length,
      needsReview: groups.needsReview.length,
      gitReady: groups.gitReady.length,
      deferredGit: groups.deferredGit.length,
      gitLocallyReady: groups.readyToApply.filter((item) => item.gitLocallyReady).length,
      gitFreshnessUnchecked: groups.readyToApply.filter((item) => item.gitFreshness === 'unchecked').length,
      gitFetchFailed: groups.readyToApply.filter((item) => item.gitFreshness === 'failed').length,
    },
  };
}

export async function commandBatchReadiness(options, context) {
  const root = path.resolve(String(options.root || '..'));
  const readiness = await buildBatchReadiness(root, options, context);
  const data = {
    root: readiness.root,
    count: readiness.count,
    groups: readiness.groups,
    summary: readiness.summary,
  };
  output(data, options, (formatted) => {
    console.log(`Batch readiness for ${formatted.count} repositories under ${formatted.root}`);
    console.log(`Already compliant: ${formatted.summary.alreadyReady}`);
    console.log(`Not compliant but safe to apply: ${formatted.summary.readyToApply}`);
    console.log(`Needs review: ${formatted.summary.needsReview}`);
    console.log(`Git write gate: verified=${formatted.summary.gitReady}, deferred=${formatted.summary.deferredGit}, freshness-unchecked=${formatted.summary.gitFreshnessUnchecked}`);
    if (formatted.groups.readyToApply.length) {
      console.log('\nNot compliant but safe to apply:');
      for (const item of formatted.groups.readyToApply) {
        console.log(`- ${item.name}: ${item.complianceStatus}, level ${item.maturityLevel}, missing ${item.anchorTargets} anchor target(s), Git ${item.gitReady ? 'verified-ready' : `deferred (${item.gitFreshness})`}`);
      }
    }
    if (formatted.groups.needsReview.length) {
      console.log('\nNeeds review:');
      for (const item of formatted.groups.needsReview) console.log(`- ${item.name}: ${item.reasons.join('; ')}`);
    }
  });
}

export async function commandBatchApplyReady(options, context) {
  const apply = isApply(options);
  const root = path.resolve(String(options.root || '..'));
  const readiness = await buildBatchReadiness(root, options, context);
  const results = [];

  for (const assessment of readiness.assessments) {
    if (assessment.group === 'readyToApply') {
      // A dry-run may plan against locally clean/equal state while clearly
      // marking remote freshness unchecked. A real write always fetches and
      // rechecks immediately before initializeRepo is allowed to mutate files.
      const git = apply
        ? await inspectGitWriteReadiness(assessment.item.repo, true)
        : assessment.item.git;
      const uncheckedDryRun = !apply
        && options.fetch !== true
        && git.locallyReady
        && git.freshness === 'unchecked';
      if (!git.ready && !uncheckedDryRun) {
        results.push({
          repo: assessment.item.repo,
          group: 'deferredGit',
          candidateGroup: assessment.group,
          skipped: true,
          git,
          gitReady: false,
          gitFreshness: git.freshness,
          reasons: git.reasons,
        });
        continue;
      }
      const result = await initializeRepo(assessment.item.repo, {
        ...options,
        apply,
        'dry-run': !apply,
        'sync-template': assessment.status.hasDevRulesInstance,
      }, context);
      results.push({
        group: assessment.group,
        git,
        gitReady: git.ready,
        gitFreshness: git.freshness,
        planOnly: uncheckedDryRun,
        ...result,
      });
    } else {
      results.push({
        repo: assessment.item.repo,
        group: assessment.group,
        skipped: true,
        git: assessment.item.git,
        gitReady: assessment.item.gitReady,
        gitFreshness: assessment.item.gitFreshness,
        reasons: assessment.item.reasons,
      });
    }
  }

  const processed = results.filter((result) => result.group === 'readyToApply' && !result.skipped);
  const deferredGit = results.filter((result) => result.group === 'deferredGit');

  output({
    root,
    apply,
    count: readiness.count,
    summary: readiness.summary,
    appliedCount: apply ? processed.filter((result) => !result.blocked).length : 0,
    readyProcessedCount: processed.length,
    deferredGitCount: deferredGit.length,
    gitVerifiedCount: processed.filter((result) => result.gitReady).length,
    gitUncheckedPlanCount: processed.filter((result) => result.planOnly).length,
    skippedAlreadyReady: readiness.groups.alreadyReady.length,
    skippedNeedsReview: readiness.groups.needsReview.length,
    results,
  }, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} batch initialization for ready repositories under ${data.root}`);
    console.log(`Initialization candidates processed: ${data.readyProcessedCount}`);
    console.log(`Git verified: ${data.gitVerifiedCount}; Git deferred: ${data.deferredGitCount}; unchecked dry-run plans: ${data.gitUncheckedPlanCount}`);
    console.log(`Skipped already compliant: ${data.skippedAlreadyReady}`);
    console.log(`Skipped needs review: ${data.skippedNeedsReview}`);
    if (data.deferredGitCount) {
      console.log('\nDeferred by Git write gate:');
      for (const result of data.results.filter((item) => item.group === 'deferredGit')) {
        console.log(`- ${path.basename(result.repo)}: ${result.reasons.join('; ')}`);
      }
    }
    if (data.skippedNeedsReview) {
      console.log('\nNeeds review before apply:');
      for (const result of data.results.filter((item) => item.group === 'needsReview')) {
        console.log(`- ${path.basename(result.repo)}: ${result.reasons.join('; ')}`);
      }
    }
  });
}
