import { scopeRoutingPrompt } from '../../hooks/prompt-routing-scope.mjs';
import { mentionsSkillName } from '../../hooks/skill-dispatch.mjs';

export function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const SKILL_ROUTING_STOP_TOKENS = new Set([
  'and',
  'for',
  'from',
  'help',
  'need',
  'please',
  'that',
  'the',
  'this',
  'use',
  'used',
  'using',
  'want',
  'with',
  '一个',
  '一些',
  '使用',
  '帮我',
  '帮助',
  '想要',
  '这个',
  '这些',
  '那个',
  '那些',
  '需要',
  '进行',
]);

export function inferSkillCategories(name, description, options = {}) {
  const { fallbackGeneral = true } = options;
  const text = `${name} ${description}`.toLowerCase();
  const categories = [];
  const add = (category, pattern) => {
    if (pattern.test(text)) categories.push(category);
  };
  add('ios', /\bios\b|swift|swiftui|iphone|ipad|mobile|\u79fb\u52a8/);
  add('web', /web|frontend|react|next|vite|html|css|\u7f51\u9875|\u524d\u7aef/);
  add('python', /python|py\b|django|fastapi/);
  add('content', /content|writer|writing|novel|story|\u6587\u7ae0|\u5199\u4f5c|\u5c0f\u8bf4|\u5185\u5bb9|\u6587\u5b66|\u77ed\u7bc7|\u6545\u4e8b/);
  add('video', /video|remotion|animation|film|\u89c6\u9891|\u52a8\u753b/);
  add('ai', /\bai\b|\bagents?\b|llm|prompt|model|\u667a\u80fd|\u4ee3\u7406|\u63d0\u793a\u8bcd/);
  add('design', /design|\bui\b|\bux\b|visual|frontend|figma|screens?|pages?|\u8bbe\u8ba1|\u754c\u9762|\u9875\u9762/);
  add('security', /security|audit|vulnerability|\u5b89\u5168|\u5ba1\u8ba1/);
  add('automation', /automation|workflow|batch|orchestration|sync|registry|devrules|\u81ea\u52a8\u5316|\u5de5\u4f5c\u6d41|\u540c\u6b65|\u8de8\u8bbe\u5907|\u591a\u8bbe\u5907|\u89c4\u5219\u6cbb\u7406/);
  add('architecture', /architecture|architect|refactor|modular|boundary|\u67b6\u6784|\u6cbb\u7406|\u91cd\u6784|\u6a21\u5757|\u8fb9\u754c/);
  add('game', /game|godot|unity|unreal|\u6e38\u620f|\u73a9\u6cd5|\u5173\u5361/);
  add('data', /data|analytics|spreadsheet|sql|database|\u6570\u636e|\u5206\u6790/);
  add('docs', /docs|document|pdf|presentation|\u6587\u6863|\u8bf4\u660e/);
  return categories.length
    ? uniqueSorted(categories)
    : (fallbackGeneral ? ['general'] : []);
}

function tokenizeText(text) {
  const value = String(text || '').toLowerCase();
  const tokens = [];
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('und', { granularity: 'word' });
    for (const item of segmenter.segment(value)) {
      const token = item.segment.trim();
      if (item.isWordLike && token.length >= 2) tokens.push(token);
      if (tokens.length >= 80) break;
    }
  } else {
    tokens.push(...value
      .replace(/[^\p{L}\p{N}\u4e00-\u9fff]+/gu, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 2)
      .slice(0, 80));
  }
  return uniqueSorted(tokens);
}

function routingTokens(text) {
  return tokenizeText(text).filter((token) => !SKILL_ROUTING_STOP_TOKENS.has(token));
}

export function inferSkillKeywords(name, description, categories) {
  const tokens = tokenizeText(`${name} ${description}`);
  return uniqueSorted([
    ...categories,
    ...tokens.filter((token) => token.length <= 24).slice(0, 18),
  ]).slice(0, 24);
}

const ROUTE_SCOPE_BOUNDARY = /[，。；;！？!?\n]/u;
const NEGATED_ROUTE_SCOPE_PREFIX = /(?:不要|无需|无须|不得|不再|不必|不应|不需要|不改变|不修改|不推进|不批准|不评估|不吸收|不审计|不引入|不涉及|不包含|不进行|禁止|避免|别|勿|\b(?:without|do not|does not|don't|doesn't|not|never|must not|should not|need not)\b)[^，。；;！？!?\n]{0,16}$/iu;

function routeMatchIsNegated(query, matchIndex) {
  const prefix = String(query || '').slice(Math.max(0, matchIndex - 48), matchIndex);
  const clausePrefix = prefix.split(ROUTE_SCOPE_BOUNDARY).at(-1) || '';
  return NEGATED_ROUTE_SCOPE_PREFIX.test(clausePrefix);
}

function routePatternMatches(patterns, query, options = {}) {
  for (const pattern of patterns || []) {
    try {
      const regex = new RegExp(pattern, options.ignoreNegated ? 'giu' : 'iu');
      if (!options.ignoreNegated) {
        if (regex.test(query)) return true;
        continue;
      }
      for (const match of String(query || '').matchAll(regex)) {
        if (!routeMatchIsNegated(query, match.index || 0)) return true;
      }
    } catch {
      // Inventory validation owns malformed-pattern reporting. A recommendation
      // query must stay read-only and fail closed for an invalid hint.
    }
  }
  return false;
}

function applicabilityForQuery(skill, query) {
  const queryText = String(query || '').toLowerCase();
  const skillText = `${skill.name} ${skill.description}`.toLowerCase();
  const invocation = String(skill.invocation || `$${skill.name}`).toLowerCase();
  const explicitlyInvoked = mentionsSkillName(queryText, invocation)
    || mentionsSkillName(queryText, `$${String(skill.name || '').toLowerCase()}`);
  const explicitInvocationOnly = /use only when (?:the )?user invokes|only use when (?:the )?user invokes|仅当用户(?:明确)?调用|只在用户(?:明确)?调用/u.test(skillText);
  if (
    explicitInvocationOnly
    && !explicitlyInvoked
  ) {
    return { applicable: false, excludedBy: 'negative-scope:explicit-invocation' };
  }
  if (
    !explicitlyInvoked
    && routePatternMatches(skill.route?.negative, queryText, { ignoreNegated: true })
  ) {
    return { applicable: false, excludedBy: 'negative-scope:route-hint' };
  }
  if (
    skill.namespace === 'cloudflare'
    && !/cloudflare|workers?|pages?|wrangler|durable objects?|d1|r2|workers? ai|vectorize|hyperdrive|tunnel|waf|ddos/u.test(queryText)
  ) {
    return { applicable: false, excludedBy: 'negative-scope:cloudflare' };
  }
  if (
    skill.namespace === 'sites'
    && !/websites?|web pages?|landing pages?|dashboard|portal|tracker|hub|网站|网页|落地页|仪表盘|门户/u.test(queryText)
  ) {
    return { applicable: false, excludedBy: 'negative-scope:sites' };
  }
  if (
    skill.namespace === 'visualize'
    && !/visuali[sz]|diagram|chart|graph|plot|map|simulator|interactive tool|可视化|图表|图形|地图|模拟器|交互工具/u.test(queryText)
  ) {
    return { applicable: false, excludedBy: 'negative-scope:visualize' };
  }
  if (
    skill.namespace === 'figma'
    && skill.name === 'figma-code-connect'
    && !/code connect|component mapping|figma component|\.figma\.(?:ts|js)|组件映射/u.test(queryText)
  ) {
    return { applicable: false, excludedBy: 'negative-scope:figma-code-connect' };
  }
  if (
    skill.name === 'review-agent'
    && !/review-agent|review agent|subagent|sub-agent|another agent|code review|review (?:the )?(?:diff|change|commit|code)|审查(?:代码|变更|提交|diff)|评审(?:代码|变更|提交|diff)|子\s*agent|另一个\s*agent/u.test(queryText)
  ) {
    return { applicable: false, excludedBy: 'negative-scope:delegated-review' };
  }
  const engineeringGovernance = /devops|agent|workflow|rule|policy|script|test|architecture|refactor|governance|pipeline|ci\/cd|开发流程|工作流|规则|策略|脚本|测试|架构|重构|治理|门禁/u.test(queryText);
  if (!engineeringGovernance) return { applicable: true, excludedBy: '' };
  const contentIntent = /rewrite|edit (?:the )?text|writing|writer|copywriting|article|story|tone|humanize|文案|文章|写作|改写|润色|小说|故事|文本|语气|机器味/u.test(queryText);
  const contentSkill = skill.categories.includes('content')
    && /humaniz|writer|writing|copy|article|story|content|文本|写作|文案|文章|小说|故事/u.test(skillText);
  if (contentSkill && !contentIntent) {
    return { applicable: false, excludedBy: 'negative-scope:content' };
  }
  const designIntent = /design|ui|ux|visual|figma|layout|motion|animation|设计|界面|视觉|布局|动效|动画/u.test(queryText);
  const productSurfaceIntent = /app|application|ios|swiftui|screen|page|product|应用|页面|产品/u.test(queryText);
  const designSkill = skill.categories.includes('design')
    && /design|ui|ux|visual|figma|impeccable|界面|视觉|设计/u.test(skillText);
  if (designSkill && !designIntent && !productSurfaceIntent) {
    return { applicable: false, excludedBy: 'negative-scope:design' };
  }
  return { applicable: true, excludedBy: '' };
}

export function scoreSkillForQuery(skill, query) {
  const queryText = scopeRoutingPrompt(query).activePrompt.toLowerCase();
  const applicability = applicabilityForQuery(skill, queryText);
  if (!applicability.applicable) {
    return { score: 0, reasons: [], excludedBy: applicability.excludedBy };
  }
  const queryTokens = routingTokens(queryText);
  const nameTokens = tokenizeText(skill.name);
  const queryCategories = inferSkillCategories('', queryText, { fallbackGeneral: false });
  const haystack = `${skill.name} ${skill.description} ${skill.keywords.join(' ')} ${skill.categories.join(' ')}`.toLowerCase();
  let score = 0;
  const reasons = [];
  if (routePatternMatches(skill.route?.positive, queryText)) {
    score += 24;
    reasons.push('route:positive');
  } else if (routePatternMatches(skill.route?.fallback, queryText)) {
    score += 12;
    reasons.push('route:fallback');
  }
  for (const token of queryTokens) {
    const nameMatch = nameTokens.some((nameToken) => (
      nameToken === token
      || (Math.min(nameToken.length, token.length) >= 4
        && (nameToken.startsWith(token) || token.startsWith(nameToken)))
    ));
    if (nameMatch) {
      score += 8;
      reasons.push(`name:${token}`);
    } else if (skill.keywords.some((keyword) => keyword.toLowerCase() === token)) {
      score += 4;
      reasons.push(`keyword:${token}`);
    } else if (haystack.includes(token)) {
      score += 2;
      reasons.push(`text:${token}`);
    }
  }
  for (const category of queryCategories) {
    if (skill.categories.includes(category)) {
      score += 6;
      reasons.push(`category:${category}`);
    }
  }
  if (
    score > 0
    && (
      skill.surface === 'codex'
      || skill.surface.startsWith('codex-')
      || skill.surfaces.includes('codex')
    )
  ) {
    score += 1;
  }
  return { score, reasons: uniqueSorted(reasons).slice(0, 8), excludedBy: '' };
}

export function selectRecommendationCandidates(entries) {
  const lexicalMatches = entries.filter((entry) => (
    entry.reasons.some((reason) => !reason.startsWith('category:'))
  ));
  return lexicalMatches.length ? lexicalMatches : entries;
}
