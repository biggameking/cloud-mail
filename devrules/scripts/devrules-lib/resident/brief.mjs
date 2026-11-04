import fs from 'node:fs/promises';

import { atomicWriteFile } from '../safe-files.mjs';

export const BRIEF_INTERVAL_HOURS = 24;

export function briefDue(state, now = new Date(), intervalHours = BRIEF_INTERVAL_HOURS) {
  const writtenAt = Date.parse(state.brief?.writtenAt || '');
  if (!Number.isFinite(writtenAt)) return true;
  return new Date(now).getTime() - writtenAt >= intervalHours * 3600_000;
}

function line(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function renderBrief({ now = new Date(), status, plan, portfolio, profileExcerpt = '', logs = [], escalations = [], understanding = null, missionRuns = {}, usageSection = '' } = {}) {
  const lines = [`# 常驻代理简报 ${new Date(now).toISOString()}`, ''];
  const runEntries = Object.entries(missionRuns || {})
    .filter(([, value]) => value && value.lastRunAt)
    .sort((left, right) => String(right[1].lastRunAt).localeCompare(String(left[1].lastRunAt)))
    .slice(0, 8);
  if (runEntries.length > 0) {
    lines.push('', '## 自主推进（最近）');
    for (const [repo, value] of runEntries) {
      const first = line(String(value.lastSummary || '').split('\n')[0]).slice(0, 120);
      lines.push(`- ${line(repo)}｜${line(value.lastStatus)}｜${first || '(无摘要)'}`);
    }
  }
  if (understanding) {
    lines.push('', '## 理解层');
    const github = understanding.github || {};
    lines.push(github.available
      ? `- GitHub：${github.total} 仓库（${github.privateCount} 私有，近 30 天活跃 ${github.activeCount}）`
      : `- GitHub：不可用（${github.reason || 'unknown'}）`);
    if (understanding.missionCount > 0) {
      lines.push(`- 进行中任务：${understanding.missionCount}`);
      for (const mission of (understanding.missions || []).slice(0, 5)) {
        lines.push(`  - ${line(mission.repo)}：${line(mission.evidence.join(' '))}`);
      }
    } else {
      lines.push('- 进行中任务：0（无 WIP 分支/未合并 PR/脏树/计划文档信号）');
    }
    if (understanding.activeUnclonedCount > 0) {
      lines.push(`- 近 30 天活跃但未克隆：${understanding.activeUnclonedCount}（${(understanding.activeUncloned || []).slice(0, 5).map((entry) => line(entry.repo.split('/').pop())).join('、')}${understanding.activeUnclonedCount > 5 ? ' …' : ''}）`);
    }
  }
  if (escalations.length > 0) {
    lines.push('', '## 待你决策（ask-once）');
    for (const item of escalations.slice(0, 5)) {
      const age = item.createdAt ? item.createdAt.slice(0, 10) : '';
      lines.push(`- [${item.id}] ${line(item.title)}${item.source ? `（${line(item.source)}）` : ''}${age ? ` ${age}` : ''}`);
    }
    if (escalations.length > 5) lines.push(`- …还有 ${escalations.length - 5} 项，用 \`resident escalations\` 查看`);
  }
  if (status) {
    lines.push(
      `- 运行：${status.enabled ? '启用' : '停用'}（${status.mode}）；暂停：${status.paused ? '是' : '否'}`,
      `- 检查记账：今日 ${status.budget?.rounds ?? 0}/${status.budget?.dailyRounds ?? '不限'} 轮`,
      `- 上次 tick：${status.lastTick?.at || '从未'}（${status.lastTick?.actions ?? 0} 个动作）`,
    );
  }
  if (portfolio) {
    lines.push('', '## 仓库组合', `- 共 ${portfolio.repoCount} 个仓库；只读 ${portfolio.readOnlyCount} 个；脏工作树 ${portfolio.dirtyCount} 个`);
    for (const repo of portfolio.recentlyActive.slice(0, 6)) {
      lines.push(`- ${line(repo.name)} [${repo.policy}] ${repo.branch || '(无分支)'} ${repo.lastCommitAt ? repo.lastCommitAt.slice(0, 10) : '无提交'} 脏=${repo.dirtyFiles}`);
    }
  }
  if (plan?.inventory) {
    const counts = {};
    for (const item of plan.inventory) {
      const key = item.eligible ? `可推进:${item.reason}` : item.reason;
      counts[key] = (counts[key] || 0) + 1;
    }
    lines.push('', '## 会话状态');
    for (const [reason, count] of Object.entries(counts).sort()) lines.push(`- ${reason}: ${count}`);
    if (plan.actions?.length) {
      lines.push('', '## 待执行（本轮计划）');
      for (const action of plan.actions) lines.push(`- ${line(action.repoKey)} ${line(action.sessionId)} — ${line(action.goalObjective) || '(目标)'}`);
    }
  }
  if (logs.length > 0) {
    lines.push('', '## 最近活动');
    for (const entry of logs.slice(-8)) {
      lines.push(`- ${entry.ts} ${line(entry.action)} ${line(entry.status)} ${line(entry.sessionId)} ${line(entry.reason)}${entry.error ? ` error=${line(entry.error)}` : ''}`);
    }
  }
  if (profileExcerpt) {
    lines.push('', '## 操作者画像（摘要）', profileExcerpt.trim().slice(0, 1500));
  }
  if (usageSection && usageSection.trim()) {
    lines.push('', '## Token 用量（昨日）', usageSection.trim());
  }
  lines.push('');
  return lines.join('\n');
}

export async function readProfile(paths, maxChars = 3000) {
  try {
    const text = await fs.readFile(paths.profilePath, 'utf8');
    return text.trim().slice(0, Math.max(0, maxChars));
  } catch {
    return '';
  }
}

export async function writeBrief(paths, text) {
  await atomicWriteFile(paths.briefPath, text.endsWith('\n') ? text : `${text}\n`, { mode: 0o600 });
  return paths.briefPath;
}

export async function loadBrief(paths) {
  try {
    return await fs.readFile(paths.briefPath, 'utf8');
  } catch {
    return null;
  }
}
