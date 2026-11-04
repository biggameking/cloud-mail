import fs from 'node:fs/promises';
import path from 'node:path';

import { classifyDeferredEscalation, deferredEscalationThresholds } from './deferred-escalation.mjs';
import { inspectGitCoordinationInventory, runGit } from './git-repository.mjs';

const SEVERITY_ORDER = Object.freeze({ none: 0, advisory: 1, violation: 2, blocked: 3 });
const DEFAULT_SCAN_LIMIT = 500;
const HEAD_REVISION = 'HEAD';

export function severityAtLeast(severity, threshold) {
  return (SEVERITY_ORDER[severity] ?? 0) >= (SEVERITY_ORDER[threshold] ?? 0);
}

export function worstSeverity(findings) {
  return findings.reduce(
    (worst, finding) => (severityAtLeast(finding.severity, worst) ? finding.severity : worst),
    'none',
  );
}

function finding(id, severity, fields) {
  return { id, severity, ...fields };
}

function normalizeList(values) {
  const list = Array.isArray(values) ? values : values ? [values] : [];
  return list.map((value) => String(value).trim()).filter(Boolean);
}

/**
 * Classify a Git coordination inventory against
 * `rules/git-topology-minimization.md`.
 *
 * This is the machine-side counterpart to the rule's prose. The rule already
 * declared `enforcement: hard` while its recorded evidence basis only asserted
 * that the rule *text* exists, so a month-long topology violation could sit
 * undetected. Everything here is read-only classification of observed facts;
 * nothing switches branches, removes worktrees, or mutates a repository.
 *
 * An incomplete inventory is reported as `blocked`, never as "no violations":
 * an audit that cannot see the repository must not claim it is clean.
 */
export function classifyTopologyViolations(inventory, options = {}) {
  const findings = [];
  if (!inventory || typeof inventory !== 'object') {
    return [finding('topology/inventory-unavailable', 'blocked', {
      subject: 'repository',
      reason: 'Git coordination inventory could not be produced, so topology cannot be judged.',
      evidence: [],
      action: 'Resolve the repository access problem, then re-run the observation.',
    })];
  }
  const approvedWorktrees = new Set(normalizeList(options.approvedWorktrees).map((entry) => path.resolve(entry)));
  const approvedBranches = new Set(normalizeList(options.approvedBranches));
  const worktrees = Array.isArray(inventory.worktrees) ? inventory.worktrees : [];

  if (inventory.complete !== true) {
    findings.push(finding('topology/inventory-incomplete', 'blocked', {
      subject: 'repository',
      reason: 'The Git coordination inventory is incomplete, so the topology verdict would be unsound.',
      evidence: (inventory.errors || []).map((entry) => String(entry)),
      action: 'Repair the reported inventory errors before accepting a topology verdict.',
    }));
  }

  for (const worktree of worktrees) {
    const label = worktree.path || '(unresolved worktree path)';
    if (!worktree.current) {
      const approved = approvedWorktrees.has(path.resolve(worktree.path || ''));
      if (worktree.prunable) {
        findings.push(finding('topology/unusable-worktree', 'blocked', {
          subject: label,
          reason: 'This linked worktree is marked prunable, which is the signature of a worktree whose administrative directory or object store is gone.',
          evidence: [`prunable=${String(worktree.prunable)}`, `branch=${worktree.branch || ''}`],
          action: 'Inspect and preserve any local-only content, then remove the worktree with the non-force operation.',
        }));
      } else if (!approved) {
        findings.push(finding('topology/unregistered-linked-worktree', 'violation', {
          subject: label,
          reason: 'A linked worktree exists without a recorded justification. The rule permits one only when justified branches must also stay checked out, built, or tested concurrently.',
          evidence: [`branch=${worktree.branch || ''}`, `detached=${String(worktree.detached === true)}`],
          action: 'Record the justification (why trunk is insufficient, lane owner, base commit, reuse reason, integration order), or remove the worktree non-force.',
        }));
      }
      if (worktree.dirty) {
        findings.push(finding('topology/dirty-linked-worktree', 'violation', {
          subject: label,
          reason: 'A linked worktree holds uncommitted changes; a worktree must not be used to park or hide a dirty tree.',
          evidence: [`dirtyCount=${worktree.dirtyCount || 0}`],
          action: 'Attribute the changes to their owner and settle them in the existing worktree, or preserve them explicitly before removal.',
        }));
      }
    } else if (worktree.detached) {
      findings.push(finding('topology/detached-head', 'violation', {
        subject: label,
        reason: 'The primary worktree has a detached HEAD, so ordinary development is not on the configured default branch.',
        evidence: [`head=${worktree.head || ''}`],
        action: 'Check out the configured default branch, preserving any uncommitted bytes first.',
      }));
    }
    if (worktree.operations?.length) {
      findings.push(finding('topology/unfinished-operation', 'blocked', {
        subject: label,
        reason: 'An interrupted Git operation is present; committing or restructuring around it would destroy the recovery state.',
        evidence: worktree.operations.map((operation) => String(operation)),
        action: 'Finish or abort the interrupted operation deliberately before any other Git action.',
      }));
    }
  }

  const unpublished = Array.isArray(inventory.branches)
    ? inventory.branches.filter((branch) => !branch.current && (
      branch.ahead > 0 || (!branch.upstream && !branch.remoteReachable)
    ))
    : [];
  const unapproved = unpublished.filter((branch) => !approvedBranches.has(String(branch.branch || '')));
  if (unapproved.length) {
    findings.push(finding('topology/unpublished-branch', 'violation', {
      subject: 'local refs',
      reason: 'Local branches hold work that is not reachable from a remote, beyond the recorded lane inventory.',
      evidence: unapproved.map((branch) => `${branch.branch} ahead=${branch.ahead || 0} upstream=${branch.upstream || 'none'}`),
      action: 'Publish through the delivery lane, or record the branch as an approved lane with its owner and integration order.',
    }));
  }

  const stashCount = Number(inventory.stashCount || 0);
  if (stashCount > 0) {
    findings.push(finding('topology/detached-stash', 'advisory', {
      subject: 'local refs',
      reason: 'Stashes exist and are invisible to the branch inventory; long-lived stashes are unowned work.',
      evidence: [`stashCount=${stashCount}`],
      action: 'Attribute each stash to a task and either publish or drop it explicitly.',
    }));
  }

  return findings;
}

/**
 * Derive the line-ending declaration from the repository itself rather than
 * hard-coding it, so the detector follows the repository instead of drifting
 * from it.
 */
export async function readLineEndingDeclaration(repoPath) {
  const declared = await runGit(repoPath, ['config', '--get', 'core.autocrlf'], { allowFailure: true });
  const attributesPath = path.join(path.resolve(repoPath), '.gitattributes');
  let text = '';
  try {
    text = await fs.readFile(attributesPath, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    return {
      attributesPath, present: false, lfExtensions: [], hasTextAuto: false,
      autocrlf: declared.ok ? declared.stdout : '',
    };
  }
  const lfExtensions = [];
  let hasTextAuto = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.some((part) => part === 'text=auto' || part === 'text')) hasTextAuto = true;
    if (!parts.some((part) => part === 'eol=lf')) continue;
    const pattern = parts[0];
    if (!pattern.startsWith('*.')) continue;
    lfExtensions.push(pattern.slice(1));
  }
  return {
    attributesPath, present: true, hasTextAuto,
    lfExtensions: [...new Set(lfExtensions)].sort(),
    autocrlf: declared.ok ? declared.stdout : '',
  };
}

/**
 * Detect files tracked in the repository whose committed bytes still contain
 * carriage returns even though the repository declares LF for their extension.
 *
 * This is renormalization debt, not a working-copy style preference: the bytes
 * are already in the object database. Because the declaration cannot rewrite
 * existing blobs, this debt keeps regenerating cross-device "dirty" noise and
 * can mask genuine unpublished work. Detection is read-only; the repair is a
 * coordinated `git add --renormalize` (see the companion documentation).
 */
export async function detectLineEndingDebt(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const limit = Number.isFinite(options.limit) && options.limit > 0 ? options.limit : DEFAULT_SCAN_LIMIT;
  const declaration = await readLineEndingDeclaration(repo);
  const findings = [];

  if (!declaration.present) {
    findings.push(finding('line-endings/declaration-missing', 'violation', {
      subject: '.gitattributes',
      reason: 'The repository has no .gitattributes, so nothing prevents a Windows checkout from committing CRLF bytes into shared history.',
      evidence: [`autocrlf=${declaration.autocrlf || 'unset'}`],
      action: 'Add a repository-level line-ending declaration before the next cross-device publication.',
    }));
    return {
      declaration, files: [], truncated: false, excludedByAttribute: [], excludedByAttributeCount: 0,
      scannedExtensions: [], findings, severity: worstSeverity(findings),
    };
  }
  if (!declaration.lfExtensions.length) {
    findings.push(finding('line-endings/no-lf-extension-declared', 'advisory', {
      subject: '.gitattributes',
      reason: 'The declaration does not pin LF for any extension, so text files may still be committed with CRLF bytes.',
      evidence: [`hasTextAuto=${String(declaration.hasTextAuto)}`],
      action: 'Declare the LF extensions the repository actually shares across devices.',
    }));
    return {
      declaration, files: [], truncated: false, excludedByAttribute: [], excludedByAttributeCount: 0,
      scannedExtensions: [], findings, severity: worstSeverity(findings),
    };
  }

  const pathspecs = declaration.lfExtensions.map((extension) => `*${extension}`);
  const candidateCap = limit * 4;
  const grep = await runGit(repo, [
    'grep', '-I', '-l', '--fixed-strings', '--no-color', '\r', HEAD_REVISION, '--', ...pathspecs,
  ], { allowFailure: true, trimOutput: false });

  if (!grep.ok) {
    findings.push(finding('line-endings/detection-unavailable', 'blocked', {
      subject: HEAD_REVISION,
      reason: 'CRLF bytes could not be detected in the committed tree, so line-ending debt is unknown rather than absent.',
      evidence: [String(grep.stderr || '').split(/\r?\n/)[0] || 'git grep failed'],
      action: 'Run the detector in a repository where `git grep` over the committed tree is available.',
    }));
    return {
      declaration, files: [], truncated: false, excludedByAttribute: [],
      scannedExtensions: declaration.lfExtensions, findings, severity: worstSeverity(findings),
    };
  }

  const candidates = String(grep.stdout || '').split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => line.includes(':'))
    .map((line) => line.slice(line.indexOf(':') + 1).trim())
    .filter(Boolean)
    .sort();
  const candidateTruncated = candidates.length > candidateCap;
  const bounded = candidates.slice(0, candidateCap);

  // A `.gitattributes` extension pattern is a first filter, not the verdict.
  // Later patterns win, and this repository deliberately marks some trees
  // `-text` (for example vendored Skill libraries), so a CRLF blob under such a
  // tree is intended bytes, not debt. Ask Git for the resolved attributes
  // instead of guessing from the pattern list.
  let excludedByAttribute = [];
  let attributable = bounded;
  if (bounded.length) {
    const attributes = await runGit(repo, [
      'check-attr', 'text', 'eol', '--', ...bounded,
    ], { allowFailure: true, trimOutput: false });
    if (!attributes.ok) {
      findings.push(finding('line-endings/attribute-resolution-unavailable', 'blocked', {
        subject: '.gitattributes',
        reason: 'Resolved Git attributes could not be read, so CRLF bytes cannot be separated from deliberately unnormalized files.',
        evidence: [String(attributes.stderr || '').split(/\r?\n/)[0] || 'git check-attr failed'],
        action: 'Re-run where `git check-attr` is available; until then treat the line-ending verdict as unknown.',
      }));
      return {
        declaration, files: [], truncated: true, excludedByAttribute: [],
        excludedByAttributeCount: 0, excludedExtensions: [],
        scannedExtensions: declaration.lfExtensions, findings, severity: worstSeverity(findings),
      };
    }
    const resolved = new Map();
    for (const line of String(attributes.stdout || '').split(/\r?\n/)) {
      const match = /^(.*): (text|eol): (.*)$/.exec(line);
      if (!match) continue;
      const entry = resolved.get(match[1]) || {};
      entry[match[2]] = match[3];
      resolved.set(match[1], entry);
    }
    attributable = [];
    for (const file of bounded) {
      const entry = resolved.get(file) || {};
      const normalizes = (entry.text === 'set' || entry.text === 'auto') && entry.eol === 'lf';
      if (normalizes) attributable.push(file);
      else excludedByAttribute.push(file);
    }
  }

  // A contradictory declaration is itself a defect: if an extension declares
  // LF but a later pattern marks the tree `-text`, those files sit outside
  // normalization entirely, so every device may rewrite them and produce
  // cross-device end-of-line churn that has nothing to do with real work.
  const lfExtensions = new Set(declaration.lfExtensions);
  const excludedExtensions = [...new Set(excludedByAttribute
    .map((file) => path.extname(file).toLowerCase())
    .filter((extension) => lfExtensions.has(extension)))].sort();
  if (excludedExtensions.length) {
    findings.push(finding('line-endings/contradictory-declaration', 'advisory', {
      subject: '.gitattributes',
      reason: `The declaration pins LF for ${excludedExtensions.join(', ')} but a later pattern marks these paths -text, which removes them from normalization. Their committed CRLF bytes are intended, yet every device is free to rewrite them, which is how cross-device end-of-line noise is produced.`,
      evidence: excludedByAttribute.slice(0, 10),
      excludedExtensions,
      count: excludedByAttribute.length,
      action: 'Decide one way per tree: mark genuinely text trees `text eol=lf` so bytes are pinned, or keep `-text` and record why local tooling must not rewrite them.',
    }));
  }

  const truncated = candidateTruncated || attributable.length > limit;
  const files = attributable.slice(0, limit);
  if (files.length) {
    findings.push(finding('line-endings/crlf-in-committed-blob', 'violation', {
      subject: HEAD_REVISION,
      reason: 'Committed bytes contain carriage returns in files Git resolves to LF. The declaration cannot rewrite existing blobs, so this debt persists until an explicit renormalization and keeps regenerating cross-device "dirty" noise.',
      evidence: files.slice(0, 20),
      count: attributable.length,
      truncated,
      action: 'Schedule a coordinated `git add --renormalize` window with every device that writes this repository, then verify the working tree is clean on each device.',
    }));
  }
  return {
    declaration, files, truncated,
    excludedByAttribute: excludedByAttribute.slice(0, 20),
    excludedByAttributeCount: excludedByAttribute.length,
    excludedExtensions,
    scannedExtensions: declaration.lfExtensions,
    findings, severity: worstSeverity(findings),
  };
}

/**
 * Aggregate a deferred-authority ledger read-only. The ledger's own report
 * already carries escalations; this exists so a single convergence view can be
 * produced without running the update lane.
 */
export async function readDeferredEscalations(ledgerPath, options = {}) {
  const filePath = path.resolve(ledgerPath);
  const now = (options.now || (() => new Date()))().toISOString();
  const thresholds = deferredEscalationThresholds(options);
  let ledger;
  try {
    ledger = JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return { ledgerPath: filePath, available: false, escalations: [] };
    return {
      ledgerPath: filePath, available: false, escalations: [],
      issue: `device commit ledger could not be read: ${error.message}`,
    };
  }
  const entries = ledger?.repositories && typeof ledger.repositories === 'object'
    ? Object.values(ledger.repositories) : [];
  const escalations = entries.map((entry) => {
    const escalation = classifyDeferredEscalation({
      status: entry.status, deferredSince: entry.deferredSince, now, thresholds,
    });
    return {
      repositoryKey: entry.repositoryKey || '',
      id: entry.id,
      label: entry.label,
      status: entry.status,
      deferredSince: escalation.deferredSince || String(entry.deferredSince || ''),
      level: escalation.level,
      applicable: escalation.applicable,
      ageHours: escalation.ageHours,
      deadline: escalation.deadline,
      overdueByHours: escalation.overdueByHours,
      message: escalation.message,
    };
  });
  return { ledgerPath: filePath, available: true, escalations, checkedAt: now, thresholds };
}

/**
 * Report the declared enforcement of the topology rule against the evidence
 * this module now supplies. This is a structural observation about governance
 * honesty, not a judgement of any other check.
 */
export async function inspectTopologyRuleEvidence(repoPath, options = {}) {
  const relative = options.rulePath || path.join('rules', 'git-topology-minimization.md');
  const rulePath = path.resolve(repoPath, relative);
  let text = '';
  try {
    text = await fs.readFile(rulePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { rulePath, present: false };
    throw error;
  }
  const field = (name) => (new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(text)?.[1] || '').trim();
  return {
    rulePath,
    present: true,
    enforcement: field('enforcement'),
    evidenceBasis: field('evidence_basis'),
    maturity: field('maturity'),
  };
}

/**
 * Produce one convergence verdict for a repository: topology, line-ending
 * debt, and the machine-side evidence for a rule that declares `hard`.
 */
export async function inspectAuthorityConvergence(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const inventory = await inspectGitCoordinationInventory(repo);
  const findings = classifyTopologyViolations(inventory, options);
  const lineEndings = await detectLineEndingDebt(repo, options);
  findings.push(...lineEndings.findings);

  const rule = await inspectTopologyRuleEvidence(repo, options);
  if (rule.present && rule.enforcement === 'hard') {
    findings.push(finding('topology/rule-declared-hard-machine-check-attached', 'advisory', {
      subject: path.relative(repo, rule.rulePath) || rule.rulePath,
      reason: 'This rule declares `enforcement: hard`; this observation is the machine-side check for it, so the declaration is now attached to an executable verdict rather than only to the rule text.',
      evidence: [`evidence_basis=${rule.evidenceBasis || 'unrecorded'}`],
      action: 'Attach this observation to the rule’s enforcement path so a violation is surfaced, not merely detectable.',
    }));
  }

  const escalations = options.ledgerPath
    ? await readDeferredEscalations(options.ledgerPath, options)
    : { available: false, escalations: [] };

  const deferredGate = (escalations.escalations || [])
    .some((entry) => ['overdue', 'blocking', 'unclassified'].includes(entry.level)) || escalations.issue
    ? 'hold' : 'open';
  const agedEpisodes = (escalations.escalations || [])
    .filter((entry) => ['overdue', 'blocking'].includes(entry.level));
  if (agedEpisodes.length) {
    findings.push(finding('authority/deferred-episode-escalated', 'violation', {
      subject: agedEpisodes.map((entry) => entry.id || entry.repositoryKey).join(', '),
      reason: 'A deferred authority episode has outlived its review window without a disposition. The device update lane already recorded this state on every run; an unescalated deferred state is how a divergence rests for weeks.',
      evidence: agedEpisodes.map((entry) => `${entry.id} ${entry.level} since ${entry.deferredSince || 'unrecorded'}`),
      action: 'Integrate the local authority work through the delivery lane, or record an explicit abandonment decision, and require the final ahead/behind to be 0/0.',
    }));
  }
  const unknownEpisodes = (escalations.escalations || []).filter((entry) => entry.level === 'unclassified');
  if (unknownEpisodes.length || escalations.issue) {
    findings.push(finding('authority/deferred-episode-unclassified', 'blocked', {
      subject: unknownEpisodes.map((entry) => entry.id || entry.repositoryKey).join(', ') || escalations.ledgerPath,
      reason: escalations.issue || 'A deferred authority episode has no verified start time; publication cannot treat its age as fresh.',
      evidence: unknownEpisodes.map((entry) => `${entry.id} since ${entry.deferredSince || 'unrecorded'}`),
      action: 'Inspect and reconcile the mutable authority; keep local-only work available while publication waits for verified state.',
    }));
  }

  const publicationBlockers = findings.filter((entry) => severityAtLeast(entry.severity, 'violation'));
  return {
    schemaVersion: 1,
    kind: 'devrules-authority-convergence',
    repo,
    checkedAt: (options.now || (() => new Date()))().toISOString(),
    inventory: {
      complete: inventory.complete === true,
      errors: inventory.errors || [],
      worktreeCount: (inventory.worktrees || []).length,
      branchCount: (inventory.branches || []).length,
      stashCount: inventory.stashCount || 0,
      unpublishedBranchCount: inventory.unpublishedBranchCount || 0,
      dirtyLinkedWorktreeCount: inventory.dirtyLinkedWorktreeCount || 0,
      inventoryDigest: inventory.inventoryDigest || '',
    },
    lineEndings: {
      declaration: lineEndings.declaration,
      scannedExtensions: lineEndings.scannedExtensions,
      files: lineEndings.files,
      excludedByAttribute: lineEndings.excludedByAttribute || [],
      excludedByAttributeCount: lineEndings.excludedByAttributeCount || 0,
      excludedExtensions: lineEndings.excludedExtensions || [],
      truncated: lineEndings.truncated,
    },
    deferredAuthority: {
      available: escalations.available === true,
      ledgerPath: escalations.ledgerPath || '',
      escalations: escalations.escalations || [],
      publicationGate: deferredGate,
    },
    rule,
    findings,
    severity: worstSeverity(findings),
    // The composite publication verdict: repository findings and the deferred
    // episode are different failure modes but both make remote publication from
    // this authority indefensible.
    publicationReadiness: publicationBlockers.length || deferredGate === 'hold' ? 'hold' : 'open',
  };
}
