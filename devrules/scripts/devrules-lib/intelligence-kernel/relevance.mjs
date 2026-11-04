export const MAX_INTELLIGENCE_QUERY_TOKENS = 2048;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is',
  'it', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'with', 'add', 'new',
  'feature', 'devrules', 'system', 'ability', 'capability', 'module', 'rule',
  '功能', '新增', '增加', '一个', '这个', '系统', '能力', '模块', '规则', '可以',
  '需要', '进行', '以及', '并且', '实现', '优化', '帮助', '我们', '我的',
]);

function cjkNgrams(sequence) {
  const values = [sequence];
  for (const size of [2, 3, 4]) {
    for (let index = 0; index <= sequence.length - size; index += 1) {
      values.push(sequence.slice(index, index + size));
    }
  }
  return values;
}

export function tokenizeIntelligenceText(value, options = {}) {
  const maxTokens = Number.isSafeInteger(options.maxTokens)
    ? Math.max(1, options.maxTokens)
    : MAX_INTELLIGENCE_QUERY_TOKENS;
  const normalized = String(value || '').normalize('NFKC')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  const tokens = new Set();
  outer: for (const match of normalized.matchAll(/[a-z0-9]+|[\u3400-\u9fff]+/gu)) {
    const raw = match[0];
    const expanded = /^[\u3400-\u9fff]+$/u.test(raw) ? cjkNgrams(raw) : [raw];
    for (const token of expanded) {
      if (token.length < 2 || STOP_WORDS.has(token)) continue;
      tokens.add(token);
      if (tokens.size >= maxTokens) break outer;
    }
  }
  return tokens;
}

function overlap(query, target) {
  if (!query.size || !target.size) return { intersection: 0, coverage: 0, jaccard: 0 };
  let intersection = 0;
  for (const token of query) if (target.has(token)) intersection += 1;
  return {
    intersection,
    coverage: intersection / query.size,
    jaccard: intersection / (query.size + target.size - intersection),
  };
}

function scoreOverlap(query, target) {
  const metrics = overlap(query, target);
  return Math.min(1, Number(((metrics.coverage * 0.58) + (metrics.jaccard * 0.42)).toFixed(4)));
}

function matchClass(score) {
  if (score >= 0.82) return 'exact';
  if (score >= 0.42) return 'partial';
  if (score >= 0.16) return 'adjacent';
  return 'none';
}

export function rankRelevantCapabilities(proposal, repository, options = {}) {
  const queryText = [
    proposal.request, proposal.intent, proposal.problem,
    ...(proposal.expectedOutcomes || []),
  ].join(' ');
  const query = tokenizeIntelligenceText(queryText, {
    maxTokens: options.maxQueryTokens || MAX_INTELLIGENCE_QUERY_TOKENS,
  });
  const normalizedQuery = queryText.normalize('NFKC').toLowerCase();
  const ranked = [];
  for (const module of repository.modules) {
    const baseText = [
      module.id, module.owner, module.summary,
      ...module.archetypes,
      ...module.activationRoutes, ...module.activationCommands,
    ].join(' ');
    const explicitModule = normalizedQuery.includes(module.id.toLowerCase());
    const explicitDiscoveryTerm = module.discoveryTerms.some((term) => (
      normalizedQuery.includes(term.normalize('NFKC').toLowerCase())
    ));
    const capabilities = module.capabilities.length
      ? module.capabilities
      : [`module.${module.id}@1`];
    for (const capability of capabilities) {
      const explicitCapability = normalizedQuery.includes(capability.toLowerCase());
      let score = scoreOverlap(
        query,
        tokenizeIntelligenceText(`${baseText} ${capability}`, { maxTokens: 512 }),
      );
      if (explicitCapability) score = 1;
      else if (explicitModule || explicitDiscoveryTerm) score = Math.max(score, 0.72);
      const match = matchClass(score);
      if (match === 'none' && options.includeNone !== true) continue;
      ranked.push({
        id: capability,
        moduleId: module.id,
        owner: module.owner,
        match,
        score,
        summary: module.summary || module.id,
      });
    }
  }
  return ranked
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, options.limit || 24);
}
