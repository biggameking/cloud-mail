import fs from 'node:fs';
import path from 'node:path';

const COVERAGE_CONTRACTS = {
  'user-correction:design': {
    ownerPaths: [
      'rules/design-agent-rules.md',
      'workflows/reference-ui-reproduction.md',
      'routing/domains/product-design.json',
    ],
    recommendation: '不要再加一套独立设计规范；把现有参考图复刻工作流、按需 Skill 路由和真实截图对比作为同一条执行链，用中英文路由样例和实际页面复刻持续检验它。',
    rationale: '问题不在于缺少“重视设计”的口号，而在于要求没有一路落到工具选择、生产实现和视觉验收；把现有责任面串起来，既能提高相似度，也不会让所有 UI 任务背上额外流程。',
  },
  'scope-feedback:scope': {
    ownerPaths: [
      'rules/change-health.md',
      'workflows/code-change.md',
    ],
    recommendation: '现有范围责任面已经存在，不再增加同义规则，也不能仅凭文件存在认定行为有效；以后复发时应定位是哪条路由或执行行为绕过了直接执行与证据封闭要求，并为那个真实入口补回归样例。',
    rationale: '继续堆“不要过度开发”的文字只会重复现有机制，真正有效的是用行为回归证明 Agent 在会诱发扩张的任务里仍能保持最小改动，同时保留真实安全边界。',
    behaviorVerification: {
      profile: 'scope-discipline',
      evidencePaths: [
        'scripts/code-health-selftest.mjs',
        'scripts/routing-benchmark-corpus.json',
      ],
      expectation: 'Review must require a focused regression that distinguishes direct local execution, unsupported defensive expansion, and contract-required safety handling.',
    },
  },
  'repeated-manual-work:automation': {
    ownerPaths: [
      'workflows/repeatable-task-automation.md',
    ],
    recommendation: '不再新增一套自动化原则；只把确认会重复的具体操作接入现有可预览、可恢复、可幂等的自动化工作流，并给该入口补专项自测。',
    rationale: '现有机制已经覆盖安全自动化的基本边界，复发更可能是没有命中或没有执行，而不是规则缺失。',
  },
  'route-or-capability-gap:routing': {
    ownerPaths: [
      'routing/root.json',
      'scripts/devrules-lib/skills-profile-defaults.mjs',
    ],
    recommendation: '继续维护“任务路由到规则、再路由到按需 Skill 和工具”的映射，并把典型中英文任务做成回归样例；能力清单漂移时先修权威状态，不把相关 Skill 全局加载。',
    rationale: '选错工具通常发生在入口识别和能力状态之间；修这条映射比增加所有任务都读取的全局说明更直接，也更省上下文。',
  },
  'verification-gap:verification': {
    ownerPaths: [
      'workflows/code-change.md',
      'scripts/work-receipt.mjs',
    ],
    recommendation: '让现有验证门在完成后写一份设备私有的精简工作回执，只保留目标、改动路径、验证结果和限制；以后通过查询回执追溯，不在项目里堆完整日志。',
    rationale: '验证规则本身已经存在，缺的是可长期检索的结果载体；私有回执既能给后续复盘提供证据，也避免泄露路径、凭据和对话原文。',
  },
};

function fileExists(templateRoot, target) {
  try {
    return fs.statSync(path.join(templateRoot, target)).isFile();
  } catch {
    return false;
  }
}

export const COVERED_RECURRENCE_THRESHOLD = 3;

function absorptionDisposition(candidate, coverage) {
  if (candidate.category === 'verification-evidence') {
    return {
      action: 'skip',
      reasonCode: 'positive-evidence-not-a-gap',
      reason: 'positive verification evidence is measurement input, not a shared-system gap',
    };
  }
  if (candidate.lifecycle === 'rejected') {
    return {
      action: 'skip',
      reasonCode: 'reviewed-and-rejected',
      reason: 'the governed candidate was explicitly rejected and is not reopened automatically',
    };
  }
  if (candidate.effectiveness?.assessment === 'no-recurrence-observed') {
    return {
      action: 'skip',
      reasonCode: coverage?.status === 'existing-owner'
        ? 'existing-owner-effective-no-recurrence'
        : 'effective-change-no-recurrence',
      reason: 'a mature post-change observation window found no recurrence under the effective runtime',
    };
  }
  if (candidate.effectiveness?.assessment === 'recurrence-observed') {
    return {
      action: 'optimize',
      reasonCode: coverage?.status === 'existing-owner'
        ? 'effective-owner-recurrence'
        : 'effective-change-recurrence',
      reason: 'the problem recurred under a runtime newer than the recorded effectiveness boundary',
    };
  }
  if (coverage?.status === 'partial-owner' || coverage?.status === 'missing-owner') {
    return {
      action: 'optimize',
      reasonCode: `${coverage.status}-repair`,
      reason: 'the declared owner contract is incomplete and needs repair before it can prevent recurrence',
    };
  }
  if (coverage?.status === 'existing-owner') {
    const execution = candidate.executionCoverage || {};
    if (Number(execution.reworkCount || 0) + Number(execution.blockedCount || 0) + Number(execution.failedCount || 0) > 0) {
      return {
        action: 'optimize',
        reasonCode: 'existing-owner-execution-friction',
        reason: 'the owner exists, but receipt-backed execution still required rework, remained blocked, or failed',
      };
    }
    // An owner that fully covers a pattern which keeps recurring is not missing
    // proof; it needs a decision to compile the rule into an executable check
    // or to reject the pattern explicitly.
    if (Number(candidate.observationCount || 0) >= COVERED_RECURRENCE_THRESHOLD) {
      return {
        action: 'decide',
        reasonCode: 'covered-owner-recurring',
        reason: 'the existing owner covers this pattern but it recurred repeatedly; decide to compile it into an executable check or reject it explicitly',
      };
    }
    return {
      action: 'verify',
      reasonCode: 'existing-owner-needs-behavior-proof',
      reason: 'owner presence prevents duplicate rule creation but does not prove the routed behavior is effective',
    };
  }
  return {
    action: 'review',
    reasonCode: 'no-declared-system-coverage',
    reason: 'no existing coverage contract owns this pattern, so a bounded owner decision is required',
  };
}

export function reconcileRetrospectiveSystemCoverage(candidates, templateRoot) {
  return candidates.map((candidate) => {
    const exact = COVERAGE_CONTRACTS[`${candidate.category}:${candidate.theme}`];
    const fallback = Object.entries(COVERAGE_CONTRACTS)
      .find(([key]) => key.startsWith(`${candidate.category}:`))?.[1];
    const contract = exact || fallback;
    if (!contract) return { ...candidate, absorption: absorptionDisposition(candidate, null) };
    const present = contract.ownerPaths.filter((target) => fileExists(templateRoot, target));
    const status = present.length === contract.ownerPaths.length
      ? 'existing-owner'
      : present.length > 0
        ? 'partial-owner'
        : 'missing-owner';
    const behaviorVerification = contract.behaviorVerification
      ? {
          ...contract.behaviorVerification,
          status: status === 'existing-owner' ? 'regression-required' : 'owner-repair-required',
        }
      : { status: 'not-required' };
    const systemCoverage = {
      status,
      coverageKind: 'owner-presence',
      ownerPaths: contract.ownerPaths,
      presentOwnerPaths: present,
      behaviorVerification,
      recommendation: status === 'existing-owner' ? contract.recommendation : candidate.recommendation,
      rationale: status === 'existing-owner' ? contract.rationale : candidate.rationale,
    };
    return {
      ...candidate,
      systemCoverage,
      absorption: absorptionDisposition(candidate, systemCoverage),
      recommendation: status === 'existing-owner' ? contract.recommendation : candidate.recommendation,
      rationale: status === 'existing-owner' ? contract.rationale : candidate.rationale,
    };
  });
}
