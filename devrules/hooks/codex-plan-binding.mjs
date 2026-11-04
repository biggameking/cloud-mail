import fs from 'node:fs/promises';
import path from 'node:path';
import { sha } from './workflow-liveness-contract.mjs';

const ENTRIES = ['docs/source-of-truth-registry.md', 'memory/project-truth.md', 'devrules/memory/project-truth.md', 'AGENTS.md'];
const REF = /(?:`|\]\()([a-zA-Z0-9_][a-zA-Z0-9_./-]*\.(?:md|json))(?:`|\))/gu;
const safeRef = (value) => typeof value === 'string' && value.length < 300 && /^[\w./-]+\.(?:md|json)$/u.test(value)
  && !path.isAbsolute(value) && !value.split('/').some((part) => ['..', '.', ''].includes(part));
async function read(repo, ref) {
  if (!safeRef(ref)) return null;
  const root = await fs.realpath(repo); const target = path.join(root, ref);
  if (await fs.realpath(target).catch(() => '') !== target) return null;
  const stat = await fs.stat(target).catch(() => null);
  if (!stat?.isFile() || stat.size > 2 * 1024 * 1024) return null;
  const text = await fs.readFile(target, 'utf8');
  let json; try { json = JSON.parse(text); } catch { /* project-native Markdown is valid */ }
  return { ref, text, json, digest: `sha256:${sha(text)}` };
}
function receipt(text) {
  const matches = [...String(text).matchAll(/<devrules-plan-source\s+authority-ref="([^"]+)"\s+plan-ref="([^"]+)"\s+progress-ref="([^"]+)"\s*\/>/gu)];
  return matches.length === 1 ? { authorityRef: matches[0][1], planRef: matches[0][2], progressRef: matches[0][3] } : null;
}
async function owners(repo) {
  const records = new Map(); const queue = [...ENTRIES];
  while (queue.length && records.size < 32) {
    const ref = queue.shift(); if (records.has(ref)) continue;
    const doc = await read(repo, ref); if (!doc) continue;
    records.set(ref, doc);
    // Follow declared owners, not a repository walk or summaries generated from a DAG.
    if (doc.text.length <= 128 * 1024) for (const match of doc.text.matchAll(REF)) {
      if (!records.has(match[1]) && !queue.includes(match[1]) && queue.length < 64) queue.push(match[1]);
    }
  }
  return records;
}
function declared(authority, ref) { return authority?.ref === ref || [...(authority?.text || '').matchAll(REF)].some((match) => match[1] === ref); }
function nativeState(plan, progress) {
  if (!Array.isArray(plan?.items) || !progress?.itemStates || !plan.baselineId || plan.baselineId !== progress.baselineId) return null;
  const ids = plan.items.map((item) => item.id);
  if (!ids.length || ids.length > 4096 || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) return null;
  const verified = ids.filter((id) => progress.itemStates[id]?.status === 'verified'
    && Array.isArray(progress.itemStates[id].evidenceRefs) && progress.itemStates[id].evidenceRefs.length > 0);
  const gates = Object.values(progress.gateStates || {});
  const requiredGates = [...new Set(plan.items.flatMap((item) => item.entryGates || []))];
  const requiredGatesPassed = requiredGates.every((id) => progress.gateStates?.[id]?.status === 'passed');
  return { verified, total: ids.length, terminal: verified.length === ids.length && requiredGatesPassed && gates.every((gate) => gate.status === 'passed') };
}

// Store source references and acceptance checkpoints only. The native files own
// all product criteria, dependencies, status and gates; never copy their graph.
export async function inspectCodexPlan(repo, text, prior = null) {
  const explicit = receipt(text); const records = await owners(repo);
  let selected = explicit || prior && { authorityRef: prior.authorityRef, planRef: prior.planRef, progressRef: prior.progressRef };
  if (!selected) {
    const plans = [...records.values()].filter((doc) => Array.isArray(doc.json?.items));
    const states = [...records.values()].filter((doc) => doc.json?.itemStates);
    if (plans.length === 1 && states.length === 1) {
      const authority = [...records.values()].find((doc) => declared(doc, plans[0].ref) && declared(doc, states[0].ref));
      if (authority) selected = { authorityRef: authority.ref, planRef: plans[0].ref, progressRef: states[0].ref };
    }
  }
  if (!selected) return { status: 'reconciliation-required', reason: 'missing-or-ambiguous-native-owners' };
  const authority = records.get(selected.authorityRef);
  if (!authority || !declared(authority, selected.planRef) || !declared(authority, selected.progressRef)) {
    return { status: 'reconciliation-required', reason: 'unregistered-plan-owner' };
  }
  const plan = await read(repo, selected.planRef); const progress = await read(repo, selected.progressRef);
  if (!plan || !progress) return { status: 'reconciliation-required', reason: 'source-unavailable' };
  const native = nativeState(plan.json, progress.json);
  if ((plan.json?.items || progress.json?.itemStates) && !native) return { status: 'reconciliation-required', reason: 'inconsistent-native-plan' };
  const changed = prior && (prior.authorityDigest !== authority.digest || prior.planDigest !== plan.digest
    || prior.planRef !== plan.ref || prior.progressRef !== progress.ref);
  if (changed && !explicit) return { status: 'reconciliation-required', reason: 'canonical-plan-changed' };
  return { status: 'bound', ...selected, authorityDigest: authority.digest, planDigest: plan.digest,
    progressDigest: progress.digest, native, reconciledChange: Boolean(changed), explicit: Boolean(explicit) };
}

// The first plan instruction: bound owner pointers, or how to recover them.
export function codexPlanOwnerGuidance(binding) {
  return binding?.status === 'bound' ? `Canonical owners: authority=${binding.authorityRef}; plan=${binding.planRef}; progress=${binding.progressRef}. Read these files; a round/Goal label is not a native work-item ID.` : 'Reconcile the existing project documentation owners before advancing phases. Read AGENTS.md, the source-of-truth registry and approved requirements; recover the complete finite plan and actual current position. Reuse and repair the existing planning owner. If none exists, select one owner within the existing documentation system and register it; do not create a parallel roadmap/backlog.';
}

export function codexPlanInstructions(binding) {
  return [
    codexPlanOwnerGuidance(binding),
    'Use project-native status/next commands when documented. Select only dependency-ready authorized work; retain all gates, accepted decisions, user invariants and host limits. An unverified/ambiguous dependency requires reconciliation, never a guessed next numeric phase.',
    'Bind the registered owners by recording the private receipt <devrules-plan-source authority-ref="docs/source-of-truth-registry.md" plan-ref="actual-native-plan-path" progress-ref="actual-native-progress-path" /> with the devrules workflow receipt command, never in the reply. Record it again after reconciling a changed plan. These are references, not a replacement plan.',
    'At a phase exit update the existing progress/evidence owner as its contract permits. Include artifact:repo-relative-file.md/json in progress evidence when available. A fresh Goal or renamed phase alone is not evidence. Whole-initiative completion requires the authoritative terminal criteria and gates, not completion of one rolling phase.',
  ].join('\n');
}

export async function codexPlanProgress(repo, binding, prior, state, evidenceRefs = []) {
  if (binding.status !== 'bound') return { metadata: prior || null, fingerprint: '' };
  const samePlan = prior && prior.planDigest === binding.planDigest && prior.authorityDigest === binding.authorityDigest;
  const verified = (binding.native?.verified || []).map((id) => `sha256:${sha(id)}`).sort();
  const old = new Set(prior?.creditedItemRefs || verified);
  const progressed = samePlan && verified.some((ref) => !old.has(ref));
  const creditedItemRefs = [...new Set([...old, ...verified])].sort();
  const artifacts = [];
  for (const ref of evidenceRefs.filter((item) => item.startsWith('artifact:')).slice(0, 16)) {
    const doc = await read(repo, ref.slice(9)); if (doc) artifacts.push(doc.digest);
  }
  const metadata = { authorityRef: binding.authorityRef, planRef: binding.planRef, progressRef: binding.progressRef,
    authorityDigest: binding.authorityDigest, planDigest: binding.planDigest, creditedItemRefs,
    // Retain the last verified native-plan checkpoint across replans.
    progressCheckpoint: progressed ? state.progress.continuationCount : prior?.progressCheckpoint || 0 };
  return { metadata, advanced: progressed, fingerprint: `sha256:${sha({ verified: creditedItemRefs, artifacts: artifacts.sort() })}` };
}
