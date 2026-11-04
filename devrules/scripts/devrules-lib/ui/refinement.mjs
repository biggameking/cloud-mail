import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { scopeRoutingPrompt } from '../../../hooks/prompt-routing-scope.mjs';
import { resolveSafeRepoPath, stableJson } from './support.mjs';
import { rasterDimensions } from './visual-production-media.mjs';

// Detection asks for diagnosis, not permission to change product scope.
export const UI_DISSATISFACTION_PATTERNS = [
  '(?:UI|界面|页面|视觉|设计语言).{0,32}(?:不满意|不好看|难看|丑|不统一|不一致|没设计感|没有设计感|缺乏设计感|没有效果|反复调整|总在调|不符合.*标准)',
  '(?:不满意|不好看|难看|不统一|不一致).{0,24}(?:UI|界面|页面|视觉|设计语言)',
  '\\b(?:UI|interface|screens?|pages?|visual design)\\b.{0,48}\\b(?:ugly|generic|inconsistent|unpolished|disappointing|unsatisfactory)\\b',
  '\\b(?:unhappy|dissatisfied)\\b.{0,40}\\b(?:UI|interface|screens?|visual design)\\b',
];
const AXES = ['consistency', 'aesthetics'];
const REMEDIES = ['standard', 'shared-owner', 'composition', 'asset-production', 'interaction', 'platform'];
const text = (value) => typeof value === 'string' && value.trim().length > 0;
const list = (value) => Array.isArray(value) ? value : [];
const bound = (value) => value && text(value.path) && /^sha256:[a-f0-9]{64}$/.test(value.sha256 || '');
const issue = (code, message) => ({ code: `ui_refinement_${code}`, level: 'blocker', message });

export function isUiDissatisfaction(value) {
  const { activePrompt } = scopeRoutingPrompt(value);
  return UI_DISSATISFACTION_PATTERNS.some((pattern) => new RegExp(pattern, 'iu').test(activePrompt));
}

export function refinementFields(input) {
  return Object.hasOwn(input, 'uiRefinement') ? { uiRefinement: structuredClone(input.uiRefinement) } : {};
}

export function validateUiRefinement(contract, graph) {
  if (!contract) return [];
  const feedback = list(contract.feedbackLedger).filter((entry) => !['superseded', 'resolved'].includes(entry.disposition));
  const required = isUiDissatisfaction(contract.objective) || feedback.some((entry) => isUiDissatisfaction(entry.statement));
  const plan = contract.uiRefinement;
  if (plan === undefined) return required ? [issue('missing', 'Current UI dissatisfaction requires a two-axis diagnosis before visual implementation.')] : [];
  if (!plan || Array.isArray(plan) || plan.schemaVersion !== 1) return [issue('invalid', 'uiRefinement requires schemaVersion 1.')];
  const errors = [];
  const add = (code, message) => errors.push(issue(code, message));
  if (!['affected', 'product'].includes(plan.scope)) add('scope', 'Choose affected or product scope from the active request.');
  if (!text(plan.trigger) || !text(plan.reflection)) add('reflection', 'Preserve the user complaint and explain why previous execution failed or which cause remains unproven.');
  if (!bound(plan.standard) || !['retain', 'refine', 'establish'].includes(plan.standardDecision)) add('standard', 'Bind the actual project standard and its retain/refine/establish decision.');
  if (!text(plan.direction)) add('direction', 'State observable project-specific visual direction, separately from token consistency.');
  if (graph && (graph.authority?.mode !== 'project_native' || !list(graph.authority?.paths).includes(plan.standard?.path))) add('standard_not_active', 'Bind the diagnosis to the active project-native standard or semantic theme owner; activate it before UI implementation.');
  const surfaces = new Set(list(contract.scope?.surfaceIds));
  const sourcePaths = new Set(list(contract.scope?.sourcePaths));
  if (plan.scope === 'product' && graph) {
    const missing = graph.nodes.filter((node) => node.id !== 'product.root'
      && ['route', 'screen', 'shell', 'logical'].includes(node.kind) && !surfaces.has(node.id));
    if (missing.length) add('product_scope_incomplete', `Product-wide refinement must cover discovered surfaces: ${missing.map(({ id }) => id).join(', ')}. Narrow the claim explicitly if a surface cannot be observed.`);
  }
  for (const axis of AXES) {
    const check = plan.axes?.[axis];
    if (!['issue', 'sound'].includes(check?.status) || !text(check?.observation)
      || !list(check?.evidence).length || list(check?.evidence).some((item) => !bound(item))) {
      add('axis_unobserved', `Inspect ${axis} independently using hash-bound baseline renders and concrete observations.`);
    }
  }
  if (!Array.isArray(plan.findings)) add('findings', 'Record findings, including an explicit empty array only when no issue was demonstrated.');
  const ids = new Set();
  const criteria = new Map([...list(contract.acceptanceCriteria), ...list(contract.regressionRisks)].map((item) => [item.id, item]));
  for (const finding of list(plan.findings)) {
    if (!finding || !text(finding.id) || ids.has(finding.id)) { add('finding_identity', 'Every finding needs a unique stable id.'); continue; }
    ids.add(finding.id);
    if (!AXES.includes(finding.axis) || !REMEDIES.includes(finding.remedy)
      || !text(finding.cause) || !text(finding.action) || !text(finding.regressionCheck)) {
      add('finding_incomplete', `Finding ${finding.id} needs cause, selected remedy, implementation action and a project-native recurrence check.`);
    }
    if (!list(finding.ownerPaths).length || list(finding.ownerPaths).some((item) => !text(item))) add('owner_missing', `Finding ${finding.id} must name shared standard/component/asset owners, not a cosmetic page-local patch.`);
    if (list(finding.ownerPaths).some((owner) => !sourcePaths.has(owner))) add('owner_outside_scope', `Finding ${finding.id} must bind implementation owners inside the current task source scope.`);
    if (graph) {
      const owners = graph.nodes.filter((node) => node.kind === 'component' && list(node.sourcePaths).some((p) => list(finding.ownerPaths).includes(p)));
      const missing = graph.nodes.filter((node) => list(node.componentIds).some((id) => owners.some((owner) => owner.id === id)) && (!surfaces.has(node.id) || !list(finding.surfaceIds).includes(node.id)));
      if (missing.length) add('shared_consumers_missing', `Finding ${finding.id} omits discovered consumers: ${missing.map(({id}) => id).join(', ')}.`);
    }
    if (!list(finding.surfaceIds).length || list(finding.surfaceIds).some((id) => !surfaces.has(id))) add('consumer_scope', `Finding ${finding.id} must include affected owner consumers inside the task scope.`);
    if (!list(finding.criterionRefs).length || list(finding.criterionRefs).some((id) => !criteria.has(id))) add('criterion_unbound', `Finding ${finding.id} must bind current acceptance or regression criteria.`);
    if (!list(finding.criterionRefs).some((id) => list(criteria.get(id)?.evidenceDimensions).includes('visual'))) add('visual_criterion_missing', `Finding ${finding.id} needs rendered visual acceptance; source conformance alone cannot close it.`);
    if (finding.remedy === 'asset-production' && !list(contract.visualProduction?.regions).some((region) => list(finding.surfaceIds).includes(region.surfaceId))) add('asset_route_missing', `Finding ${finding.id} must use the existing visualProduction route and sample gate.`);
  }
  for (const axis of AXES) {
    if (plan.axes?.[axis]?.status === 'issue' && !list(plan.findings).some((item) => item?.axis === axis)) add('issue_without_action', `${axis} has an issue but no actionable finding.`);
    if (plan.axes?.[axis]?.status === 'sound' && list(plan.findings).some((item) => item?.axis === axis)) add('axis_contradiction', `${axis} cannot be sound while its findings remain in scope.`);
  }
  if (!list(plan.findings).length && !text(plan.noChangeReason)) add('no_change_unproven', 'A no-change diagnosis must explain how the observed evidence resolves the complaint.');
  return errors;
}

export function validateRefinementContinuity(previous, current) {
  if (!previous?.uiRefinement) return [];
  if (!current.uiRefinement) return [issue('history_dropped', 'Do not remove an existing UI diagnosis to bypass its findings.')];
  const errors = [];
  const ids = new Set(list(current.uiRefinement.findings).map((item) => item?.id));
  if (list(previous.uiRefinement.findings).some((item) => !ids.has(item?.id))) errors.push(issue('finding_dropped', 'Keep prior diagnosed findings and their acceptance links during the task.'));
  if (stableJson(previous.uiRefinement) !== stableJson(current.uiRefinement) && !text(current.uiRefinement.revisionReason)) errors.push(issue('revision_unexplained', 'Explain a changed diagnosis, standard, direction or rollout scope before reactivation.'));
  return errors;
}

export async function validateRefinementArtifacts(repo, contract) {
  const plan = contract?.uiRefinement;
  if (!plan) return [];
  const errors = validateUiRefinement(contract);
  if (errors.length) return errors;
  for (const [kind, artifact] of [['standard', plan.standard], ...AXES.flatMap((axis) => plan.axes[axis].evidence.map((item) => ['baseline', item]))]) {
    try {
      const file = await resolveSafeRepoPath(repo, artifact.path, `UI refinement ${kind}`);
      const bytes = await fs.readFile(file);
      if (`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` !== artifact.sha256) errors.push(issue('artifact_stale', `Current ${kind} bytes differ from the diagnosis: ${artifact.path}.`));
      if (kind === 'baseline') {
        const size = rasterDimensions(bytes);
        if (!size || size.width <= 1 || size.height <= 1) errors.push(issue('baseline_invalid', 'Baseline evidence must be a usable rendered capture, not prose or a tracking pixel.'));
      }
    } catch (error) { errors.push(issue('artifact_unavailable', error.message)); }
  }
  for (const finding of plan.findings) {
    for (const owner of finding.ownerPaths) {
      try { const file = await resolveSafeRepoPath(repo, owner, 'UI refinement owner'); await fs.access(file); }
      catch (error) { errors.push(issue('owner_unavailable', error.message)); }
    }
  }
  return errors;
}
