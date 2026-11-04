import path from 'node:path';

import { atomicWriteFile } from './safe-files.mjs';
import { TESTFLIGHT_APPROVAL_GATES, assertValidTestFlightState } from './apple-testflight-control-state.mjs';
import { resolveTestFlightRepoPath } from './apple-testflight-control-repository.mjs';

export function renderTestFlightControl(state) {
  assertValidTestFlightState(state);
  const files = new Map();
  files.set('docs/testflight/INDEX.zh-CN.md', renderIndex(state));
  for (const build of state.builds) {
    files.set(`docs/testflight/builds/${String(build.buildNumber).padStart(4, '0')}.md`, renderBuild(state, build));
  }
  for (const candidate of state.releaseCandidates) {
    files.set(
      `docs/app-store/releases/${candidate.candidateId}/release-review.zh-CN.md`,
      renderCandidate(state, candidate),
    );
  }
  return files;
}

export async function writeTestFlightControl(repo, files) {
  for (const [relative, content] of files) {
    const resolved = await resolveTestFlightRepoPath(repo, relative, { label: 'generated TestFlight artifact' });
    await atomicWriteFile(resolved.target, content);
  }
}

function renderIndex(state) {
  const latest = state.builds.at(-1);
  const pending = latest.qa.tests.filter((test) => ['pending', 'failed', 'blocked'].includes(test.status));
  const rows = state.builds.map((build) => (
    `| ${build.marketingVersion} (${build.buildNumber}) | ${build.distribution.status} | ${build.qa.status} | `
    + `[查看](./builds/${String(build.buildNumber).padStart(4, '0')}.md) |`
  )).join('\n');
  const candidates = state.releaseCandidates.length
    ? state.releaseCandidates.map((candidate) => `- \`${candidate.candidateId}\`：${candidate.status}`).join('\n')
    : '- 尚未选择正式发布候选。';
  return `# ${state.app.name} TestFlight 当前测试面板

> 由 \`devrules apple testflight\` 生成；权威状态为 \`docs/testflight/state.json\`。

## 当前 Build

- 测试身份：\`${latest.marketingVersion} (${latest.buildNumber})\`
- TestFlight：\`${latest.distribution.status}\`
- 真机 QA：\`${latest.qa.status}\`
- 源提交：\`${latest.source.commit ?? '未知（初始化遗留）'}\`
- 首个受管 Build：\`${state.policy.firstManagedBuild}\`；此前历史不追溯。

## 当前需要验证

${pending.length ? pending.map((test) => `- [ ] **${test.id} · ${test.title}**：${test.expected}`).join('\n') : '- 当前 Build 没有待处理测试项。'}

## Build 历史

| Build | 分发状态 | QA 状态 | 记录 |
|---|---|---|---|
${rows}

## 正式发布候选

${candidates}
`;
}

function renderBuild(state, build) {
  const changes = build.delta.changes.length
    ? build.delta.changes.map((change) => `- **${change.category}**：${change.summary}`).join('\n')
    : '- 这是初始化基线，不重建此前变更历史。';
  const tests = build.qa.tests.map((test) => {
    const steps = test.steps.map((step, index) => `   ${index + 1}. ${step}`).join('\n');
    return `### ${test.id} · ${test.title}

- 优先级：\`${test.priority}\`
- 状态：\`${test.status}\`
- 预期：${test.expected}
- 设备：${test.device ?? '待记录'}
- 系统：${test.os ?? '待记录'}
- 证据：${test.evidence ?? '待记录'}

${steps || '   1. 按验收说明执行。'}
`;
  }).join('\n');
  const defects = build.defects.length
    ? build.defects.map((defect) => (
      `| ${defect.id} | ${defect.severity} | ${defect.status} | ${defect.title} | ${defect.resolvedInBuild ?? '-'} |`
    )).join('\n')
    : '| - | - | - | 当前无已记录缺陷 | - |';
  return `# ${state.app.name} ${build.marketingVersion} (${build.buildNumber}) 测试记录

> 自动生成阅读视图。测试状态和缺陷通过 \`devrules apple testflight record-qa\` 更新。

## 构建身份

- 受管序号：${build.managedSequence}
- 初始化基线：${build.adoptedBaseline ? '是' : '否'}
- 源提交：\`${build.source.commit ?? '未知'}\`
- 差异比较提交：\`${build.source.comparisonCommit}\`
- Apple Build ID：\`${build.distribution.appleBuildId ?? '待回读'}\`
- IPA SHA-256：\`${build.distribution.ipaSha256 ?? '待记录'}\`
- 分发状态：\`${build.distribution.status}\`
- 真机 QA：\`${build.qa.status}\`

## 相对上一受管 Build 的变化

${changes}

## 真机验证卡

${tests}
## 缺陷

| ID | 严重度 | 状态 | 问题 | 修复 Build |
|---|---|---|---|---|
${defects}

## 已知限制

${build.knownIssues.length ? build.knownIssues.map((item) => `- ${item}`).join('\n') : '- 无。'}
`;
}

function renderCandidate(state, candidate) {
  const approvals = TESTFLIGHT_APPROVAL_GATES.map((gate) => {
    const approval = candidate.approvals.find((item) => item.gate === gate);
    const current = approval?.fingerprint === candidate.materialFingerprint;
    return `| ${gate} | ${current ? '已确认' : '待用户明确确认'} | ${approval?.confirmedAt ?? '-'} |`;
  }).join('\n');
  return `# ${state.app.name} ${candidate.releaseVersion} 正式发布审核包

## 精确候选

- Candidate：\`${candidate.candidateId}\`
- TestFlight Build：\`${candidate.releaseVersion} (${candidate.buildNumber})\`
- Git commit：\`${candidate.sourceCommit}\`
- Apple Build ID：\`${candidate.appleBuildId}\`
- IPA SHA-256：\`${candidate.ipaSha256}\`
- 物料指纹：\`${candidate.materialFingerprint}\`

## 面向用户的版本说明

${candidate.releaseNotes.map((item) => `- ${item}`).join('\n')}

## 已知限制

${candidate.knownLimitations.length ? candidate.knownLimitations.map((item) => `- ${item}`).join('\n') : '- 无已接受限制。'}

## 物料引用

${candidate.materialRefs.length ? candidate.materialRefs.map((item) => `- \`${item}\``).join('\n') : '- 尚未附加物料引用。'}

## 不可绕过的人工闸门

| 闸门 | 状态 | 确认时间 |
|---|---|---|
${approvals}

审批只对上述精确指纹有效。Build、版本说明、限制或物料内容变化会使旧审批失效。
`;
}
