import crypto from 'node:crypto';
import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';

const MIN_CANDIDATE_SCORE = 10;
const AMBIGUITY_DELTA = 6;
const SKILL_METADATA_CACHE = new WeakMap();

const PROFILE_FALLBACKS = Object.freeze({
  'creative-writing': { defaultSkill: 'jax-ai-short-story-writer', pattern: /小说|故事|网文|短篇|长篇|fiction|novel|story/iu },
  frontend: { defaultSkill: 'ui-visual-quality', pattern: /前端|网页|网站|页面|界面|web ?app|landing page|react|vue|frontend/iu },
  'game-production': { defaultSkill: 'plan-game-production', pattern: /游戏|玩法|关卡|战斗系统|数值系统|game production|game design/iu },
  investment: { defaultSkill: 'investment-research', pattern: /投资|股票|公司研究|行业研究|基本面|财报|组合|investment|portfolio|earnings/iu },
  media: { defaultSkill: 'ai-multimodal', pattern: /图片|图像|音频|视频|多模态|转码|剪辑|字幕|image|audio|video|multimodal|ffmpeg/iu },
});

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'for', 'from',
  'how', 'i', 'in', 'is', 'it', 'my', 'of', 'on', 'or', 'please', 'the', 'this',
  'to', 'use', 'user', 'want', 'with', 'you', '任务', '使用', '可以', '如何', '我们',
  '我的', '这个', '进行', '需要',
]);

const ROUTE_HINTS = Object.freeze({
  'agent-reach': {
    positive: /(?:github\.com|x\.com|twitter\.com|reddit\.com|youtube\.com|youtu\.be|bilibili\.com|xiaohongshu\.com|v2ex\.com|linkedin\.com)|\b(?:browse|internet|look up|research|search online|web search|xiaohongshu|xhs|twitter|reddit|v2ex|linkedin|youtube|github|rss)\b|全网|联网|网上|搜索|调研|浏览器查|查找公开资料|(?:^|[\s，。！？,!?])查一下|搜搜|看看大家怎么评价|有什么讨论|小红书|推特|B站|哔哩哔哩|领英|小宇宙|雪球/iu,
    fallback: /\b(?:latest news|recent reports?|what(?:'s| is) new)\b|(?:查|找|了解|看看|追踪|跟进).{0,24}(?:最近|最新|报道|新闻|消息|资料|信息|动态|进展|公开)|(?:最近|最新).{0,20}(?:报道|新闻|消息|资料|信息|动态|进展)/iu,
    negative: /\b(?:codebase|local|rg)\b|\b(?:current|this|local)\s+(?:repo|repository)\b|代码库|本地文件|仓库内|文件搜索|总结|分析|吸收|内化|公众号文章|(?:下载|保存).{0,12}(?:视频|youtube|b站)|(?:视频|youtube|b站).{0,12}(?:下载|保存)/iu,
  },
  'article-internalizer': {
    positive: /https?:\/\/|(?:总结|分析|吸收|内化).*(?:文章|网页|链接|公众号)|(?:文章|网页|链接|公众号).*(?:总结|分析|吸收|内化)|summari[sz]e.*(?:article|page|url)|(?:article|page|url).*summari[sz]e/iu,
    fallback: /https?:\/\/|(?:打开|读一下|看看).{0,16}(?:文章|网页|页面|链接|网址|这篇)|(?:article|page|url).{0,20}(?:open|read|inspect)|(?:open|read|inspect).{0,20}(?:article|page|url)/iu,
    negative: /(?:github\.com|x\.com|twitter\.com|reddit\.com|youtube\.com|youtu\.be|bilibili\.com|xiaohongshu\.com|v2ex\.com|linkedin\.com)|clone|pixel|复刻|还原|界面|截图/iu,
  },
  'code-reviewer': {
    positive: /\bcode review\b|review[^\n]{0,40}\b(?:code|commit|diff|patch|pr)\b|代码审计|代码评审|审查.*(?:代码|变更|提交)|评审.*(?:代码|变更|提交)/iu,
    fallback: /(?:帮我|请)?.{0,8}(?:看看|检查|过一下).{0,16}(?:代码|改动|变更|diff|提交)|(?:inspect|check).{0,24}(?:code|diff|patch|commit)/iu,
  },
  'find-skills': {
    positive: /\b(?:discover|find|install|search for) (?:an? )?skills?\b|有没有.*(?:skills?|技能)|安装.*(?:skills?|技能)|找.*(?:skills?|技能)|技能市场|发现.*(?:skills?|技能)/iu,
    fallback: /有没有.{0,24}(?:专门的)?(?:工具|能力|工作流).{0,16}(?:可以|能|处理|完成)|需要.{0,16}(?:专门的)?(?:工具|能力|工作流)/iu,
    negative: /目录|索引|治理|去重|一致性|封印|manifest|profile/iu,
  },
  'jax-skill-index': {
    positive: /\bskills? (?:catalog|cost|governance|index|manifest|profile|registry)\b|\b(?:catalog|govern|index|manage|optimi[sz]e) skills?\b|默认加载.*skills?|skills?.*(?:默认加载|按需加载|成本|目录|索引|治理|去重|一致性|封印|配置)|技能(?:目录|索引|治理|去重|一致性|封印|配置|按需加载|默认加载)/iu,
    fallback: /skills?.{0,20}(?:怎么|如何|优化|整理|管理)|技能.{0,20}(?:怎么|如何|优化|整理|管理)/iu,
  },
  'mcp-management': {
    positive: /\bmcp\b|model context protocol|模型上下文协议/iu,
  },
  'long-novel-framework': {
    positive: /(?:长篇|长篇小说|长篇故事).{0,28}(?:规划|构思|灵感|从零|开始|总纲|卷纲|章纲|世界观|人物弧|黄金三章)|(?:规划|构思|灵感|总纲|卷纲|章纲|世界观|人物弧).{0,28}(?:长篇|长篇小说|长篇故事)|\b(?:plan|outline|develop)\b.{0,30}\bnovel\b/iu,
    fallback: /长篇小说|长篇故事|\blong[- ]form (?:novel|fiction)\b/iu,
  },
  'jax-novel-creation': {
    positive: /(?:(?:已有|现有|当前).{0,16})?(?:长篇|小说|项目).{0,28}(?:续写|继续写|恢复|检查点|章节生产|连续性|人物状态|时间线|伏笔跟踪)|(?:续写|继续写|恢复|检查点|章节生产|连续性|人物状态|时间线|伏笔跟踪).{0,28}(?:长篇|小说|项目)|\b(?:resume|continue|checkpoint|recover)\b.{0,30}\b(?:novel|fiction project)\b/iu,
    fallback: /长篇.{0,18}(?:持续创作|章节创作|项目管理)|(?:小说|故事).{0,18}(?:持续创作|章节创作)/iu,
  },
  'novel-package-workflow': {
    positive: /(?:小说|长篇|故事).{0,28}(?:素材包|材料包|打包|交付包|novel ?editor)|(?:素材包|材料包|打包|交付包|novel ?editor).{0,28}(?:小说|长篇|故事)|\bpackage\b.{0,24}\bnovel\b/iu,
    fallback: /小说.{0,18}(?:整理|交付|导出)|(?:整理|交付|导出).{0,18}小说/iu,
  },
  'short-story-writing': {
    positive: /(?:番茄|知乎|平台|市场|商业|网文).{0,20}(?:短篇|故事|小说)|(?:短篇|故事|小说).{0,24}(?:番茄|知乎|平台|市场|商业|网文|成稿|审校|返修|交付)|\b(?:market|platform|commercial)\b.{0,20}\bshort (?:story|fiction)\b/iu,
    fallback: /短篇网文|番茄短篇|知乎短篇/iu,
  },
  'jax-ai-short-story-writer': {
    positive: /(?:文学性|严肃文学|文学科幻|心理恐怖|实验性|投稿|比赛|主题|潜台词|开放性|余韵).{0,24}(?:短篇|故事|小说)|(?:短篇|故事|小说).{0,24}(?:文学性|严肃文学|文学科幻|心理恐怖|实验性|投稿|比赛|主题|潜台词|开放性|余韵)/iu,
    fallback: /(?:写|创作|构思).{0,16}(?:短篇|短篇小说|短故事)|\b(?:write|create)\b.{0,20}\bshort (?:story|fiction)\b/iu,
  },
  'ui-visual-quality': {
    positive: /(?:创建|开发|设计|实现|做).{0,20}(?:前端|网页|网站|页面|web ?app|landing page|react (?:app|page))|(?:前端|网页|网站|页面).{0,20}(?:创建|开发|设计|实现)|\b(?:build|create|design|implement)\b.{0,24}\b(?:frontend|web ?app|landing page|react (?:app|page))\b/iu,
    fallback: /前端界面|网站界面|网页设计|视觉质量|UI审美|frontend design|visual quality/iu,
  },
  // Legacy external skill id retained for route-hint migration and as an
  // activation alternative. New default UI routing is devrules-owned above.
  'frontend-design': {
    positive: /(?:创建|开发|设计|实现|做).{0,20}(?:前端|网页|网站|页面|web ?app|landing page|react (?:app|page))|(?:前端|网页|网站|页面).{0,20}(?:创建|开发|设计|实现)|\b(?:build|create|design|implement)\b.{0,24}\b(?:frontend|web ?app|landing page|react (?:app|page))\b/iu,
    fallback: /前端界面|网站界面|网页设计|frontend design/iu,
  },
  'backend-development': {
    positive: /(?:开发|实现|设计|构建).{0,20}(?:后端|接口|api|认证|数据库|微服务)|(?:后端|接口|api|认证|数据库|微服务).{0,20}(?:开发|实现|设计|构建)|\b(?:build|design|implement)\b.{0,24}\b(?:backend|api|authentication|microservice)\b/iu,
  },
  'web-frameworks': {
    positive: /\bnext\.?(?:js)?\b|\bturborepo\b|server components|app router|服务端渲染|全栈 web/iu,
  },
  'ui-styling': {
    positive: /\bshadcn\b|\btailwind\b|radix ui|设计系统|主题配色|dark mode|响应式布局/iu,
  },
  'plan-game-production': {
    positive: /(?:规划|策划|制作|生产).{0,20}(?:游戏|玩法|关卡|战斗|数值)|(?:游戏|玩法|关卡|战斗|数值).{0,20}(?:规划|策划|制作|生产)|\b(?:plan|design)\b.{0,20}\bgame production\b/iu,
    negative: /(?:运行|调度|恢复|接续|续跑|监控).{0,24}(?:已接受|现有|当前|多个|一批).{0,20}(?:工作包|执行包|游戏生产)|(?:production runtime|production queue|resume game production)/iu,
  },
  'run-game-production': {
    positive: /(?:运行|推进|调度|编排|接续|续跑|恢复|监控).{0,28}(?:游戏生产|游戏制作|生产窗口|工作包|执行包|里程碑)|(?:游戏生产|游戏制作|生产窗口|工作包|执行包|里程碑).{0,28}(?:运行|推进|调度|编排|接续|续跑|恢复|监控)|\b(?:run|operate|orchestrate|resume|recover|supervise)\b.{0,36}\b(?:game production|production queue|accepted packages?|game milestone)\b/iu,
    fallback: /CANDIDATE_READY|生产运行时|生产队列|工作包租约|事故恢复|跨会话接续|production runtime|production queue|lease recovery/iu,
    negative: /(?:规划|策划|设计).{0,20}(?:新游戏|游戏概念|完整方案)|(?:实现|编码|修复).{0,20}(?:单一|一个|当前).{0,12}(?:工作包|执行包)|(?:吸收|评估|审计).{0,24}(?:github|仓库|repository|外部工具)/iu,
  },
  'integrate-game-production-tools': {
    positive: /(?:游戏|game).{0,30}(?:github|仓库|repo|repository|开源).{0,30}(?:吸收|评估|审计|引入|集成|能力)|(?:吸收|评估|审计|引入|集成).{0,30}(?:游戏|game).{0,30}(?:github|仓库|repo|repository|开源)|(?:3d|三维|模型|blender).{0,30}(?:github|仓库|repo|repository|开源).{0,30}(?:吸收|评估|引入|工作流|模板)|\b(?:assess|absorb|audit|integrate)\b.{0,40}\b(?:game|3d)\b.{0,30}\b(?:repo|repository|tool|pipeline)\b/iu,
    fallback: /capability pack|能力包|外部能力绑定|游戏工具集成|(?:game production|游戏制作).{0,24}(?:tool|工具|pipeline|管线|repository|仓库)/iu,
    negative: /(?:实现|修复|编码).{0,20}(?:已接受|现有|当前).{0,20}(?:工作包|执行包)|(?:规划|策划).{0,20}(?:完整游戏|游戏制作项目)/iu,
  },
  'develop-game': {
    positive: /(?:开发|实现|编码|修复|重构|接入|制作).{0,24}(?:游戏|玩法|关卡|战斗|角色|游戏资产|游戏功能)|(?:游戏|玩法|关卡|战斗|角色|游戏资产|游戏功能).{0,24}(?:开发|实现|编码|修复|重构|接入|制作)|\b(?:implement|develop|fix|repair|refactor|integrate)\b.{0,32}\b(?:game|gameplay|level|combat|game asset)\b|\b(?:game|gameplay|level|combat|game asset)\b.{0,32}\b(?:implement|develop|fix|repair|refactor|integrate)\b/iu,
    fallback: /(?:godot|unity|unreal).{0,24}(?:实现|修复|开发|接入|implement|fix|develop|integrate)|(?:实现|修复|开发|接入|implement|fix|develop|integrate).{0,24}(?:godot|unity|unreal)/iu,
    negative: /规划|策划|总纲|生产系统|完整方案|(?:吸收|评估|审计|引入|integrate).{0,30}(?:github|仓库|repo|repository)|(?:github|仓库|repo|repository).{0,30}(?:吸收|评估|审计|引入|integrate)/iu,
  },
  'investment-research': {
    positive: /(?:投资|股票|公司|标的).{0,20}(?:研究|分析|价值|基本面)|(?:研究|分析).{0,20}(?:投资价值|股票|公司基本面)|\binvestment research\b/iu,
    negative: /行业|产业链|industry/iu,
  },
  'industry-research': {
    positive: /(?:行业|产业链).{0,20}(?:研究|分析|扫描)|(?:研究|分析).{0,20}(?:行业|产业链)|\bindustry research\b/iu,
  },
  'earnings-review': {
    positive: /财报(?:精读|分析|审阅)|业绩(?:报告|电话会).{0,12}(?:分析|复盘)|earnings review/iu,
  },
  'portfolio-review': {
    positive: /投资组合.{0,16}(?:复盘|审查|管理|分析)|(?:复盘|审查|管理).{0,16}投资组合|portfolio review/iu,
  },
  'financial-data': {
    positive: /财务数据.{0,16}(?:获取|核验|验证|交叉)|(?:获取|核验|验证).{0,16}财务数据|financial data/iu,
  },
  'media-processing': {
    positive: /\bffmpeg\b|imagemagick|(?:视频|音频|图片).{0,20}(?:转码|压缩|转换格式|裁剪|缩放|缩略图|批处理)|(?:转码|压缩|转换格式|缩略图).{0,20}(?:视频|音频|图片)/iu,
  },
  'ai-multimodal': {
    positive: /(?:分析|理解|识别|提取).{0,20}(?:图片|图像|音频|视频|pdf|文档)|(?:图片|图像|音频|视频|pdf|文档).{0,20}(?:分析|理解|识别|提取)|multimodal/iu,
  },
  'video-downloader': {
    positive: /(?:下载|保存).{0,16}(?:视频|youtube|b站)|(?:视频|youtube|b站).{0,16}(?:下载|保存)|video downloader/iu,
  },
  'humanizer-zh': {
    positive: /去除.{0,10}ai.{0,10}(?:味|痕迹)|(?:文本|文章|小说).{0,16}(?:更自然|人味|像人写的)|中文润色.{0,12}(?:自然|人味)/iu,
  },
  'jax-newmedia-writer': {
    positive: /(?:科技|crypto|ai).{0,16}(?:新媒体|公众号|爆款|病毒传播|文案)|(?:新媒体|公众号|爆款).{0,16}(?:科技|crypto|ai)/iu,
  },
  'reference-ui-reproduction': {
    positive: /pixel[- ]perfect|(?:screenshot|截图).*(?:clone|implement|reproduce|复刻|还原|实现)|(?:clone|reproduce|replicate|复刻|还原).*(?:screenshot|ui|界面|截图|website|web page|网页|网站|前端)|(?:https?:\/\/|线上网址|网页地址|existing website|live website|\bURL\b).{0,80}(?:clone|reproduce|replicate|复刻|还原|高保真)|高保真.*(?:ui|界面|网页|网站)/iu,
    fallback: /(?:照着|按照|参考).{0,16}(?:截图|界面|页面|设计图|网站|网址).{0,16}(?:做|实现|开发|复刻)|(?:做|实现|复刻).{0,16}(?:得|成).{0,8}(?:一样|相同)/iu,
    negative: /总结|分析文章|公众号/iu,
  },
});

export function builtinRouteHints() {
  const snapshot = {};
  for (const [skillId, hint] of Object.entries(ROUTE_HINTS)) {
    const entry = {};
    for (const field of ['positive', 'fallback', 'negative']) {
      if (hint[field]) entry[field] = hint[field].source;
    }
    snapshot[skillId] = entry;
  }
  return snapshot;
}

export function hasBuiltinRouteHints(skillId) {
  return Boolean(ROUTE_HINTS[String(skillId || '')]);
}

export function builtinProfileFallbacks() {
  const snapshot = {};
  for (const [profileId, fallback] of Object.entries(PROFILE_FALLBACKS)) {
    snapshot[profileId] = { defaultSkill: fallback.defaultSkill, pattern: fallback.pattern.source };
  }
  return snapshot;
}

const EXPLICIT_ONLY_PATTERN = /仅在用户明确调用|only (?:use|enable|invoke).{0,24}explicit|explicit invocation only/iu;
const ROUTE_PATTERN_LINE_MAX = 200;
const ROUTE_PATTERN_LINES_MAX = 24;

/** A skill whose own description restricts it to explicit invocation; it must never be auto-routed by a vague query. */
export function explicitOnlySkill(description) {
  return EXPLICIT_ONLY_PATTERN.test(String(description || ''));
}

/** Canonical digest for a dispatch query; identical queries share receipts and cache keys. */
export function skillQueryDigest(query) {
  return `sha256:${crypto.createHash('sha256').update(normalizedText(query)).digest('hex')}`;
}

function normalizedText(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function tokens(value) {
  const text = normalizedText(value);
  const result = new Set();
  for (const match of text.matchAll(/[a-z0-9][a-z0-9_-]*|[\u3400-\u9fff]+/gu)) {
    const token = match[0];
    if (/^[\u3400-\u9fff]+$/u.test(token)) {
      if (token.length <= 4) result.add(token);
      for (let index = 0; index < token.length - 1; index += 1) result.add(token.slice(index, index + 2));
      continue;
    }
    if (token.length >= 2 && !STOP_WORDS.has(token)) result.add(token);
  }
  return result;
}

/** Compiles the three route hint arrays; returns { ok: true, hints } or { ok: false, reason }. */
export function compileRouteHints(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) return { ok: false, reason: 'route hints must be an object' };
  const compiled = {};
  for (const field of ['positive', 'fallback', 'negative']) {
    const lines = route[field];
    if (lines === undefined || lines === null) continue;
    if (!Array.isArray(lines) || lines.some((line) => typeof line !== 'string')) {
      return { ok: false, reason: `route.${field} must be an array of strings` };
    }
    const patterns = [];
    for (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      if (text.length > ROUTE_PATTERN_LINE_MAX) return { ok: false, reason: `route.${field} line exceeds ${ROUTE_PATTERN_LINE_MAX} characters` };
      if (patterns.length >= ROUTE_PATTERN_LINES_MAX) return { ok: false, reason: `route.${field} exceeds ${ROUTE_PATTERN_LINES_MAX} lines` };
      patterns.push(text);
    }
    if (patterns.length) {
      try {
        compiled[field] = new RegExp(patterns.map((pattern) => `(?:${pattern})`).join('|'), 'iu');
      } catch (error) {
        return { ok: false, reason: `route.${field} does not compile (${error instanceof Error ? error.message : String(error)})` };
      }
    }
  }
  return { ok: true, hints: Object.keys(compiled).length ? compiled : null };
}

const ROUTE_SCOPE_BOUNDARY = /[，。；;！？!?\n]/u;
const NEGATED_ROUTE_SCOPE_PREFIX = /(?:不要|无需|无须|不得|不再|不必|不应|不需要|不改变|不修改|不推进|不批准|不评估|不吸收|不审计|不引入|不涉及|不包含|不进行|禁止|避免|别|勿|\b(?:without|do not|does not|don't|doesn't|not|never|must not|should not|need not)\b)[^，。；;！？!?\n]{0,16}$/iu;

function routeMatchIsNegated(queryText, matchIndex) {
  const prefix = String(queryText || '').slice(Math.max(0, matchIndex - 48), matchIndex);
  const clausePrefix = prefix.split(ROUTE_SCOPE_BOUNDARY).at(-1) || '';
  return NEGATED_ROUTE_SCOPE_PREFIX.test(clausePrefix);
}

function negativeHintMatches(patterns, queryText) {
  const candidates = patterns instanceof RegExp ? [patterns] : patterns || [];
  for (const pattern of candidates) {
    const regex = new RegExp(pattern.source, `${pattern.flags.replace(/[gy]/gu, '')}g`);
    for (const match of String(queryText || '').matchAll(regex)) {
      if (!routeMatchIsNegated(queryText, match.index || 0)) return true;
    }
  }
  return false;
}

function matchesHint(patterns, queryText) {
  if (patterns instanceof RegExp) return patterns.test(queryText);
  return Boolean(patterns?.some((pattern) => pattern.test(queryText)));
}

function cachedSkillMetadata(skill) {
  const cached = SKILL_METADATA_CACHE.get(skill);
  if (cached) return cached;
  const nameText = normalizedText(skill.name || skill.skillId).replace(/-/g, ' ');
  const metadata = {
    skillIdText: normalizedText(skill.skillId),
    nameText,
    nameTokens: tokens(nameText),
    descriptionTokens: tokens(skill.description),
  };
  SKILL_METADATA_CACHE.set(skill, metadata);
  return buildRouteMetadata(metadata, skill);
}

// Builtin ROUTE_HINTS store one RegExp per field; frontmatter route hints store
// an array of pattern lines. Both normalize to the array form here so scoring
// and compilation share one code path.
function normalizeRouteHints(route) {
  if (!route) return null;
  const normalized = {};
  for (const field of ['positive', 'fallback', 'negative']) {
    const value = route[field];
    if (value === undefined || value === null) continue;
    if (value instanceof RegExp) {
      normalized[field] = [value];
      continue;
    }
    if (Array.isArray(value) && value.every((line) => typeof line === 'string')) {
      normalized[field] = value.map((line) => line.trim()).filter(Boolean);
      continue;
    }
    return { invalid: `route.${field} is neither a RegExp nor an array of strings` };
  }
  return { route: Object.keys(normalized).length ? normalized : null };
}

function buildRouteMetadata(metadata, skill) {
  const frontmatterRoute = skill.route || null;
  const source = frontmatterRoute ? skill.hintsSource || 'frontmatter' : ROUTE_HINTS[skill.skillId] ? 'builtin' : 'none';
  const normalized = normalizeRouteHints(frontmatterRoute || ROUTE_HINTS[skill.skillId] || null);
  if (normalized?.invalid) {
    metadata.route = null;
    metadata.hints = null;
    metadata.routeSource = `invalid:${normalized.invalid}`;
    return metadata;
  }
  // Builtin entries already carry compiled RegExp instances; frontmatter hints
  // carry pattern lines that must compile here. Both end as compiled arrays.
  const route = normalized?.route || null;
  const needsCompile = route && Object.values(route).some((lines) => lines.some((line) => typeof line === 'string'));
  const compiled = needsCompile ? compileRouteHints(route) : { ok: true, hints: route };
  metadata.route = compiled.ok ? route : null;
  metadata.hints = compiled.ok ? compiled.hints : null;
  metadata.routeSource = compiled.ok ? source : `invalid:${compiled.reason}`;
  return metadata;
}

export function mentionsSkillName(text, name) {
  if (!name) return false;
  let offset = text.indexOf(name);
  while (offset >= 0) {
    const before = text[offset - 1] || '';
    const after = text[offset + name.length] || '';
    const identifierBefore = /[a-z0-9_./\\:-]/iu.test(before);
    const identifierAfter = /[a-z0-9_/\\:-]/iu.test(after)
      || (after === '.' && /[a-z0-9_-]/iu.test(text[offset + name.length + 1] || ''));
    if (!identifierBefore && !identifierAfter) return true;
    offset = text.indexOf(name, offset + name.length);
  }
  return false;
}

function candidateScore(skill, queryText, queryTokens) {
  const { skillIdText, nameText, nameTokens, descriptionTokens, hints } = cachedSkillMetadata(skill);
  const exactName = mentionsSkillName(queryText, skillIdText) || mentionsSkillName(queryText, nameText);
  const hintBlocked = negativeHintMatches(hints?.negative, queryText) && !exactName;
  const hintMatched = matchesHint(hints?.positive, queryText) && !hintBlocked;
  const hintFallbackMatched = matchesHint(hints?.fallback, queryText) && !hintBlocked && !hintMatched && !exactName;
  const profileFallback = !hintBlocked && !hintMatched && !hintFallbackMatched && !exactName
    ? (skill.profiles || []).find((profileId) => {
      const profile = PROFILE_FALLBACKS[profileId];
      return skill.activation === 'cold' && profile?.defaultSkill === skill.skillId && profile.pattern.test(queryText);
    })
    : '';
  const fallbackMatched = hintFallbackMatched || Boolean(profileFallback);
  let score = exactName ? 120 : 0;
  const reasons = exactName ? ['exact-name'] : [];
  if (hintMatched) {
    score += 80;
    reasons.push('intent-pattern');
  }
  if (fallbackMatched) {
    score += 12;
    reasons.push(profileFallback ? `profile-fallback:${profileFallback}` : 'fallback-pattern');
  }
  let overlap = 0;
  for (const token of queryTokens) {
    if (nameTokens.has(token)) {
      score += 10;
      overlap += 1;
    } else if (descriptionTokens.has(token)) {
      score += token.length >= 4 ? 4 : 2;
      overlap += 1;
    }
  }
  if (overlap) reasons.push(`metadata-overlap:${overlap}`);
  if (hintBlocked) reasons.push('negative-scope');
  const confidence = exactName || hintMatched ? 'high' : fallbackMatched ? 'candidate' : 'lexical';
  return {
    score: hintBlocked && !exactName ? Math.min(score, MIN_CANDIDATE_SCORE - 1) : score,
    reasons,
    confidence,
    exactName,
  };
}

function compactSkill(skill, score, reasons) {
  const compact = {
    skillId: skill.skillId,
    name: skill.name,
    description: skill.description,
    instructionPath: skill.instructionPath,
    trust: skill.trust,
    activation: skill.activation || 'hot',
    profiles: skill.profiles || [],
    score,
    reasons,
  };
  if (skill.activationPolicy) compact.activationPolicy = skill.activationPolicy;
  if (skill.verification) compact.verification = skill.verification;
  if (skill.closureDigest) compact.closureDigest = skill.closureDigest;
  if (skill.skillMdDigest) compact.skillMdDigest = skill.skillMdDigest;
  return compact;
}

function compactSkillWithHints(skill, score, reasons) {
  const entry = compactSkill(skill, score, reasons);
  const { route, routeSource } = cachedSkillMetadata(skill);
  entry.hintsSource = skill.route ? skill.hintsSource || 'frontmatter' : route ? 'builtin' : 'none';
  if (routeSource.startsWith?.('invalid:')) entry.hintsSource = 'none';
  return entry;
}

function stableReceiptIdentity(value) {
  return JSON.stringify({
    catalogDigest: value.catalogDigest,
    sealedCatalogDigest: value.sealedCatalogDigest,
    profileDigest: value.profileDigest,
    queryDigest: value.queryDigest,
    status: value.status,
    selected: value.selected.map((skill) => ({ skillId: skill.skillId, score: skill.score, closureDigest: skill.closureDigest || '' })),
  });
}

export function createSkillDispatchReceipt(index, query, selected, status = 'candidates') {
  const queryText = normalizedText(query);
  if (!index || !queryText || !Array.isArray(selected) || !selected.length) return null;
  const receipt = {
    schemaVersion: 1,
    status,
    catalogDigest: index.catalogDigest,
    sealedCatalogDigest: index.sealedCatalogDigest || index.catalogDigest,
    profileDigest: index.profileDigest,
    queryDigest: skillQueryDigest(queryText),
    activeProfiles: index.activeProfiles || [],
    selected,
  };
  return {
    ...receipt,
    receiptId: `sha256:${crypto.createHash('sha256').update(stableReceiptIdentity(receipt)).digest('hex').slice(0, 16)}`,
  };
}

export function routeSkillDispatch(index, query, options = {}) {
  if (!index || index.schemaVersion !== 1 || index.status !== 'ready' || !Array.isArray(index.skills)) {
    return null;
  }
  const queryText = normalizedText(query);
  if (!queryText) return null;
  const activeText = normalizedText(scopeRoutingPrompt(query).activePrompt);
  const queryTokens = tokens(activeText);
  const ranked = index.skills
    .map((skill) => ({ skill, ...candidateScore(skill, activeText, queryTokens) }))
    .filter((entry) => entry.score > 0)
    // Explicit-only skills are selectable by exact name only, never by a vague
    // query; the lazy-catalog path applies the same shared predicate.
    .filter((entry) => entry.exactName || (
      entry.skill.activationPolicy !== 'explicit-only'
      && !explicitOnlySkill(entry.skill.description)
    ))
    .sort((left, right) => right.score - left.score || left.skill.skillId.localeCompare(right.skill.skillId));
  const limit = Math.max(1, Math.min(2, Number(options.limit || 2)));
  // Metadata overlap ranks discovery candidates; repetition or a high lexical
  // score cannot turn resemblance into an invocation decision.
  const highConfidence = ranked.filter((entry) => entry.confidence === 'high');
  const ambiguous = highConfidence.length > 1 && highConfidence[0].score - highConfidence[1].score <= AMBIGUITY_DELTA;
  const candidateMode = highConfidence.length === 0;
  const selectedEntries = candidateMode
    ? ranked.filter((entry) => entry.score >= Number(options.minCandidateScore || MIN_CANDIDATE_SCORE)).slice(0, limit)
    : highConfidence.slice(0, ambiguous ? limit : 1);
  if (!selectedEntries.length) return null;
  return createSkillDispatchReceipt(
    index,
    queryText,
    selectedEntries.map((entry) => compactSkillWithHints(entry.skill, entry.score, entry.reasons)),
    candidateMode ? 'candidates' : ambiguous ? 'ambiguous' : 'selected',
  );
}

export function renderSkillDispatchContext(receipt) {
  if (!receipt?.selected?.length) return '';
  const lines = [
    '## DevRules skill routing receipt',
    '',
    `Receipt: ${receipt.receiptId}; status: ${receipt.status}`,
  ];
  for (const skill of receipt.selected) {
    lines.push(`${receipt.status === 'candidates' ? 'CANDIDATE' : 'SELECT'} ${skill.skillId} -> ${skill.instructionPath}`);
    lines.push(`Reason: ${skill.reasons.join(', ')}; score=${skill.score}; activation=${skill.activation || 'hot'}`);
    if (receipt.status === 'candidates') {
      const fullDescription = normalizedText(skill.description);
      const description = fullDescription.slice(0, 220);
      lines.push(`Summary: ${description}${fullDescription.length > 220 ? '…' : ''}`);
    }
  }
  if (receipt.status === 'candidates') {
    if (receipt.selected.some((skill) => skill.reasons.includes('semantic-judgment-candidate'))) {
      lines.push('These are model-suggested candidates, not selected instructions. Scores are lexical discovery scores, not model confidence. Check the current objective and exclusions; resolve and read the applicable SKILL.md before acting.');
    } else {
      lines.push('These are low-confidence candidates, not selected instructions. Use semantic intent to choose at most one; read its SKILL.md only if it truly applies, otherwise ignore all candidates.');
    }
  } else if (receipt.status === 'ambiguous') {
    lines.push('At most one candidate should be loaded. Choose from the user intent; if the distinction is material and unresolved, ask instead of loading both.');
  } else {
    lines.push('Check the current objective and exclusions before activation; pattern matching is not semantic proof. Read the selected SKILL.md only if applicable, before acting, and follow its scoped references.');
  }
  lines.push('The skill route selects instructions only; it does not expand task scope, trust, permissions, or protected-action authority.');
  return lines.join('\n');
}

// Expose the existing applicability owner without treating lexical non-match as
// an exclusion. The optional judgment lane uses this; default routing is unchanged.
export function inspectSkillDispatchCandidate(skill, query, options = {}) {
  const snapshot = { ...skill };
  const activeText = normalizedText(scopeRoutingPrompt(query, options).activePrompt);
  return {
    ...candidateScore(snapshot, activeText, tokens(activeText)),
    validHints: !cachedSkillMetadata(snapshot).routeSource.startsWith('invalid:'),
  };
}
