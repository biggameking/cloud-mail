import { redactRetrospectiveText, stableRef } from './retrospective-privacy.mjs';
import {
  PROJECT_TRUTH_SIGNAL_RULES,
} from './retrospective-signal-rules.mjs';
import {
  rationale,
  recommendation,
  verificationPlan,
} from './retrospective-candidate-copy.mjs';
import { buildExperienceEpisodes } from './retrospective-experience.mjs';
import {
  buildRetrospectiveExecutionChains,
  summarizeCandidateExecution,
} from './retrospective-execution-chain.mjs';
import {
  buildRetrospectiveFamilies,
  deduplicateRetrospectiveSessions,
} from './retrospective-family.mjs';
import {
  mergeRetrospectiveCandidateLifecycle,
  retrospectiveCandidateSortScore,
} from './retrospective-candidate-lifecycle.mjs';
import { retrospectiveCandidateGovernance } from './retrospective-candidate-governance.mjs';

export { buildRetrospectiveFamilies, deduplicateRetrospectiveSessions };

const SIGNAL_RULES = [
  {
    category: 'user-correction',
    owner: 'agent-rule-or-workflow',
    strength: 'direct',
    roles: new Set(['user']),
    pattern: /\b(?:wrong|misunderstood|not what i|stop doing|that is not|do not repeat)\b|不对|不是这个|误解|理解错|搞错|别再|不要再|纠正/iu,
  },
  ...PROJECT_TRUTH_SIGNAL_RULES,
  {
    category: 'durable-priority',
    owner: 'project-memory-or-agent-rule',
    strength: 'direct',
    roles: new Set(['user']),
    pattern: /\b(?:prefer|important|must|should|please ensure|do not)\b|我希望|我更|我主要|重点|必须|务必|请确保|不要/iu,
  },
  {
    category: 'scope-feedback',
    owner: 'change-health',
    strength: 'direct',
    roles: new Set(['user']),
    pattern: /\b(?:overengineer|too complex|scope creep|concise|too verbose)\b|过度|太复杂|不要扩展|范围扩大|啰嗦|简洁/iu,
  },
  {
    category: 'repeated-manual-work',
    owner: 'script-workflow-or-template',
    strength: 'direct',
    roles: new Set(['user']),
    pattern: /\b(?:weekly|recurring|repeated|every time|automate|automation)\b|每周|定期|反复|重复|每次|自动化/iu,
  },
  {
    category: 'failure',
    owner: 'root-cause-workflow-or-script',
    strength: 'moderate',
    roles: new Set(['assistant', 'tool-output', 'tool', 'unknown']),
    pattern: /\b(?:error|failed|failure|exception|timeout|timed out|hang|blocked|permission denied|not found|exit code [1-9])\b|错误|失败|异常|超时|卡住|阻塞|权限拒绝|找不到/iu,
  },
  {
    category: 'route-or-capability-gap',
    owner: 'routing-skill-or-tool',
    strength: 'moderate',
    roles: new Set(['assistant', 'tool-output', 'tool', 'unknown']),
    pattern: /\b(?:no [a-z-]+ route|skill routing|plugin.+not installed|missing tool|unknown command|(?:tool|capability) unavailable|unavailable (?:tool|capability))\b|路由.*失败|技能.*缺失|工具.*不可用|插件.*未安装/iu,
  },
  {
    category: 'verification-evidence',
    owner: 'verification',
    strength: 'moderate',
    roles: new Set(['assistant', 'tool-output', 'tool', 'unknown']),
    pattern: /\b(?:pass(?:ed)?|succeeded|tests? passed|build succeeded|exit code 0|no issues found)\b|验收通过|测试通过|构建成功|没有发现问题/iu,
  },
];

const THEME_RULES = [
  ['privacy', /\b(?:secret|credential|privacy|cookie|keychain|api key|access token|auth token)\b|隐私|密钥|凭据|访问令牌|认证令牌/iu],
  ['verification', /\b(?:test|verify|build|lint|audit|evidence)\b|测试|验证|构建|审计|证据/iu],
  ['routing', /\b(?:route|routing|hook|skill|plugin|tool)\b|路由|钩子|技能|插件|工具/iu],
  ['automation', /\b(?:automate|automation|scheduler|weekly|script)\b|自动化|调度|每周|脚本/iu],
  ['git-release', /\b(?:git|commit|push|branch|release|tag)\b|提交|推送|分支|发布/iu],
  ['browser', /\b(?:browser|chrome|playwright|page)\b|浏览器|页面/iu],
  ['design', /\b(?:design|ui|ux|layout|visual)\b|设计|界面|布局|视觉/iu],
  ['architecture', /\b(?:architecture|module boundary|system boundary|dependency|refactor)\b|架构|模块|代码边界|系统边界|依赖|重构/iu],
  ['scope', /\b(?:scope|complex|verbose|concise|minimal)\b|范围|复杂|啰嗦|简洁|最小/iu],
  ['model-agent', /\b(?:model|agent|reasoning|codex|claude|cursor|opencode)\b|模型|智能体/iu],
];

const INJECTED_USER_CONTEXT = /(?:^\s*(?:<(?:system-reminder|app-context|permissions(?:\s+instructions)?|recommended_plugins|environment_context|skills_instructions|plugins_instructions|apps_instructions|local-command-caveat|local-command-stdout|turn_aborted)\b|#\s*AGENTS\.md instructions\b|\[\d+\]\s+(?:user|assistant|system|developer):|Generate a concise UI title\b|The objective below is user-provided data\b)|Treat the parent assignment as a context-rich handoff)/iu;

const MODEL_BRIDGE_REQUEST = /^\s*You are the model backend for an OpenAI-compatible chat completion\b/iu;
const DELEGATED_TASK_REQUEST = /^\s*#\s*Task Tool Invocation\b|---BEGIN TASK FROM PARENT AGENT---/iu;

/** Origin of a session, decided by its first non-injected user request. */
export function retrospectiveSessionOrigin(firstUserText) {
  if (MODEL_BRIDGE_REQUEST.test(firstUserText)) return 'model-bridge';
  if (DELEGATED_TASK_REQUEST.test(firstUserText)) return 'delegated-task';
  return 'human';
}

function signalTheme(text) {
  for (const [theme, pattern] of THEME_RULES) {
    if (pattern.test(text)) return theme;
  }
  return 'general';
}

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function evidenceWindow(text, match, radius = 180) {
  const start = Math.max(0, Number(match?.index || 0) - radius);
  const end = Math.min(text.length, Number(match?.index || 0) + String(match?.[0] || '').length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  const derived = `${prefix}${text.slice(start, end).trim()}${suffix}`;
  return redactRetrospectiveText(derived, { maxChars: Math.max(80, derived.length) }).text;
}

function negatedFailure(text, match) {
  const before = text.slice(Math.max(0, Number(match?.index || 0) - 40), Number(match?.index || 0));
  return /(?:\b(?:no|without|not)\b|没有|并无|未发现|不存在)[^。.!?\n]{0,24}$/iu.test(before);
}

function signalSignature(category, text) {
  if (category === 'failure' || category === 'route-or-capability-gap') {
    const signatures = [
      ['skill-authority', /\b(?:skill routing|sealed, current authority manifest|skill authority)\b|技能权威|技能清单.*封印/iu],
      ['permission-access', /\b(?:permission denied|unauthorized|forbidden|access denied|operation not permitted)\b|权限拒绝|无权访问|未授权/iu],
      ['timeout-hang', /\b(?:timeout|timed out|hang|stalled|deadlock)\b|超时|卡住|无响应|死锁/iu],
      ['command-missing', /\b(?:unknown command|command not found|no such command|unrecognized option)\b|未知命令|命令不存在|参数不支持/iu],
      ['dependency-module', /\b(?:module not found|cannot find module|missing package|dependency conflict|npm ERR)\b|模块不存在|依赖冲突|缺少依赖/iu],
      ['test-regression', /\b(?:failed tests?|test(?:s)? failed|assertion(?:error)?|snapshot failed)\b|测试失败|断言失败|回归失败/iu],
      ['compile-type', /\b(?:compile error|build failed|typecheck failed|type error|cannot find .* in scope)\b|编译失败|构建失败|类型错误/iu],
      ['network-remote', /\b(?:network error|connection refused|connection reset|dns|eof|fetch failed|remote.*unavailable|repository not found|tls.*error)\b|网络错误|连接失败|连接错误|远端不可用|仓库不存在/iu],
      ['patch-context', /\b(?:apply_patch verification failed|patch failed|invalid context)\b|补丁.*失败|上下文不匹配/iu],
      ['process-resource', /\b(?:out of memory|high cpu|process.*remain|resource exhausted)\b|内存不足|高 CPU|进程残留|资源耗尽/iu],
      ['filesystem-path', /\b(?:no such file|file not found|unable to open database file|read-only file system)\b|文件不存在|路径错误|无法打开数据库/iu],
    ];
    for (const [signature, pattern] of signatures) {
      if (pattern.test(text)) return signature;
    }
    return category === 'route-or-capability-gap' ? 'capability-selection' : 'other-failure';
  }
  if (category === 'verification-evidence') {
    if (/\btests? passed\b|测试通过/iu.test(text)) return 'test-pass';
    if (/\bbuild succeeded\b|构建成功/iu.test(text)) return 'build-pass';
    if (/\b(?:audit|lint|typecheck).*\bpass(?:ed)?\b|审计通过/iu.test(text)) return 'quality-gate-pass';
    return 'completion-evidence';
  }
  if (category === 'repeated-manual-work') {
    if (/\b(?:weekly|daily|scheduler|recurring)\b|每周|每日|定期|调度/iu.test(text)) return 'recurring-schedule';
    if (/\b(?:report|sync|backup|scan)\b|报告|同步|备份|扫描/iu.test(text)) return 'repeatable-operation';
    return 'automation-request';
  }
  return 'general';
}

export function createRetrospectiveEventAccumulator(options = {}) {
  const maxRetainedPerCategory = Math.max(1, Number(options.maxRetainedPerCategory || 40));
  const categoryCounts = {};
  const retainedCounts = {};
  const signals = [];
  const stats = {
    eventCount: 0,
    userEventCount: 0,
    assistantEventCount: 0,
    toolEventCount: 0,
    redactionCount: 0,
    truncatedEventCount: 0,
    implementationIntent: false,
    delegationHeaderObserved: false,
    delegatedIntentAvailable: false,
  };

  function consume(event) {
    if (event.role === 'user' && INJECTED_USER_CONTEXT.test(event.text)) return;
    if (event.role === 'assistant') {
      const taskHeader = event.text.match(/^Message Type:\s*NEW_TASK\b[\s\S]*?\bPayload:\s*([\s\S]*)$/u);
      if (taskHeader) {
        stats.delegationHeaderObserved = true;
        if (taskHeader[1].trim()) stats.delegatedIntentAvailable = true;
      }
    } else if (event.role === 'user' && stats.delegationHeaderObserved) {
      stats.delegatedIntentAvailable = true;
    }
    stats.eventCount += 1;
    stats.redactionCount += Number(event.redactionCount || 0);
    if (event.truncated) stats.truncatedEventCount += 1;
    if (event.role === 'user') {
      if (stats.userEventCount === 0) stats.sessionOrigin = retrospectiveSessionOrigin(event.text);
      stats.userEventCount += 1;
      if (/\b(?:implement|build|fix|change|edit|refactor|test|code)\b|实现|构建|修复|修改|重构|测试|代码/iu.test(event.text)) {
        stats.implementationIntent = true;
      }
    } else if (event.role === 'assistant') {
      stats.assistantEventCount += 1;
    } else if (event.role.startsWith('tool')) {
      stats.toolEventCount += 1;
    }
    for (const rule of SIGNAL_RULES) {
      if (!rule.roles.has(event.role)) continue;
      const match = event.text.match(rule.pattern);
      if (!match) continue;
      if (rule.category === 'failure' && negatedFailure(event.text, match)) continue;
      const excerpt = evidenceWindow(event.text, match);
      categoryCounts[rule.category] = (categoryCounts[rule.category] || 0) + 1;
      const retained = retainedCounts[rule.category] || 0;
      if (retained >= maxRetainedPerCategory) continue;
      retainedCounts[rule.category] = retained + 1;
      signals.push({
        signalRef: stableRef('signal', `${event.evidenceRef}:${rule.category}`),
        evidenceRef: event.evidenceRef,
        category: rule.category,
        owner: rule.owner,
        strength: rule.strength,
        theme: signalTheme(excerpt),
        signature: signalSignature(rule.category, excerpt),
        role: event.role,
        timestamp: event.timestamp,
        text: excerpt,
        ...(rule.candidate === false ? { candidate: false } : {}),
      });
    }
  }

  function finish(session) {
    if (
      stats.implementationIntent
      && stats.assistantEventCount > 0
      && stats.toolEventCount > 0
      && !categoryCounts['verification-evidence']
    ) {
      const signalRef = stableRef('signal', `${session.sessionId}:verification-gap`);
      signals.push({
        signalRef,
        evidenceRef: signalRef,
        category: 'verification-gap',
        owner: 'code-change-workflow',
        strength: 'weak',
        theme: 'verification',
        role: 'derived',
        timestamp: session.lastAt || '',
        text: 'Implementation activity was observed without a retained fresh verification signal.',
      });
      categoryCounts['verification-gap'] = 1;
    }
    return { ...stats, categoryCounts, signals };
  }

  return { consume, finish };
}

function confidence(cluster) {
  const direct = cluster.signals.filter((signal) => signal.strength === 'direct').length;
  if (direct > 0 && cluster.familyRefs.size > 1 && cluster.projectRefs.size > 1) return 'high';
  if (cluster.familyRefs.size > 1 || direct > 1) return 'medium';
  return 'low';
}


export function analyzeRetrospectiveSessions(sessions, options = {}) {
  const deduplicated = deduplicateRetrospectiveSessions(sessions);
  const families = buildRetrospectiveFamilies(deduplicated);
  const episodes = buildExperienceEpisodes(families);
  const executionChains = buildRetrospectiveExecutionChains(families, options.workReceipts);
  const chainByFamily = new Map(executionChains.map((chain) => [chain.familyRef, chain]));
  const episodeByFailureSignal = new Map(episodes.map((episode) => [episode.failureSignalRef, episode]));
  const periodStart = timestampValue(options.periodStart);
  const maxEvidence = Math.max(1, Number(options.maxEvidencePerCandidate || 5));
  const clusters = new Map();

  for (const family of families) {
    for (const signal of family.signals) {
      if (signal.candidate === false) continue;
      const episode = episodeByFailureSignal.get(signal.signalRef);
      const signature = episode?.signature || signal.signature || 'general';
      const key = `${signal.category}:${signal.theme}:${signature}`;
      const cluster = clusters.get(key) || {
        category: signal.category,
        theme: signal.theme,
        signature,
        owner: signal.owner,
        familyRefs: new Set(),
        projectRefs: new Set(),
        projectLabels: new Set(),
        signals: [],
        episodes: [],
      };
      cluster.familyRefs.add(family.familyRef);
      for (const projectRef of family.projectRefs) cluster.projectRefs.add(projectRef);
      for (const projectLabel of family.projectLabels) cluster.projectLabels.add(projectLabel);
      cluster.signals.push({
        ...signal,
        signature,
        familyRef: family.familyRef,
      });
      if (episode && !cluster.episodes.some((item) => item.episodeId === episode.episodeId)) {
        cluster.episodes.push(episode);
      }
      clusters.set(key, cluster);
    }
  }

  const previousById = new Map((options.previousCandidates || []).map((candidate) => [candidate.candidateId, candidate]));
  const matchedPreviousIds = new Set();
  const candidates = [...clusters.values()].map((cluster) => {
    const candidateId = stableRef('candidate', `${cluster.category}:${cluster.theme}:${cluster.signature}`);
    const legacyCandidateId = cluster.signature.startsWith('network-')
      && !['network-remote'].includes(cluster.signature)
      ? stableRef('candidate', `${cluster.category}:${cluster.theme}:network-remote`)
      : '';
    const exactPrevious = previousById.get(candidateId);
    const legacyPrevious = !exactPrevious && legacyCandidateId ? previousById.get(legacyCandidateId) : null;
    const previous = exactPrevious || legacyPrevious;
    if (exactPrevious || (legacyPrevious && !['reviewed', 'accepted', 'promoted', 'monitored', 'proven', 'revised', 'revise'].includes(legacyPrevious.lifecycle))) {
      matchedPreviousIds.add(previous.candidateId);
    }
    const currentSignals = cluster.signals.filter((signal) => timestampValue(signal.timestamp) >= periodStart);
    const sortedCurrentSignals = currentSignals
      .sort((a, b) => timestampValue(b.timestamp) - timestampValue(a.timestamp));
    const diverseEvidence = [];
    const seenTexts = new Set();
    const seenFamilies = new Set();
    for (const signal of sortedCurrentSignals) {
      const textKey = signal.text.replace(/\s+/g, ' ').trim();
      if (seenTexts.has(textKey) || seenFamilies.has(signal.familyRef)) continue;
      seenTexts.add(textKey);
      seenFamilies.add(signal.familyRef);
      diverseEvidence.push(signal);
      if (diverseEvidence.length >= maxEvidence) break;
    }
    if (diverseEvidence.length < maxEvidence) {
      for (const signal of sortedCurrentSignals) {
        const textKey = signal.text.replace(/\s+/g, ' ').trim();
        if (seenTexts.has(textKey)) continue;
        seenTexts.add(textKey);
        diverseEvidence.push(signal);
        if (diverseEvidence.length >= maxEvidence) break;
      }
    }
    const base = {
      candidateId,
      problemFingerprint: stableRef('problem', `${cluster.category}:${cluster.theme}:${cluster.signature}`),
      category: cluster.category,
      theme: cluster.theme,
      signature: cluster.signature,
      owner: cluster.owner,
      lifecycle: cluster.familyRefs.size > 1 ? 'corroborated' : 'observed',
      confidence: confidence(cluster),
      recommendation: recommendation(cluster.category, cluster.theme),
      rationale: rationale(cluster.category),
      verificationPlan: verificationPlan(cluster.category, cluster.signature),
      observationCount: cluster.signals.length,
      currentPeriodCount: currentSignals.length,
      familyCount: cluster.familyRefs.size,
      projectCount: cluster.projectRefs.size,
      familyRefs: [...cluster.familyRefs].sort(),
      executionCoverage: summarizeCandidateExecution(cluster.familyRefs, chainByFamily),
      projectLabels: [...cluster.projectLabels].sort(),
      evidence: diverseEvidence
        .map(({ evidenceRef, role, timestamp, text, strength, sourceId }) => ({
          evidenceRef,
          role,
          timestamp,
          text,
          strength,
          sourceId,
        })),
      signals: cluster.signals.map(({ signalRef, timestamp, devrulesRuntime }) => ({
        signalRef,
        timestamp,
        devrulesRuntime: devrulesRuntime || null,
      })),
      episodes: cluster.episodes,
    };
    base.governance = retrospectiveCandidateGovernance(base);
    if (legacyPrevious) {
      return {
        ...base,
        migratedFromCandidateId: legacyPrevious.candidateId,
        migrationReviewRequired: true,
        effectiveness: {
          baselineCount: base.observationCount,
          postDecisionCount: 0,
          preEffectiveRuntimeCount: 0,
          assessment: 'not-decided',
        },
      };
    }
    return mergeRetrospectiveCandidateLifecycle(base, exactPrevious, options);
  }).sort((a, b) => retrospectiveCandidateSortScore(b) - retrospectiveCandidateSortScore(a));

  for (const previous of options.previousCandidates || []) {
    if (matchedPreviousIds.has(previous.candidateId)) continue;
    if (['reviewed', 'accepted', 'promoted', 'monitored', 'proven', 'revised', 'revise'].includes(previous.lifecycle)) {
      const inactive = {
        ...previous,
        lifecycle: ({ accepted: 'reviewed', promoted: 'reviewed', monitored: 'reviewed', revise: 'revised' })[previous.lifecycle]
          || previous.lifecycle,
        currentPeriodCount: 0,
        evidence: [],
        signals: [],
      };
      candidates.push(mergeRetrospectiveCandidateLifecycle(inactive, previous, options));
    }
  }

  return {
    sessions: deduplicated,
    families,
    episodes,
    executionChains,
    candidates,
    summary: {
      sessionCount: deduplicated.length,
      duplicateUnitCount: sessions.length - deduplicated.length,
      familyCount: families.length,
      projectCount: new Set(families.flatMap((family) => family.projectRefs)).size,
      supportingSessionCount: families.reduce((sum, family) => sum + family.supportingSessionCount, 0),
      candidateCount: candidates.length,
      executionChainCount: executionChains.length,
      completeExecutionChainCount: executionChains.filter((chain) => chain.coverage === 'complete').length,
    },
  };
}
