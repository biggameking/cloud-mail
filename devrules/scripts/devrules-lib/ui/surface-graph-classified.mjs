import { buildProductSurfaceGraph as buildLegacyProductSurfaceGraph } from './surface-graph.mjs';
import { stableHash, stableJson, uniqueStrings } from './support.mjs';
import {
  UI_CLASSIFICATION_BASES,
  UI_DATA_MODES,
  UI_EXPOSURE_LEVELS,
  UI_SURFACE_AUDIENCES,
  UI_SURFACE_LANES,
  UI_TECHNICAL_DETAIL_POLICIES,
} from './work-product.mjs';

export async function buildProductSurfaceGraph(repoPath, config) {
  const built = await buildLegacyProductSurfaceGraph(repoPath, config);
  const overrides = new Map((config.surfaceOverrides || []).map((item) => [item.id, item]));
  let changed = false;
  const nodes = built.graph.nodes.map((node) => {
    const override = overrides.get(node.id);
    if (!override || override.surfacePolicySchemaVersion !== 1) return node;
    changed = true;
    const policy = {
      surfacePolicySchemaVersion: 1,
      lane: String(override.lane || ''),
      audiences: uniqueStrings(override.audiences || []),
      technicalDetailPolicy: String(override.technicalDetailPolicy || ''),
      exposure: String(override.exposure || ''),
      dataMode: String(override.dataMode || ''),
      visibleProductObjects: uniqueStrings(override.visibleProductObjects || []),
      hiddenImplementationConcepts: uniqueStrings(override.hiddenImplementationConcepts || []),
      classificationBasis: String(override.classificationBasis || 'explicit'),
    };
    built.graph.issues.push(...validatePolicy(node.id, policy));
    return { ...node, ...policy };
  });
  if (!changed) return built;
  built.graph.nodes = nodes;
  built.graph.surfaceDigest = `sha256:${stableHash(stableJson({ nodes, edges: built.graph.edges }))}`;
  built.graph.issues = sortIssues(built.graph.issues);
  built.graph.summary = {
    ...built.graph.summary,
    blockers: built.graph.issues.filter((item) => item.level === 'blocker').length,
    reviews: built.graph.issues.filter((item) => item.level === 'review').length,
    classifiedSurfaces: nodes.filter((node) => node.surfacePolicySchemaVersion === 1).length,
  };
  return built;
}

function validatePolicy(surfaceId, policy) {
  const issues = [];
  enumIssue(issues, surfaceId, policy, 'lane', UI_SURFACE_LANES);
  enumIssue(issues, surfaceId, policy, 'technicalDetailPolicy', UI_TECHNICAL_DETAIL_POLICIES);
  enumIssue(issues, surfaceId, policy, 'exposure', UI_EXPOSURE_LEVELS);
  enumIssue(issues, surfaceId, policy, 'dataMode', UI_DATA_MODES);
  enumIssue(issues, surfaceId, policy, 'classificationBasis', UI_CLASSIFICATION_BASES);
  if (!policy.audiences.length || policy.audiences.some((item) => !UI_SURFACE_AUDIENCES.includes(item))) {
    issues.push(issue(
      'invalid_surface_policy_audience',
      surfaceId,
      'Explicit UI surface policy requires one or more supported target audiences.',
    ));
  }
  if (policy.technicalDetailPolicy === 'primary'
    && !policy.audiences.some((item) => ['developer', 'operator', 'support_agent'].includes(item))) {
    issues.push(issue(
      'invalid_primary_technical_surface_audience',
      surfaceId,
      'Technical detail can be primary only when the declared target audience operates that detail as its real work object.',
    ));
  }
  return issues;
}

function enumIssue(issues, surfaceId, policy, field, allowed) {
  if (!allowed.includes(policy[field])) {
    issues.push(issue(
      `invalid_surface_policy_${field}`,
      surfaceId,
      `Explicit UI surface policy ${field} must be one of: ${allowed.join(', ')}.`,
    ));
  }
}

function issue(code, surfaceId, message) {
  return {
    code,
    level: 'blocker',
    surfaceId,
    message,
    protectedClaim: 'classified product-surface graph',
  };
}

function sortIssues(issues) {
  return [...issues].sort((left, right) => (
    String(left.level).localeCompare(String(right.level))
    || String(left.code).localeCompare(String(right.code))
    || String(left.path || '').localeCompare(String(right.path || ''))
    || String(left.surfaceId || '').localeCompare(String(right.surfaceId || ''))
  ));
}
