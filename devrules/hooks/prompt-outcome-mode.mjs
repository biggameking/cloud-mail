// Bounded final-outcome classification for the prompt middle layer.
//
// This module distinguishes implementation-bearing product outcomes from
// explicit read-only/advice deliverables without turning side-effect hints into
// completion authority. It is deterministic and intentionally conservative:
// uncertain requests remain `unspecified`, and downstream owners preserve the
// supplied intent rather than inferring read-only.

import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';

export const EXECUTABLE_TERMINAL_EVIDENCE = Object.freeze([
  'implemented_and_verified',
  'no_change_required_proven',
  'retained_protected_blocker_after_unaffected_work_exhausted',
]);

const OUTCOME_MODES = new Set(['executable', 'read_only', 'unspecified']);
const OUTCOME_BASES = new Set([
  'explicit_read_only',
  'explicit_executable',
  'concrete_product_issue',
  'semantic_executable',
  'insufficient_evidence',
]);
const PHASES = new Set(['diagnose', 'implement', 'verify']);

const CLAUSE_BOUNDARY = /[，,。；;！？!?.\n]+|(?:而是|但是|但要|但请)|\b(?:but|however)\b/iu;
const REQUEST_CLAUSE_SPLIT = /[，,。；;！？!?.\n]+|(?:但(?:是)?|不过|然而)|\b(?:but|however|yet)\b/iu;
const NEGATION_PREFIX = /(?:暂不|暂时不|先不要|先不|先别|不要|不用|别|无需|无须|不得|不应|不需要|不必|禁止|请勿|勿|\b(?:without|do not|don't|never)\b)[^，,。；;！？!?\n]{0,40}$/iu;

const PRODUCT_ISSUE = /(?:\b(?:bug|defect|regression|crash|exception|error|failure|broken|not working|unresponsive|does(?:n't| not) work|poor usability|hard to use|too crowded|cluttered|too empty|too slow|looks wrong|not as expected|does(?:n't| not) match)\b|问题|故障|异常|崩溃|报错|错误|缺陷|回归|失效|白屏|黑屏|花屏|卡顿|卡死|点不了|点不动|不显示|没显示|加载不了|一直转圈|不生效|不起作用|没反应|无响应|没效果|打不开|进不去|显示不出来|加载不出|无法|不能|丢失|遗漏|卡住|失败|错乱|闪退|不对|不正常|不好用|难用|体验(?:差|不好)|太(?:拥挤|空|乱|慢)|很(?:拥挤|空|乱|慢|怪|奇怪)|布局(?:混乱|不合理|不对)|不符合(?:要求|预期|正常)|达不到(?:要求|预期)|看起来(?:奇怪|不对)|效果(?:差|不好|不对)|质量(?:差|不行))/iu;
const PRODUCT_ANCHOR = /(?:产品|项目|功能|页面|主页|首页|仪表盘|界面|交互|流程|代码|仓库|系统|客户端|应用|版本|模块|组件|接口|数据库|数据|配置|状态|任务|构建|测试|按钮|控件|操作|导出|保存|同步|登录|启动|导航|布局|视觉|样式|动画|性能|体验|文案|问题|故障|异常|崩溃|错误|缺陷|回归|\b(?:product|project|feature|page|home(?:page| screen)?|dashboard|screen|interaction|flow|code|repository|repo|system|client|app|version|service|module|component|api|database|data|config|state|task|build|test|button|control|export|save|sync|login|startup|navigation|layout|visual|style|animation|performance|usability|experience|copy|issue|problem|bug|defect|regression|crash|error)\b)/iu;
const RESOLUTION_OUTCOME = /(?:处理(?:好|掉|一下)?|解决|修(?:复|正|好|一下|下|掉)|搞定|弄好|恢复(?:正常)?|排查并处理|改进(?:这个|该|问题|功能|产品|页面|界面)?|改善(?:这个|该|问题|功能|产品|页面|界面)?|优化(?:这个|该|问题|功能|产品|页面|界面)?|完善|调整|提升|提高|打磨|重做|重新设计|\b(?:fix|repair|resolve|address|correct|restore|improve|optimi[sz]e|enhance|adjust|polish|redo|redesign)\b)/iu;
const INVESTIGATIVE_REQUEST = /(?:(?:帮我|请|你).{0,28}(?:看看|看下|检查|查一下|排查|分析|诊断|定位)|(?:看看|看下|检查|查一下|排查|分析|诊断|定位).{0,28}(?:这个|这里|当前|现有|产品|项目|功能|页面|流程|代码|仓库|系统|客户端|应用|问题|故障|异常|bug)|\b(?:investigate|look into|check|diagnose|find)\b.{0,40}\b(?:this|current|existing|product|project|feature|issue|problem|bug|regression|failure)\b)/iu;
const HYPOTHETICAL_ISSUE_AUDIT = /(?:有没有|是否有|可能有|找找有没有|检查是否|看看是否|\b(?:check whether|see if there (?:is|are)|look for any|any bugs?)\b)/iu;
const CONCEPTUAL_QUESTION = /(?:是什么|什么意思|概念|理论|原理|定义|解释(?:一下)?|说明(?:一下)?|\b(?:what is|what does .{0,24} mean|concept|theory|definition|explain|describe)\b)/iu;

const READ_ONLY_LABEL = /(?:只读(?=$|[，,。；;！？!?\s]|模式|任务|审查|冷审|分析|检查|评审)|\bread[- ]?only\s+(?:mode|task|review|analysis|audit|inspection|diagnosis|plan)\b|^(?:please\s+)?read[- ]?only\b|\b(?:this|the)\s+(?:task|turn|request)\s+(?:is|must be|should be)\s+read[- ]?only\b)/gimu;
const WHOLE_TASK_READ_ONLY = /(?:^|[，,。；;\n])\s*(?:(?:请|这次|本次|目前|当前|先)\s*)*只读(?:模式|任务|\s|[，,。；;:：]|$)|^(?:please\s+)?read[- ]?only(?:\s+(?:mode|task))?\b|\b(?:this|the)\s+(?:task|turn|request)\s+(?:is|must be|should be)\s+read[- ]?only\b/imu;
const PROCEDURAL_EXPLANATION = /\b(?:explain|describe|outline|show)\s+(?:how to|how (?:I|we|you) (?:can|would|should))\b/iu;
const HYPOTHETICAL_ADVICE = /(?:如果|假如|假设)(?:我|我们|用户).{0,60}(?:你会怎么做|你会如何|会怎么做)/iu;
const FACTUAL_CHANGE_QUESTION = /^(?:这个|那个|这次|上次|刚才的?|当前的?).{0,20}(?:提交|PR|补丁|改动|实现|修改).{0,50}(?:吗|么|呢)$/iu;
const DEFERRED_ACTION_PREFIX = /(?:等|待)?(?:我|用户)(?:确认|批准|同意)(?:之后|后)(?:再|才)?[^，,。；;！？!?\n]{0,12}$|\bafter (?:my|user) (?:confirmation|approval)\s*(?:then\s*)?$/iu;
const LATER_PHASE_PREFIX = /(?:后续|以后|下一步|下一轮|下次)(?:再|才)?[^，,。；;！？!?\n]{0,12}$|\blater\s*(?:then\s*)?$/iu;
const DEFERRED_ACTION_REQUIREMENT = /(?:需要|必须|要)(?:等|等待|经过)?(?:我|用户)(?:确认|批准|同意)|(?:等|等待)(?:我|用户)(?:确认|批准|同意)后再(?:做|实施|执行)|\b(?:requires?|needs?|must (?:wait for|await))\s+(?:my|user)\s+(?:confirmation|approval)\b/iu;
const ONLY_ANALYSIS = /(?:(?:只|仅)(?:需要|要|做|进行)?(?:分析|诊断|审计|审核|审查|评审|解释|讨论|规划|设计|给(?:出)?方案|提建议|检查|看看)|(?:先|这次|目前|暂时)(?:只)?(?:给我|输出|提供)?(?:审查|检查|分析|诊断|评审|规划)(?:结果|报告|结论|建议|方案)|\b(?:analysis|diagnosis|review|plan|explanation)\s+only\b|\bjust\s+(?:analy[sz]e|diagnose|review|plan|explain)\b|\b(?:first|for now)\s+(?:provide|give|return)?\s*(?:the\s+)?(?:review|analysis|diagnosis|audit|plan)(?:\s+(?:result|findings|report|conclusion))?\b)/giu;
const STAGED_READ_ONLY = /(?:先|目前|这次|暂时)[\s\S]{0,16}(?:分析|诊断|审查|评审|规划|给(?:出)?方案|提建议)[\s\S]{0,24}(?:(?:后续|之后|以后|下一步|下一轮|下次)(?:再|才)?|(?:我|用户)?(?:确认|批准|同意)后再)[\s\S]{0,16}(?:修复|修改|实现|实施|开发|落地)|\b(?:first|for now|this time)[\s\S]{0,28}(?:analy[sz]e|diagnose|review|plan)[\s\S]{0,28}(?:later|after (?:my|user) (?:confirmation|approval))[\s\S]{0,20}(?:fix|edit|modify|implement|develop)\b/iu;
const GLOBAL_NO_EDIT_CLAUSE = /^(?:(?:请)?(?:暂不|先不要|先不|先别|不要|别|无需|无须|不需要|不必|禁止|请勿|勿)\s*(?:再\s*)?(?:修改|改动|编辑|写|编码|实现|落地|开发|修复|改|动)(?:(?:任何|全部|所有|现有|当前|这些|相关)?(?:代码|文件|仓库|程序|产品|功能|内容|实现|改动|数据库|配置|接口|页面))?\s*(?:即可|就行)?|(?:please\s+)?(?:(?:do not|don't|never|not yet|no need to)\s+(?:edit|modify|change|write|implement|fix|repair)(?:\s+or\s+(?:edit|modify|change|write|implement|fix|repair)(?:\s+(?:a|the)\s+fix)?)?(?:(?:\s+(?:any|all|the|this|current|existing))?\s+(?:code|files?|repository|repo|implementation|product|feature|content|changes?|anything))?|without\s+(?:editing|modifying|changing|writing|implementing|fixing|repairing)(?:(?:\s+(?:any|all|the|this|current|existing))?\s+(?:code|files?|repository|repo|implementation|product|feature|content|changes?|anything))?))$/iu;
// Document output is a write, but never authority to change executable behavior.
const DOCUMENT_WRITE = /(?:写入|写|撰写|保存|更新|补充|纳入|记录到|整理到).{0,24}(?:文档|报告|记录)|\b(?:write|save|update|document|record)\b.{0,36}\b(?:documents?|documentation|reports?|findings)\b/iu;
const DOCUMENT_ONLY = /(?:只|仅)(?:把|将|需要|要|能|允许)?[^，,。；;！？!?\n]{0,24}(?:写|保存|更新|补充|纳入|记录)|\b(?:only\s+(?:write|save|update|document|record)|(?:write|save|update)\b[^,;.\n]{0,36}\bonly)\b/iu;
const NO_CODE_WRITE = /(?:不修改|不改|不动|不要(?:修改|改动|改|动)|先不(?:修改|改动|改|动)).{0,8}代码|\b(?:do not|don't|without)\s+(?:edit(?:ing)?|chang(?:e|ing)|modify(?:ing)?)\s+(?:any\s+)?code\b/iu;
const NO_FILE_WRITE = /^(?:(?:请|也|先|本轮|这次|本次)\s*)*(?:不要|禁止|不允许|不准|请勿|不)(?:修改|改动|写入|写|创建|保存)(?:任何|所有|一切)?文件(?:即可|就行)?$|^(?:(?:please|also)\s+)*(?:do not|don't|never)\s+(?:write|edit|modify|create|save)\s+(?:(?:any|all)\s+)?files?$/iu;

function documentWriteScope(raw) {
  const active = scopeRoutingPrompt(raw).activePrompt;
  let limitedDocumentWrite = false;
  for (const clause of active.split(CLAUSE_BOUNDARY)) {
    if (/(?:背景|目标是|用于|用来|经历了|\bbackground\b)/iu.test(clause)) continue;
    const match = clause.match(DOCUMENT_WRITE);
    if (!match) {
      if (hasActionableExecution(clause) || hasActionableImprovement(clause)) return false;
      continue;
    }
    const prefix = clause.slice(0, match.index);
    if (DEFERRED_ACTION_PREFIX.test(prefix) || LATER_PHASE_PREFIX.test(prefix)
      || DEFERRED_ACTION_REQUIREMENT.test(clause) || ADVISORY_PREFIX.test(prefix)
      || PROCEDURAL_EXPLANATION.test(prefix)
      || /(?:背景|目标是|用于|\bbackground\b)/iu.test(prefix)) continue;
    const afterDocument = clause.slice(match.index + match[0].length);
    if (hasActionableExecution(afterDocument) || hasActionableImprovement(afterDocument)) return false;
    if (hasUnnegatedReadOnlySignal(clause, DOCUMENT_ONLY) || NO_CODE_WRITE.test(raw)) limitedDocumentWrite = true;
  }
  return limitedDocumentWrite;
}

const REVIEW_DELIVERABLE = /(?:\b(?:review|audit|inspect)\b.{0,28}(?:\bPR\b|pull request|diff|commit|code|changes?|repository|repo|implementation)|(?:审查|审计|评审|审核|检查).{0,28}(?:PR|拉取请求|差异|提交|代码|改动|变更|仓库))/iu;
const ADVISORY_DELIVERABLE = /(?:(?:请|帮我|给我)?(?:给出|提供|整理|形成|输出|撰写|设计|列出|总结).{0,36}(?:建议|方案|思路|规划|分析|报告|清单|审查结果)|(?:有什么|有何|给点|提点).{0,20}(?:建议|方案|思路)|(?:如何|怎么|怎样).{0,24}(?:修改|优化|改进|改善|调整|修复|实现)(?:.{0,16}(?:比较好|更好|合适|建议))?|(?:建议|推荐)(?:如何|怎么|怎样)?(?:修改|优化|改进|改善|调整|修复|实现).{0,28}|(?:建议|方案|思路|规划|分析报告|审查结果).{0,16}(?:即可|就行|先给我)|\b(?:provide|produce|write|give|return|draft|prepare).{0,36}(?:recommendations?|suggestions?|proposal|plan|analysis|report|findings|checklist)\b|(?:制定|编写|撰写|设计).{0,20}(?:修复|修改|优化|改进|实现|迁移).{0,16}(?:方案|计划|步骤|路径|建议|文档)|规划.{0,20}(?:修复|修改|优化|改进|实现|迁移)|\b(?:how (?:would|should|could|can) (?:you|we)|(?:can|could|would) you (?:suggest|recommend|explain) how to|what (?:would|should|could) you|should we).{0,40}(?:improve|optimi[sz]e|fix|change|modify|redesign)\b)/iu;
const ADVISORY_PREFIX = /(?:(?:给出|提供|提出|整理|形成|输出|讨论|分析)?\s*(?:建议|方案|思路|规划|推荐|recommend|suggest|propose)(?:如何|怎么|怎样)?|(?:如何|怎么|怎样)(?:才|才能|可以|能)?|要不要|\bhow\s+(?:would|should|could|can)\s+(?:you|we)|\b(?:can|could|would)\s+you\s+(?:suggest|recommend|explain)\s+how\s+to|\bwhat\s+(?:would|should|could)\s+you|\b(?:should|could)\s+we)\s*$/iu;
const ADVISORY_SUFFIX = /^(?:\s*(?:建议|方案|计划|步骤|路径|文档|思路|规划|分析|报告|方向|清单)|\s*(?:recommendations?|suggestions?|proposal|plan|steps?|path|document|analysis|report|ideas?)\b)/iu;
const EXECUTION_FROM_CONFIRMED_ADVICE = /(?:按|按照|依据)(?:已确认|确认过的|现有)?(?:建议|方案|规划)\s*$/iu;
const NEGATED_READ_ONLY = /(?:不要|别|不能|不可|不应|无需|无须|不必)\s*(?:只|仅)?\s*(?:分析|诊断|审查|评审|解释|讨论|规划|给(?:出)?方案|提建议|给建议)|\b(?:do not|don't|never)\s+(?:just\s+)?(?:analy[sz]e|diagnose|review|plan|explain|give|provide|offer)\b/iu;

const DIRECT_EXECUTION_ACTION = /(?:(?:继续|接着)(?:做|干)|做(?:完|出来)|写(?:入|代码|文件|实现|一个|个|下)?|改(?:动|造|写|成|为|掉|好|一下|代码|文件|实现)|(?:做|打造|建立|制作)[^，,。；;！？!?\n]{0,16}(?:专属|特制|分支)?(?:工作流|流程|工具|功能)|创建|删除|修改|重构|提交|推送|推进|发版|更新|刷新|补充|新增|增加|添加|加(?:一个|个|入|上|到|回|下)|实现|实施|执行|应用(?:该|这个|已确认)?(?:方案|建议|改动)|迁移|搭建|接入|导入|修复|修正|解决|处理(?:好|掉)|落地|开发(?!者|商|环境|工具|平台|文档|模式)|恢复(?:正常)?|重做|重新设计|\b(?:write|edit|create|delete|modify|refactor|push|commit|update|refresh|supplement|add|implement|execute|apply|migrate|build|integrate|import|fix|repair|resolve|address|develop|restore|redo|redesign)\b)/giu;
const IMPROVEMENT_ACTION = /(?:优化|改进|改善|完善|调整|提升|提高|打磨|\b(?:optimi[sz]e|improve|enhance|adjust|polish)\b)/giu;

const PERMISSION_QUESTION = /(?:\b(?:can|may)\s+(?:i|we)\s+(?:edit|modify|change|fix|repair|implement|develop|refactor|improve|optimi[sz]e|deploy|publish)\b|\b(?:am i|are we)\s+(?:allowed|permitted)\s+to\s+(?:edit|modify|change|fix|repair|implement|develop|refactor|improve|optimi[sz]e|deploy|publish)\b|(?:是否允许|允不允许|可不可以|能不能|可以不可以|可以)[^，,。；;！？!?.\n]{0,20}(?:修改|改动|编辑|改|修复|实现|开发|重构|优化|部署|发布)[^，,。；;！？!?.\n]{0,6}(?:吗|么|？|\?)?)/iu;
const DIRECT_SECOND_PERSON_REQUEST = /(?:你|帮我|麻烦你|请你).{0,12}(?:能不能|可不可以|可以)|(?:能不能|可不可以|可以).{0,12}(?:帮我|请你)|\b(?:can|could|would|will)\s+you\b/iu;

const EXTERNAL_OPERATION = /(?:\bgh\s+(?:api|auth|issue|pr|project|release|repo|run|workflow)\b|opencli|mcporter|(?:(?:使用|打开|通过|操作|调用|启动|在).{0,16}(?:浏览器|\bbrowser\b)|\b(?:open|use|launch|operate|via|through)\b.{0,16}\bbrowser\b)|上架|部署|发布到|提交到|外部(?:系统|平台|服务)|(?:使用|打开|通过|去|需要|请|帮我|执行|完成)?(?:登录|登陆|登入)(?:到|进|账号|账户|后台|控制台|平台|网站|服务)|重新(?:登录|登陆|登入)|\b(?:log in|sign in|authenticate|deploy|publish)\b)/iu;

function cloneRegex(pattern, forceGlobal = false) {
  const flags = pattern.flags.replace(/[gy]/gu, '');
  return new RegExp(pattern.source, forceGlobal ? `${flags}g` : flags);
}

function hasUnnegatedEffect(text, pattern) {
  const value = String(text || '');
  for (const match of value.matchAll(cloneRegex(pattern, true))) {
    const prefix = value.slice(Math.max(0, (match.index || 0) - 44), match.index || 0);
    const clausePrefix = prefix.split(CLAUSE_BOUNDARY).at(-1) || '';
    if (!NEGATION_PREFIX.test(clausePrefix)) return true;
  }
  return false;
}

function hasUnnegatedReadOnlySignal(text, pattern) {
  const value = String(text || '');
  for (const match of value.matchAll(cloneRegex(pattern, true))) {
    const prefix = value.slice(Math.max(0, (match.index || 0) - 32), match.index || 0);
    const suffix = value.slice((match.index || 0) + match[0].length).split(CLAUSE_BOUNDARY)[0];
    if (/^.{0,16}(?:是|会|可能)(?:不够|没用|无用|不行|不充分)|^.{0,20}\b(?:is|would be)\s+(?:not enough|insufficient|useless)\b/iu.test(suffix)) continue;
    if (!/(?:不是(?:要|让你|叫你)?|并非|不再|不只|不要|别|不能|不可|不应|无需|无须|不必|\bnot\s+(?:a\s+)?|\bno\s+longer\s+|\b(?:do not|don't|never)\s+(?:just\s+)?)$/iu.test(prefix)) {
      return true;
    }
  }
  return false;
}

function actionContext(value, match) {
  const index = match.index || 0;
  const prefix = value.slice(Math.max(0, index - 48), index);
  const clausePrefix = prefix.split(CLAUSE_BOUNDARY).at(-1) || '';
  const suffix = value.slice(index + match[0].length, index + match[0].length + 32);
  const clause = (value.slice(0, index).split(CLAUSE_BOUNDARY).at(-1) || '')
    + value.slice(index).split(CLAUSE_BOUNDARY)[0];
  return { clausePrefix, suffix, clause: clause.trim() };
}

function hasActionablePattern(text, pattern) {
  const value = scopeRoutingPrompt(text).activePrompt;
  const stagedReadOnly = STAGED_READ_ONLY.test(value);
  for (const match of value.matchAll(cloneRegex(pattern, true))) {
    const { clausePrefix, suffix, clause } = actionContext(value, match);
    // A named build is an artifact, not a request to build or edit code.
    if (/^build$/iu.test(match[0])
      && /\b(?:a|an|the|this|that|new|latest|TestFlight|CI)\s+$/iu.test(clausePrefix)) continue;
    if (NEGATION_PREFIX.test(clausePrefix) || DEFERRED_ACTION_PREFIX.test(clausePrefix)
      || (stagedReadOnly && LATER_PHASE_PREFIX.test(clausePrefix))
      || DEFERRED_ACTION_REQUIREMENT.test(clause)) continue;
    if (FACTUAL_CHANGE_QUESTION.test(clause)
      || /(?:如果|假如|假设)(?:我|我们|用户)(?:想要|想|打算|需要|要)?\s*$/u.test(clausePrefix)) continue;
    // Review objects and planning topics can contain action nouns (未提交的
    // 改动, 代码修改规则). Only a new execution clause makes them imperatives.
    if (/(?:审查|冷审|审计|评审|检查|规划|解释|说明|分析|\b(?:review|audit|check|inspect|plan|explain|describe)\b)/iu.test(clausePrefix)
      && !/(?:并(?:且)?|然后|接着|同时|之后|随后|后再|再(?:直接)?|还要|\b(?:and|then)\b)[^，,。；;！？!?\n]{0,12}$/iu.test(clausePrefix)) continue;
    const advisoryPrefix = ADVISORY_PREFIX.test(clausePrefix)
      && !EXECUTION_FROM_CONFIRMED_ADVICE.test(clausePrefix);
    if (!advisoryPrefix && !ADVISORY_SUFFIX.test(suffix)) return true;
  }
  return false;
}

function hasActionableExecution(text) {
  return hasActionablePattern(text, DIRECT_EXECUTION_ACTION);
}

function hasActionableImprovement(text) {
  return hasActionablePattern(text, IMPROVEMENT_ACTION);
}

function hasPermissionQuestion(rawText) {
  const raw = String(rawText || '');
  return PERMISSION_QUESTION.test(raw) && !DIRECT_SECOND_PERSON_REQUEST.test(raw);
}

function hasExplicitReadOnlyOverride(rawText) {
  const raw = String(rawText || '');
  const hasExecution = hasActionableExecution(raw);
  const hasImprovement = hasActionableImprovement(raw);
  if (hasUnnegatedReadOnlySignal(raw, WHOLE_TASK_READ_ONLY)) return true;
  // A read-only phase/object does not cancel an independent explicit action.
  // Deferred actions were excluded above, so awaiting user confirmation still
  // remains read-only even when the future work contains implementation verbs.
  if (!hasExecution && !hasImprovement && (
    STAGED_READ_ONLY.test(raw)
    || hasUnnegatedReadOnlySignal(raw, READ_ONLY_LABEL)
    || hasUnnegatedReadOnlySignal(raw, ONLY_ANALYSIS)
    || PROCEDURAL_EXPLANATION.test(raw)
    || HYPOTHETICAL_ADVICE.test(raw)
    || DEFERRED_ACTION_REQUIREMENT.test(raw)
    || raw.split(CLAUSE_BOUNDARY).some((clause) => FACTUAL_CHANGE_QUESTION.test(clause.trim()))
  )) return true;
  if (NEGATED_READ_ONLY.test(raw)) return false;
  const noEdit = raw
    .split(REQUEST_CLAUSE_SPLIT)
    .map((clause) => clause.trim())
    .filter(Boolean)
    .some((clause) => GLOBAL_NO_EDIT_CLAUSE.test(clause));
  if (noEdit && !hasExecution && !hasImprovement) return true;
  if (REVIEW_DELIVERABLE.test(raw) && !hasExecution && !hasImprovement) return true;
  return ADVISORY_DELIVERABLE.test(raw) && !hasExecution && !hasImprovement;
}

function hasConcreteProductIssue(text) {
  const value = String(text || '');
  if (!PRODUCT_ISSUE.test(value) || !PRODUCT_ANCHOR.test(value)) return false;
  if (HYPOTHETICAL_ISSUE_AUDIT.test(value) && !RESOLUTION_OUTCOME.test(value)) return false;
  if (CONCEPTUAL_QUESTION.test(value) && !RESOLUTION_OUTCOME.test(value)) return false;
  return RESOLUTION_OUTCOME.test(value) || INVESTIGATIVE_REQUEST.test(value);
}

function executableMode(basis, requiresDiagnosis) {
  return {
    mode: 'executable',
    basis,
    requiredPhases: requiresDiagnosis
      ? ['diagnose', 'implement', 'verify']
      : ['implement', 'verify'],
    terminalEvidence: [...EXECUTABLE_TERMINAL_EVIDENCE],
  };
}

export function classifyOutcomeMode(rawText, semanticText = '') {
  const raw = scopeRoutingPrompt(rawText, { preserveExclusions: true }).activePrompt;
  const semantic = scopeRoutingPrompt(semanticText, { preserveExclusions: true }).activePrompt;
  const combined = [raw, semantic].filter(Boolean).join('\n');

  const documentsOnly = documentWriteScope(raw);
  if (raw.split(REQUEST_CLAUSE_SPLIT).some(clause => NO_FILE_WRITE.test(clause.trim())) || hasUnnegatedReadOnlySignal(raw, WHOLE_TASK_READ_ONLY)
    || (!documentsOnly && hasExplicitReadOnlyOverride(raw))) {
    return {
      mode: 'read_only',
      basis: 'explicit_read_only',
      requiredPhases: [],
      terminalEvidence: [],
    };
  }

  if (documentsOnly && !hasPermissionQuestion(raw)) {
    return { ...executableMode('explicit_executable', false), writeScope: 'documents_only' };
  }

  // A permission/capability question is not authority to edit. It remains
  // unspecified unless the user directly asks the Agent to perform the action.
  if (hasPermissionQuestion(raw)) {
    return {
      mode: 'unspecified',
      basis: 'insufficient_evidence',
      requiredPhases: [],
      terminalEvidence: [],
    };
  }

  // A conceptual question must not become executable only because an inferred
  // semantic paraphrase happens to contain a verb such as "优化" or "fix".
  if (CONCEPTUAL_QUESTION.test(raw)
    && !hasActionableExecution(raw)
    && !hasActionableImprovement(raw)
    && !RESOLUTION_OUTCOME.test(raw)) {
    return {
      mode: 'unspecified',
      basis: 'insufficient_evidence',
      requiredPhases: [],
      terminalEvidence: [],
    };
  }

  const rawProductIssue = hasConcreteProductIssue(raw);
  const combinedProductIssue = rawProductIssue || hasConcreteProductIssue(combined);
  const rawExecutable = hasActionableExecution(raw) || hasActionableImprovement(raw);
  if (rawExecutable) return executableMode('explicit_executable', combinedProductIssue);
  if (rawProductIssue) return executableMode('concrete_product_issue', true);

  const semanticExecutable = hasActionableExecution(semantic)
    || hasActionableImprovement(semantic);
  if (semanticExecutable || combinedProductIssue) {
    return executableMode('semantic_executable', combinedProductIssue);
  }

  return {
    mode: 'unspecified',
    basis: 'insufficient_evidence',
    requiredPhases: [],
    terminalEvidence: [],
  };
}

function sameArray(left, right) {
  return Array.isArray(left)
    && left.length === right.length
    && left.every((item, index) => item === right[index]);
}

export function validateOutcomeMode(value) {
  if (value === undefined) return [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return ['$.outcomeMode: expected object'];
  }

  const errors = [];
  const keys = Object.keys(value);
  const allowedKeys = new Set(['mode', 'basis', 'requiredPhases', 'terminalEvidence', 'writeScope']);
  for (const key of keys) {
    if (!allowedKeys.has(key)) errors.push(`$.outcomeMode.${key}: unexpected property`);
  }
  if (value.writeScope !== undefined
    && (value.writeScope !== 'documents_only' || value.mode !== 'executable' || value.basis !== 'explicit_executable')) {
    errors.push('$.outcomeMode.writeScope: documents_only requires explicit executable mode');
  }
  if (!OUTCOME_MODES.has(value.mode)) {
    errors.push('$.outcomeMode.mode: unsupported mode');
  }
  if (!OUTCOME_BASES.has(value.basis)) {
    errors.push('$.outcomeMode.basis: unsupported basis');
  }
  if (!Array.isArray(value.requiredPhases)) {
    errors.push('$.outcomeMode.requiredPhases: expected array');
  } else {
    for (const phase of value.requiredPhases) {
      if (!PHASES.has(phase)) errors.push(`$.outcomeMode.requiredPhases: unsupported phase ${phase}`);
    }
    if (new Set(value.requiredPhases).size !== value.requiredPhases.length) {
      errors.push('$.outcomeMode.requiredPhases: duplicate phase');
    }
  }
  if (!Array.isArray(value.terminalEvidence)) {
    errors.push('$.outcomeMode.terminalEvidence: expected array');
  } else if (new Set(value.terminalEvidence).size !== value.terminalEvidence.length) {
    errors.push('$.outcomeMode.terminalEvidence: duplicate evidence class');
  }

  const phases = Array.isArray(value.requiredPhases) ? value.requiredPhases : [];
  const evidence = Array.isArray(value.terminalEvidence) ? value.terminalEvidence : [];
  if (value.mode === 'executable') {
    if (!phases.includes('implement')) {
      errors.push('$.outcomeMode.requiredPhases: executable mode requires implement');
    }
    if (!phases.includes('verify')) {
      errors.push('$.outcomeMode.requiredPhases: executable mode requires verify');
    }
    const allowedPhaseShape = sameArray(phases, ['implement', 'verify'])
      || sameArray(phases, ['diagnose', 'implement', 'verify']);
    if (!allowedPhaseShape) {
      errors.push('$.outcomeMode.requiredPhases: executable mode requires canonical ordered phases');
    }
    if (value.basis === 'concrete_product_issue'
      && !sameArray(phases, ['diagnose', 'implement', 'verify'])) {
      errors.push('$.outcomeMode.requiredPhases: concrete product issue requires diagnose, implement, verify');
    }
    if (!sameArray(evidence, EXECUTABLE_TERMINAL_EVIDENCE)) {
      errors.push('$.outcomeMode.terminalEvidence: executable mode requires canonical terminal evidence');
    }
    if (!['explicit_executable', 'concrete_product_issue', 'semantic_executable'].includes(value.basis)) {
      errors.push('$.outcomeMode.basis: executable mode requires an executable basis');
    }
  } else if (value.mode === 'read_only') {
    if (value.basis !== 'explicit_read_only') {
      errors.push('$.outcomeMode.basis: read_only mode requires explicit_read_only');
    }
    if (phases.length > 0) errors.push('$.outcomeMode.requiredPhases: read_only mode must be empty');
    if (evidence.length > 0) errors.push('$.outcomeMode.terminalEvidence: read_only mode must be empty');
  } else if (value.mode === 'unspecified') {
    if (value.basis !== 'insufficient_evidence') {
      errors.push('$.outcomeMode.basis: unspecified mode requires insufficient_evidence');
    }
    if (phases.length > 0) errors.push('$.outcomeMode.requiredPhases: unspecified mode must be empty');
    if (evidence.length > 0) errors.push('$.outcomeMode.terminalEvidence: unspecified mode must be empty');
  }
  return errors;
}

export function hintSideEffects(rawText, semanticText = '') {
  const raw = String(rawText || '');
  const outcomeMode = classifyOutcomeMode(raw, semanticText);
  const active = scopeRoutingPrompt(raw).activePrompt;
  const effects = [];
  if (outcomeMode.mode === 'executable') effects.push('write');
  if (hasUnnegatedEffect(active, /(?:https?:\/\/|抓取|下载|搜索|搜|clone|fetch|github\.com)/iu)) {
    effects.push('network');
  }
  if (hasUnnegatedEffect(active, EXTERNAL_OPERATION)) effects.push('external');
  if (effects.length === 0) effects.push('none');
  return [...new Set(effects)];
}
