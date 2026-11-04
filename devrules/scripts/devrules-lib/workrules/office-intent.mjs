import crypto from 'node:crypto';
import { scopeRoutingPrompt } from '../../../hooks/prompt-routing-scope.mjs';

export const WORKRULES_OFFICE_FAMILIES = Object.freeze([
  'research-brief',
  'meeting-actions',
  'document-production',
  'policy-sop',
  'spreadsheet-insight',
  'presentation-brief',
  'communication-package',
  'knowledge-internalization',
]);

const FAMILY_PATTERNS = Object.freeze([
  Object.freeze({
    family: 'meeting-actions',
    priority: 760,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:meeting|minutes|transcript|discussion notes?|会议|纪要|录音转写|访谈记录))(?=[\s\S]*(?:actions?|action items?|decisions?|owners?|due dates?|行动项|待办|决策|负责人|截止时间))/iu,
      /(?:把|将).{0,24}(?:会议纪要|会议记录|访谈记录|录音转写).{0,24}(?:整理|转换|提取).{0,24}(?:决策|行动项|待办)/u,
    ]),
  }),
  Object.freeze({
    family: 'policy-sop',
    priority: 740,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:policy|standard|manual|regulation|procedure source|制度|政策|规范|标准|手册|规章))(?=[\s\S]*(?:SOP|standard operating procedure|checklist|procedure|操作流程|检查清单|执行步骤))/iu,
      /(?:把|将).{0,24}(?:制度|政策|规范|标准|手册).{0,24}(?:转成|转换为|整理成|提炼为).{0,24}(?:SOP|操作流程|检查清单)/u,
    ]),
  }),
  Object.freeze({
    family: 'spreadsheet-insight',
    priority: 720,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:spreadsheet|Excel|XLSX|CSV|worksheet|table data|表格|电子表格|数据表))(?=[\s\S]*(?:insight|trend|anomal|variance|analysis report|management report|洞察|趋势|异常|差异|分析报告|管理报告|图表))/iu,
      /(?:分析|审阅|汇总).{0,24}(?:Excel|XLSX|CSV|电子表格|数据表).{0,32}(?:趋势|异常|洞察|报告|图表)/u,
    ]),
  }),
  Object.freeze({
    family: 'presentation-brief',
    priority: 700,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:brief|report|research findings?|outline|proposal|简报|报告|研究结论|提纲|方案))(?=[\s\S]*(?:presentation|slide deck|slides?|PowerPoint|PPTX?|演示文稿|演示结构|幻灯片))/iu,
      /(?:把|将).{0,24}(?:简报|报告|研究结论|方案|提纲).{0,24}(?:转成|整理成|制作成).{0,24}(?:PPT|演示文稿|幻灯片|演示结构)/u,
    ]),
  }),
  Object.freeze({
    family: 'knowledge-internalization',
    priority: 680,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:book|PDF|EPUB|document set|manual|research dossier|书籍|文档集|资料集|研究材料|制度文件))(?=[\s\S]*(?:internaliz|absorb|compile into (?:a )?skill|turn into (?:a )?skill|knowledge compiler|内化|吸收|沉淀|编译成技能|转成技能|知识编译))/iu,
      /(?=[\s\S]*(?:book-to-skill|Knowledge Compiler|知识编译器))(?=[\s\S]*(?:candidate|Skill|reference package|候选技能|技能|参考包))/iu,
    ]),
  }),
  Object.freeze({
    family: 'research-brief',
    priority: 660,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:research|evidence|sources?|investigation|analysis|研究|调研|证据|来源|资料分析))(?=[\s\S]*(?:management brief|executive brief|decision brief|briefing memo|research brief|管理层简报|决策简报|研究简报|汇报材料|备忘录))/iu,
      /(?:基于|根据).{0,24}(?:研究|调研|证据|来源|资料).{0,24}(?:生成|形成|撰写|整理).{0,24}(?:简报|汇报|备忘录)/u,
    ]),
  }),
  Object.freeze({
    family: 'communication-package',
    priority: 640,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:email|announcement|notice|stakeholder update|communication package|邮件|公告|通知|干系人更新|沟通材料))(?=[\s\S]*(?:draft|write|prepare|revise|package|起草|撰写|准备|修订|整理))/iu,
      /(?:准备|起草|撰写|整理).{0,24}(?:邮件|公告|通知|沟通材料|干系人更新)/u,
    ]),
  }),
  Object.freeze({
    family: 'document-production',
    priority: 620,
    patterns: Object.freeze([
      /(?=[\s\S]*(?:memo|proposal|business report|office document|formal document|备忘录|方案文档|业务报告|正式文档|办公文档))(?=[\s\S]*(?:draft|write|produce|revise|review|起草|撰写|制作|修订|审阅))/iu,
      /(?=[\s\S]*(?:DOCX|Word|PDF))(?=[\s\S]*(?:business report|memo|proposal|minutes|SOP|brief|业务报告|备忘录|方案|纪要|简报))/iu,
      /(?=[\s\S]*(?:release report|deployment report|handoff memo|发布报告|上线报告|交付报告|发布说明))(?=[\s\S]*(?:write|prepare|draft|generate|撰写|准备|起草|生成|整理))/iu,
    ]),
  }),
]);

const ENGINEERING_PATTERN = /(?:\b(?:bug|debug|fix|repair|refactor|implement|code|parser|renderer|build|compile|migration|API|SDK|database|test failure)\b|(?:修复|调试|排查|重构|实现|编码|代码|解析器|渲染器|构建|编译|数据库|测试失败|报错))/iu;
const OPERATIONS_PATTERN = /(?:\b(?:deploy|deployment|release|production|rollback|migration|publish build)\b|(?:部署|发版|发布版本|生产环境|线上环境|回滚|迁移))/iu;
const OFFICE_OUTPUT_PATTERN = /(?:brief|memo|minutes|action items?|SOP|checklist|insight|report|presentation|slides?|document|email|announcement|简报|备忘录|纪要|行动项|SOP|检查清单|洞察|报告|演示文稿|文档|邮件|公告|通知)/iu;
const EXTERNAL_EFFECT_PATTERN = /(?:\b(?:send|invite|upload|publish|share externally)\b|(?:发送|发邮件|邀请|安排日程|上传|公开发布|对外分享|写入日历))/iu;
// Email, calendar and schedule also name ordinary drafting inputs/outputs.
const DELIVERY_REQUEST_PATTERN = /(?:^|[.!?;\n]|\bthen\b)\s*(?:please\s+)?(?:email\s+(?!API\b|SDK\b|address\b|template\b|draft\b)\S|schedule\s+(?:a|an|the|this|my|our)\s+(?:meeting|call|event|appointment)\b)|\b(?:add|write|save|create)\b.{0,40}\b(?:to|in|on)\b.{0,20}\bcalendar\b/iu;
const GREETING_ONLY_PATTERN = /^(?:hi|hello|hey|你好|您好|嗨|早上好|下午好|晚上好)[!！,.，。\s]*$/iu;

function normalizePrompt(value) {
  return String(value || '').normalize('NFKC').trim();
}

function promptDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function matchedFamilies(prompt) {
  return FAMILY_PATTERNS
    .map((definition) => ({
      family: definition.family,
      priority: definition.priority,
      matchedPatterns: definition.patterns
        .map((pattern, index) => pattern.test(prompt) ? index : -1)
        .filter((index) => index >= 0),
    }))
    .filter((entry) => entry.matchedPatterns.length > 0)
    .sort((left, right) => right.priority - left.priority || left.family.localeCompare(right.family));
}

export function classifyWorkRulesOfficeIntent(prompt, {
  workrulesEnabled = true,
} = {}) {
  const original = normalizePrompt(prompt);
  const normalized = scopeRoutingPrompt(original).activePrompt;
  const families = normalized && !GREETING_ONLY_PATTERN.test(normalized)
    ? matchedFamilies(normalized)
    : [];
  const engineering = ENGINEERING_PATTERN.test(normalized);
  const operations = OPERATIONS_PATTERN.test(normalized);
  const externalEffectRequested = EXTERNAL_EFFECT_PATTERN.test(normalized)
    || DELIVERY_REQUEST_PATTERN.test(normalized);
  const matched = workrulesEnabled === true && families.length > 0;
  const family = matched ? families[0].family : null;
  const primaryOwner = !matched
    ? null
    : operations
      ? 'operations-release'
      : engineering
        ? 'core-engineering'
        : 'workrules';
  const compositionRole = !matched
    ? 'none'
    : primaryOwner === 'workrules'
      ? 'primary'
      : 'composed-artifact';

  return Object.freeze({
    schemaVersion: 1,
    promptDigest: promptDigest(original),
    matched,
    family,
    matchedFamilies: Object.freeze(families.map(({ family: id }) => id)),
    primaryOwner,
    compositionRole,
    engineeringSignal: engineering,
    operationsSignal: operations,
    officeOutputSignal: OFFICE_OUTPUT_PATTERN.test(normalized),
    externalEffectRequested,
    workrulesEnabled: workrulesEnabled === true,
    reasons: Object.freeze(!matched
      ? [workrulesEnabled === true ? 'no bounded office transformation matched' : 'WorkRules is explicitly disabled']
      : [
        `selected office family ${family}`,
        primaryOwner === 'workrules'
          ? 'office transformation is the dominant requested outcome'
          : `${primaryOwner} remains primary; WorkRules may compose only the requested office artifact`,
        externalEffectRequested
          ? 'external delivery is requested but remains a separate protected action'
          : 'no external delivery authority is inferred',
      ]),
  });
}
