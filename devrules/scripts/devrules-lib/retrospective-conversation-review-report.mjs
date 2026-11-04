function lineList(values, fallback = '- 无') {
  if (!values?.length) return fallback;
  return values.map((value) => `- ${value}`).join('\n');
}

function findingSection(finding) {
  const owner = finding.existingOwnerAudit;
  const lines = [
    `## ${finding.findingId}：${finding.summary}`,
    '',
    `- 分类：\`${finding.classification}\` / \`${finding.category}\``,
    `- 影响：${finding.impact}`,
    `- 证据：${finding.evidenceRefs.map((ref) => `\`${ref}\``).join(', ')}`,
    `- 因果状态：\`${finding.causalStatus}\``,
    `- 置信度：\`${finding.confidence}\``,
  ];
  if (finding.rootCause) lines.push(`- 已确认根因：${finding.rootCause}`);
  lines.push(
    `- 现有覆盖：\`${owner.coverage}\``,
    `- 处置：\`${owner.disposition}\``,
    `- 当前责任主体：\`${owner.canonicalOwner}\``,
    `- 已审查责任主体：${owner.inspectedOwners.map((entry) => `\`${entry}\``).join(', ')}`,
    `- 责任判断：${owner.rationale}`,
    '',
    '建议：',
    '',
    finding.recommendation.summary,
    '',
    '验收检查：',
    '',
    lineList(finding.recommendation.acceptanceChecks),
  );
  if (owner.independentContract) {
    lines.push(
      '',
      '独立契约证据：',
      '',
      `- 触发：${owner.independentContract.trigger}`,
      `- 状态：${owner.independentContract.state}`,
      `- 验证：${owner.independentContract.verification}`,
      `- 复用：${owner.independentContract.reuse}`,
    );
  }
  return lines.join('\n');
}

function improvementSection(improvement) {
  return [
    `## ${improvement.improvementId}：${improvement.action}`,
    '',
    improvement.summary,
    '',
    `- 对应发现：${improvement.findingIds.map((entry) => `\`${entry}\``).join(', ')}`,
    `- 当前责任主体：${improvement.canonicalOwners.map((entry) => `\`${entry}\``).join(', ')}`,
    `- 被替代指引：${improvement.displacedGuidance.length ? improvement.displacedGuidance.join('; ') : '无'}`,
    '',
    '验收检查：',
    '',
    lineList(improvement.acceptanceChecks),
  ].join('\n');
}

function absorptionSection(review) {
  if (!review.absorption) return [];
  const progress = review.absorption;
  return [
    '## 用户意图与增量反思',
    '',
    `- 已审查至：\`${progress.throughEventRef}\``,
    `- 上次反思：${progress.previousReviewId || '首次关联'}`,
    `- 重审原因：${progress.rereviewReason || '新增或未完成内容；不是定期重做'}`,
    '',
    ...progress.intentAssessments.flatMap((item) => [
      `### ${item.goalRevisionId}`,
      '',
      `期望：${item.expectedMode}；实际：${item.observedMode}；匹配判断：${item.alignment}。`,
      item.impact,
      `证据：${item.evidenceRefs.join(', ')}`,
      '',
    ]),
    '进度记录不等于改进已实施或效果已验证。原始对话、周期复审及共享规则均不因本记录而改变。',
    '',
  ];
}

export function renderConversationReviewReport(review) {
  const coverage = review.coverage;
  const metrics = Object.entries(review.metrics)
    .filter(([key]) => key !== 'countsAreDiagnosticOnly')
    .map(([key, value]) => `| ${key} | ${value} |`)
    .join('\n');
  const timeline = review.steeringTimeline.map((event) => (
    `| ${event.sequence} | \`${event.eventRef}\` | ${event.kind} | ${event.summary} | ${event.effect} |`
  )).join('\n');
  const goals = review.goalRevisions.map((goal) => (
    `| ${goal.sequence} | \`${goal.revisionId}\` | ${goal.status} | ${goal.summary} | ${goal.reason} |`
  )).join('\n');
  return [
    '# 定向长对话复盘',
    '',
    `- 复盘：\`${review.reviewId}\``,
    `- 生成时间：${review.generatedAt}`,
    `- 分析模式：\`${review.analysisMode}\``,
    `- 对话：\`${review.source.conversationRef}\`（${review.source.title}）`,
    `- 项目：\`${review.source.projectRef}\`（${review.source.projectLabel}）`,
    `- 覆盖：\`${coverage.status}\`（${coverage.reviewedTurns}/${coverage.totalTurns} 轮）`,
    `- 用户干预映射：${coverage.mappedUserInterventionCount}/${coverage.userInterventionCount}`,
    '',
    '以下计数仅用于诊断，不是验收证据，也不会自动触发系统变更。',
    '',
    '## 覆盖账本',
    '',
    `- 范围：\`${coverage.scope}\``,
    `- 分页完整：${coverage.paginationComplete}`,
    `- 时间顺序完整：${coverage.chronological}`,
    `- 精确事件顺序已保留：${coverage.exactEventOrderPreserved}`,
    `- 覆盖限制：${coverage.limitations.length ? coverage.limitations.join('; ') : '无'}`,
    '',
    '| 指标 | 值 |',
    '| --- | ---: |',
    metrics,
    '',
    '## 目标修订时间线',
    '',
    '| 序号 | 修订 | 状态 | 结果 | 原因 |',
    '| ---: | --- | --- | --- | --- |',
    goals,
    '',
    '## 方向修正时间线',
    '',
    '| 序号 | 证据 | 类型 | 事件 | 影响 |',
    '| ---: | --- | --- | --- | --- |',
    timeline,
    '',
    ...absorptionSection(review),
    '# 发现与现有责任主体核对',
    '',
    review.findings.map(findingSection).join('\n\n'),
    '',
    '# 整合改进方案',
    '',
    review.improvements.map(improvementSection).join('\n\n'),
    '',
    '# 限制',
    '',
    lineList(review.limitations, '- 无'),
    '',
    '# 隐私边界',
    '',
    '- 保存原始对话：false',
    '- 证据引用包含原文：false',
    '- 保留已知密钥或私有路径：false',
    '',
  ].join('\n');
}
