import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { parseGitHubRemote } from './git-repository.mjs';

export function portable(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/$/, '');
}

export function deferred(project, reason, preflight = null) {
  return {
    ...project,
    status: 'deferred',
    applied: false,
    current: false,
    deferred: true,
    reason,
    ...(preflight ? { preflight: {
      state: preflight.state,
      fetch: publicFetch(preflight.fetch),
      branch: preflight.branch,
      upstream: preflight.upstream,
      dirty: preflight.dirty,
      ahead: preflight.ahead,
      behind: preflight.behind,
      reasons: preflight.reasons,
    } } : {}),
  };
}

export function manualOnly(project, reason) {
  return {
    ...project,
    status: 'manual-only',
    applied: false,
    current: false,
    deferred: false,
    manualOnly: true,
    reason,
  };
}

export function publicFetch(fetch) {
  return {
    attempted: fetch?.attempted === true,
    ok: fetch?.ok === true,
    remote: String(fetch?.remote || ''),
    error: fetch?.attempted === true && fetch?.ok !== true ? 'fetch failed; details omitted from persistent device status' : '',
  };
}

export function gitReady(result) {
  return result?.fetch?.attempted === true && result.fetch.ok === true && result.ready === true
    && result.state === 'ready' && result.detached === false && Boolean(result.upstream)
    && Boolean(parseGitHubRemote(result.remote))
    && Boolean(result.head) && Boolean(result.upstreamSha) && result.head === result.upstreamSha
    && result.dirty === false && result.ahead === 0 && result.behind === 0;
}

export function updaterOwnedDirtyGitReady(result) {
  return result?.fetch?.attempted === true && result.fetch.ok === true
    && result.unborn !== true && result.detached === false && Boolean(result.branch)
    && Boolean(result.upstream) && Boolean(result.upstreamRemote) && result.remoteTopologyValid === true
    && Boolean(parseGitHubRemote(result.remote))
    && result.dirty === true && result.ahead === 0 && result.behind === 0
    && Boolean(result.head) && Boolean(result.upstreamSha) && result.head === result.upstreamSha;
}

export function locallyUnchanged(result, baseline) {
  return result?.state === 'ready' && result.ready === true && result.detached === false && Boolean(result.upstream)
    && Boolean(result.head) && Boolean(result.upstreamSha) && result.head === result.upstreamSha
    && Boolean(baseline.head) && Boolean(baseline.upstreamSha) && baseline.head === baseline.upstreamSha
    && result.dirty === false && result.ahead === 0 && result.behind === 0
    && result.head === baseline.head
    && result.upstreamSha === baseline.upstreamSha
    && result.upstream === baseline.upstream;
}

export function summarize(actions) {
  return (actions || []).reduce((result, action) => {
    result[action.action] = (result[action.action] || 0) + 1;
    return result;
  }, {});
}

export function changedByActions(actionSummary) {
  return ['copy', 'delete', 'write', 'create', 'update', 'run']
    .some((key) => Number(actionSummary?.[key] || 0) > 0);
}

// Applying template bytes is not settlement. A project that tracks devrules/ in
// Git but whose HEAD still records an older template than its working copy
// carries uncommitted template residue until its own workflow settles it.
export function committedTemplateState(projectPath) {
  let worktreeVersion = null;
  try {
    worktreeVersion = JSON.parse(fs.readFileSync(path.join(projectPath, 'devrules', 'template.json'), 'utf8')).version || null;
  } catch {
    // No readable working-copy instance.
  }
  let tracked = false;
  let committedVersion = null;
  try {
    const text = execFileSync('git', ['-C', projectPath, 'show', 'HEAD:devrules/template.json'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    });
    tracked = true;
    committedVersion = JSON.parse(text).version || null;
  } catch {
    // devrules/ is not tracked at HEAD (or HEAD is unreadable).
  }
  return { tracked, committedVersion, worktreeVersion, lagging: tracked && Boolean(worktreeVersion) && committedVersion !== worktreeVersion };
}

export function repositorySettlement(changed, templateState = null) {
  return changed || templateState?.lagging ? 'pending-project-workflow' : 'not-required';
}

export function appliedActions(actions) {
  return (actions || []).filter((action) => action?.mode === 'applied');
}


export function locallyAtBaseline(result, baseline) {
  return result?.unborn !== true && result.detached === false && Boolean(result.branch)
    && Boolean(result.upstream) && result.ahead === 0 && result.behind === 0
    && Boolean(result.head) && Boolean(result.upstreamSha) && result.head === result.upstreamSha
    && result.head === baseline.head && result.upstreamSha === baseline.upstreamSha
    && result.branch === baseline.branch && result.upstream === baseline.upstream;
}
