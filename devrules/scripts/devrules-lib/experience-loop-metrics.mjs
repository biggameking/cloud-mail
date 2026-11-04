// Read-only measurement for the experience loop (docs/experience-loop.md).
// Project side: how many adopted projects hold lessons or Debug cases, and how
// many lessons/cases are new inside the window. Runtime side: the device-private
// metrics log written by hooks/experience-loop-core.mjs in shadow or active mode.
import fs from 'node:fs/promises';
import path from 'node:path';

import { experienceMetricsFile, readProjectExperience } from '../../hooks/experience-loop-core.mjs';
import { findGitRepos } from './repo-discovery.mjs';
import { privateProjectIdentity } from './retrospective-privacy.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

async function exists(target) {
  return fs.access(target).then(() => true).catch(() => false);
}

async function projectRulesDir(repo) {
  if (await exists(path.join(repo, 'devrules', 'always-readme.md'))) return path.join(repo, 'devrules');
  if (await exists(path.join(repo, 'always-readme.md')) && await exists(path.join(repo, 'hooks', 'hooks.json'))) return repo;
  return null;
}

async function caseFileIds(rulesDir) {
  const names = await fs.readdir(path.join(rulesDir, 'debug', 'cases')).catch(() => []);
  return names.filter((name) => /^DBG-.+\.json$/.test(name)).map((name) => name.slice(0, -5));
}

function caseDate(id) {
  const match = /^DBG-(\d{4})(\d{2})(\d{2})-/.exec(id);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

async function readMetricLines(file) {
  const lines = [];
  for (const candidate of [`${file}.1`, file]) {
    const text = await fs.readFile(candidate, 'utf8').catch(() => '');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { lines.push(JSON.parse(line)); } catch { /* a torn line is skipped */ }
    }
  }
  return lines;
}

function ratio(numerator, denominator) {
  return denominator > 0 ? Number((numerator / denominator).toFixed(3)) : null;
}

export function summarizeLoopMetrics(records, cutoffIso) {
  const inWindow = records.filter((record) => String(record.at || '') >= cutoffIso);
  const byKind = (kind) => inWindow.filter((record) => record.kind === kind);
  const sessions = (items) => new Set(items.map((record) => record.sessionRef).filter(Boolean)).size;
  const prompts = byKind('capture-prompt');
  const outcomes = byKind('capture-outcome');
  const recalls = byKind('recall');
  const recallWithEntries = recalls.filter((record) => record.entryCount > 0);
  const injected = recallWithEntries.filter((record) => record.mode === 'active');
  const cited = byKind('recall-cited');
  const citedInjected = cited.filter((record) => record.injected === true);
  const count = (items, predicate) => items.filter(predicate).length;
  return {
    records: inWindow.length,
    modes: [...new Set(inWindow.map((record) => record.mode).filter(Boolean))].sort(),
    hosts: [...new Set(inWindow.map((record) => record.host).filter(Boolean))].sort(),
    capture: {
      questionMetrics: 'historical-retired',
      repairEpisodeSessions: sessions(byKind('repair-episode')),
      repairEpisodesWithExperienceWrite: count(byKind('repair-episode'), (record) => record.experienceWrites > 0),
      promptsEmitted: count(prompts, (record) => record.emitted === true),
      promptsShadow: count(prompts, (record) => record.emitted !== true),
      captured: count(outcomes, (record) => record.outcome === 'captured'),
      declined: count(outcomes, (record) => record.outcome === 'declined'),
      unanswered: count(outcomes, (record) => record.outcome === 'unanswered'),
      experienceWriteSessions: sessions(byKind('experience-write')),
      captureRate: ratio(count(outcomes, (record) => record.outcome === 'captured'), count(prompts, (record) => record.emitted === true)),
    },
    recall: {
      routedSessions: sessions(recalls),
      routedEvents: recalls.length,
      eventsWithEntries: recallWithEntries.length,
      eventsWithoutEntries: recalls.length - recallWithEntries.length,
      hitRate: ratio(recallWithEntries.length, recalls.length),
      injectedSessions: sessions(injected),
      shadowSessionsWithEntries: sessions(recallWithEntries.filter((record) => record.mode !== 'active')),
      citedSessions: sessions(citedInjected),
      citedShadowSessions: sessions(cited.filter((record) => record.injected !== true)),
      citationRate: ratio(sessions(citedInjected), sessions(injected)),
      meanBytes: recallWithEntries.length
        ? Math.round(recallWithEntries.reduce((sum, record) => sum + Number(record.bytes || 0), 0) / recallWithEntries.length)
        : 0,
    },
  };
}

export async function experienceLoopMetrics({ root, sinceDays = 7, now = new Date(), env = process.env } = {}) {
  const windowDays = Number.isFinite(Number(sinceDays)) && Number(sinceDays) > 0 ? Number(sinceDays) : 7;
  const cutoff = new Date(now.getTime() - windowDays * DAY_MS);
  const cutoffDate = cutoff.toISOString().slice(0, 10);
  const projects = [];
  let templateSources = 0;
  for (const repo of await findGitRepos(root)) {
    const rulesDir = await projectRulesDir(repo);
    if (!rulesDir) continue;
    // The template source keeps template-review memory, not product lessons.
    if (rulesDir === repo) {
      templateSources += 1;
      continue;
    }
    const { lessons } = readProjectExperience(rulesDir);
    const cases = await caseFileIds(rulesDir);
    const identity = privateProjectIdentity(repo);
    projects.push({
      projectRef: identity.projectRef,
      projectLabel: identity.projectLabel,
      lessonCount: lessons.length,
      undatedLessons: lessons.filter((entry) => !entry.date).length,
      newLessons: lessons.filter((entry) => entry.date && entry.date >= cutoffDate).length,
      debugCaseCount: cases.length,
      newDebugCases: cases.filter((id) => caseDate(id) >= cutoffDate).length,
    });
  }
  projects.sort((left, right) => right.lessonCount - left.lessonCount || left.projectLabel.localeCompare(right.projectLabel));
  const lessonTotal = projects.reduce((sum, project) => sum + project.lessonCount, 0);
  const topThree = projects.slice(0, 3).reduce((sum, project) => sum + project.lessonCount, 0);
  const metricsFile = experienceMetricsFile(env);
  return {
    schemaVersion: 1,
    command: 'debug loop-metrics',
    status: 'pass',
    rootRef: privateProjectIdentity(root, { includeLabel: false }).projectRef,
    window: { days: windowDays, since: cutoffDate },
    projects: {
      adopted: projects.length,
      templateSourcesExcluded: templateSources,
      withLessons: projects.filter((project) => project.lessonCount > 0).length,
      withDebugCases: projects.filter((project) => project.debugCaseCount > 0).length,
      lessonTotal,
      newLessons: projects.reduce((sum, project) => sum + project.newLessons, 0),
      debugCaseTotal: projects.reduce((sum, project) => sum + project.debugCaseCount, 0),
      newDebugCases: projects.reduce((sum, project) => sum + project.newDebugCases, 0),
      topThreeLessonShare: ratio(topThree, lessonTotal),
      items: projects,
    },
    loop: {
      metricsLog: await exists(metricsFile) ? 'present' : 'absent',
      ...summarizeLoopMetrics(await readMetricLines(metricsFile), cutoff.toISOString()),
    },
  };
}
