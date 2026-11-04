const CATEGORY_LABELS = {
  'user-correction': '用户纠正',
  'durable-priority': '持续优先级',
  'scope-feedback': '范围控制反馈',
  'repeated-manual-work': '重复人工工作',
  failure: '重复失败',
  'route-or-capability-gap': '路由或能力缺口',
  'verification-gap': '验证缺口',
  'verification-evidence': '正向验证证据',
};

const THEME_LABELS = {
  privacy: '隐私与凭据边界',
  verification: '验证与验收边界',
  routing: '路由、Skill 与工具边界',
  automation: '自动化与调度边界',
  'git-release': 'Git 与发布边界',
  browser: '浏览器执行边界',
  design: '设计与界面边界',
  architecture: '架构与模块边界',
  scope: '变更范围边界',
  'model-agent': '模型与 Agent 边界',
  general: '相关开发边界',
};

const OWNER_LABELS = {
  'agent-rule-or-workflow': '现有规则或工作流',
  'project-memory-or-agent-rule': '项目记忆；跨项目稳定后再进入共享规则',
  'change-health': 'rules/change-health.md 与 workflows/code-change.md',
  'script-workflow-or-template': '现有 script、workflow 或 template',
  'root-cause-workflow-or-script': '根因工作流、恢复索引或对应脚本',
  'routing-skill-or-tool': 'domain route、Skill 或工具适配层',
  'code-change-workflow': 'workflows/code-change.md 与验证门',
  verification: '现有验证工作流',
};

const CONFIDENCE_LABELS = {
  high: '高',
  medium: '中',
  low: '低',
};

const LIFECYCLE_LABELS = {
  observed: '已观察',
  corroborated: '已交叉印证',
  reviewed: '已评审',
  revised: '已修订',
  // Legacy persisted states remain renderable while the analysis pipeline migrates them.
  reported: '已报告',
  accepted: '已接受',
  rejected: '已拒绝',
  promoted: '已推广',
  monitored: '监测中',
  proven: '已证明有效',
  revise: '需要修订',
};

const ASSESSMENT_LABELS = {
  'recurrence-observed': '决策后仍有复发',
  'no-recurrence-observed': '决策后暂未复发',
  'awaiting-effective-runtime': '等待新运行时证据',
  'awaiting-observation-window': '仍在效果观察窗口内',
  'not-decided': '尚未决策',
  monitoring: '监测中',
};

export function categoryLabel(category) {
  return CATEGORY_LABELS[category] || category;
}

export function themeLabel(theme) {
  return THEME_LABELS[theme] || theme;
}

export function ownerLabel(owner) {
  return OWNER_LABELS[owner] || owner;
}

export function confidenceLabel(value) {
  return CONFIDENCE_LABELS[value] || value;
}

export function lifecycleLabel(value) {
  return LIFECYCLE_LABELS[value] || value;
}

export function assessmentLabel(value) {
  return ASSESSMENT_LABELS[value] || value;
}

export function suggestionTitle(category, theme) {
  if (theme === 'general') {
    if (category === 'user-correction') return '把反复需要你纠正的做法沉淀下来';
    if (category === 'durable-priority') return '把反复强调的长期偏好沉淀下来';
  }
  if (category === 'user-correction' && theme === 'design') {
    return '让设计要求真正落到执行里';
  }
  if (category === 'repeated-manual-work' && theme === 'automation') {
    return '把重复的自动化工作做成稳定工具';
  }
  if (category === 'route-or-capability-gap' && theme === 'routing') {
    return '让 Agent 一开始就选对规则和工具';
  }
  if (category === 'verification-gap') {
    return '让每次改动都有验证结果';
  }
  const themeText = themeLabel(theme);
  const mapping = {
    'user-correction': `把${themeText}的执行要求说清楚`,
    'durable-priority': `把反复强调的${themeText}偏好沉淀下来`,
    'scope-feedback': '不要在没有新证据时扩大改动范围',
    'repeated-manual-work': `把${themeText}里的重复步骤自动化`,
    failure: `解决${themeText}里反复出现的失败`,
    'route-or-capability-gap': `让${themeText}直接命中正确能力`,
    'verification-gap': '让每次实现都有对应的验证证据',
    'verification-evidence': '保留已经有效的验证做法',
  };
  return mapping[category] || `优化${themeText}`;
}

export function findingSummary(category, theme) {
  if (category === 'user-correction' && theme === 'general') {
    return '你在多个对话里反复纠正 Agent 的做法，说明有些要求仍然依赖你临时提醒，还没有稳定落实到执行层。';
  }
  if (category === 'user-correction' && theme === 'design') {
    return '你多次纠正 Agent 对设计和界面的处理方式，说明现有设计工作流还没有把你的要求变成稳定的执行标准。';
  }
  if (category === 'durable-priority' && theme === 'general') {
    return '你在不同任务中反复强调同类要求，说明其中存在长期偏好，但现有机制还没有清楚区分哪些属于项目、哪些应该跨项目复用。';
  }
  if (category === 'repeated-manual-work' && theme === 'automation') {
    return '你经常需要提醒 Agent 重复执行自动化和调度步骤，说明这部分流程还不够稳定，仍然过度依赖人工推动。';
  }
  if (category === 'route-or-capability-gap' && theme === 'routing') {
    return '在一些任务里，Agent 没有一开始选对规则、Skill 或工具，导致无效搜索、绕路或重复工作。';
  }
  const themeText = themeLabel(theme);
  const mapping = {
    'user-correction': `你在多个对话里反复纠正 Agent 在${themeText}的做法，说明现有规则还没有稳定落实到执行层。`,
    'durable-priority': `你在不同任务中反复强调${themeText}，说明这是一项长期偏好，不是一次性的要求。`,
    'scope-feedback': '你多次要求不要过度设计、不要无故扩大范围，说明现有范围约束还不够稳定。',
    'repeated-manual-work': `${themeText}里有不少步骤需要你反复提醒或让 Agent 重做，说明这部分仍然过度依赖人工推动。`,
    failure: `${themeText}里的相似失败在不同任务中再次出现，说明现有诊断或恢复办法还没有解决根因。`,
    'route-or-capability-gap': `${themeText}里多次出现选错规则、Skill 或工具的情况，说明当前能力选择链还不够可靠。`,
    'verification-gap': '一些实现对话结束时没有留下与本次改动直接对应的验证结果，完成结论不够容易复核。',
    'verification-evidence': '现有验证方式在多个任务中持续给出了可靠结果，这部分暂时不需要增加新规则。',
  };
  return mapping[category] || `从多个对话看，${themeText}还有可以简化和稳定的地方。`;
}

export function recommendation(category, theme) {
  if (category === 'user-correction' && theme === 'design') {
    return '把反复出现的设计纠正归纳成少量可检查的标准，放进现有设计工作流和验收清单，再用真实页面验证。';
  }
  const themeText = themeLabel(theme);
  const mapping = {
    'user-correction': `把你反复纠正的做法写成一条清楚、可执行的 devrules 规则，并用一个真实场景测试它是否生效。`,
    'durable-priority': '把偏好放在正确层级：只属于某个项目的留在项目里，多个项目都一致的再进入公共规则。',
    'scope-feedback': '先核对现有范围约束；如果责任面已经存在，就定位哪个入口没有执行它并补回归样例，不再增加同义规则。',
    'repeated-manual-work': '先接入现有重复任务自动化工作流；只有现有责任面确实缺失时才补工具或流程。',
    failure: `先稳定复现${themeText}里的同类失败，查清根因，只修真正负责这件事的流程或脚本，不用重试和兜底掩盖问题。`,
    'route-or-capability-gap': '补全任务到正确规则、Skill 和工具的映射，让 Agent 一开始就走对路径，同时不增加所有任务都要读取的内容。',
    'verification-gap': '要求每次改完都运行最贴近改动的检查，并在结论里明确说明什么已经验证、什么还没有验证。',
    'verification-evidence': '保持现有做法，继续观察效果，不因为正向结果再增加规则。',
  };
  return mapping[category] || `只调整${themeText}里真正反复出现的问题，不扩大到无关规则。`;
}

export function rationale(category) {
  const mapping = {
    'user-correction': '同一件事多次依赖你口头纠正，说明规则没有真正进入执行习惯；把它写清楚能减少以后反复沟通。',
    'durable-priority': '这样既能让重要偏好长期生效，又不会把某个项目的特殊要求错误地扩散到所有项目。',
    'scope-feedback': '无意义的扩张会增加回归、验证和并发冲突；把限制写死可以让 Agent 更稳定地保持小改动。',
    'repeated-manual-work': '这些步骤已经反复出现，自动化可以节省你的时间；保留预览和确认又不会让系统擅自做决定。',
    failure: '只有修掉根因才能减少复发；增加重试或宽松兜底只会让问题更难发现。',
    'route-or-capability-gap': '一开始选对路径能减少无效搜索、错误工具调用和上下文浪费，也比增加全局规则更轻。',
    'verification-gap': '有直接验证才能判断事情是否真的完成，也能在失败时更快定位是哪一步出了问题。',
    'verification-evidence': '现有机制已经有效时继续加规则只会增加复杂度，没有实际收益。',
  };
  return mapping[category] || '只处理反复出现的问题，能改善系统而不让 devrules 越来越臃肿。';
}

export function verificationPlan(category, signature) {
  const mapping = {
    'user-correction': '增加包含该纠正场景的专项 fixture；确认路由后执行行为符合新约束，且无关任务不受影响。',
    'durable-priority': '用至少两个独立任务族的证据复核适用范围；运行对应规则或路由自测，并确认项目特有内容未进入共享模板。',
    'scope-feedback': '构造会诱发范围扩张的回归样例；确认计划、最终 diff 和验证集合都保持在证据支持的边界内。',
    'repeated-manual-work': '验证 dry-run 零写入、apply 只写声明目标、第二次 apply 幂等，并检查失败状态和审计输出。',
    failure: `先用 fixture 稳定复现 ${signature || 'failure'}，再运行对应专项自测，确认根因消失且失败没有被静默降级。`,
    'route-or-capability-gap': '运行路由查询、目录审计和对应 Skill/工具自测；确认目标任务命中正确能力，无关任务不新增上下文。',
    'verification-gap': '用实现但缺少验证的 fixture 证明闸门会报告缺口，再补充新鲜证据并确认状态转为可验收。',
    'verification-evidence': '继续监测后续周期的成功与复发计数；没有负向证据时保持现状。',
  };
  return mapping[category] || '运行最接近改动责任面的专项自测，并比较后续周期的复发率。';
}
