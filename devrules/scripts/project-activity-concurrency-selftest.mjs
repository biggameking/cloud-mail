#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CONCURRENT_WRITER_WINDOW_MINUTES,
  concurrentWriterNotice,
  otherActiveWriters,
  recordProjectInteraction,
} from '../hooks/project-activity-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-activity-concurrency-'));
try {
  const activityDir = path.join(root, 'activity');
  const repo = path.join(root, 'repo');
  const otherRepo = path.join(root, 'other-repo');
  await fs.mkdir(repo);
  await fs.mkdir(otherRepo);
  const base = Date.parse('2026-10-01T10:00:00.000Z');
  const at = (minutes) => ({ env: { DEVRULES_PROJECT_ACTIVITY_DIR: activityDir }, now: () => new Date(base + minutes * 60_000) });
  const record = (surface, sessionId, kind, minutes, target = repo) => recordProjectInteraction(target, surface, {
    ...at(minutes), interactionKind: kind, sessionId,
  });

  // Two sessions editing one checkout see each other, never themselves.
  record('claude-code', 'session-a', 'tool', 0);
  record('codex', 'session-b', 'tool', 1);
  assert.deepEqual(otherActiveWriters(repo, 'claude-code', 'session-a', at(2)), [{ surface: 'codex', minutesAgo: 1 }]);
  assert.deepEqual(otherActiveWriters(repo, 'codex', 'session-b', at(2)), [{ surface: 'claude-code', minutesAgo: 2 }]);

  // A session that only chatted has not changed files.
  record('cursor', 'session-c', 'prompt', 2);
  assert.equal(otherActiveWriters(repo, 'claude-code', 'session-a', at(3)).some((entry) => entry.surface === 'cursor'), false);

  // Activity older than the window drops out.
  assert.deepEqual(otherActiveWriters(repo, 'claude-code', 'session-a', at(1 + CONCURRENT_WRITER_WINDOW_MINUTES + 1)), []);

  // A session without an id is never tracked, so it cannot raise a warning.
  record('claude-code', '', 'tool', 3);
  assert.equal(otherActiveWriters(repo, 'codex', 'session-b', at(4)).length, 1, 'only the identified claude-code session counts');

  // Another checkout is isolated.
  record('codex', 'session-d', 'tool', 4, otherRepo);
  assert.equal(otherActiveWriters(repo, 'claude-code', 'session-a', at(5)).some((entry) => entry.minutesAgo === 1 && entry.surface === 'codex'), false);
  assert.deepEqual(otherActiveWriters(otherRepo, 'codex', 'session-d', at(5)), []);

  // Sessions older than the retention window are pruned on the next write.
  record('claude-code', 'session-a', 'tool', 7 * 60);
  const marker = JSON.parse(await fs.readFile(record('claude-code', 'session-a', 'tool', 7 * 60).filePath, 'utf8'));
  assert.deepEqual(Object.values(marker.sessions).map((entry) => entry.surface), ['claude-code']);

  const notice = concurrentWriterNotice([{ surface: 'codex', minutesAgo: 3 }]);
  assert.match(notice, /另有 1 个 Agent 会话/);
  assert.match(notice, /git add -A/);
  assert.match(notice, /worktree/);
  assert.equal(concurrentWriterNotice([]), '');

  process.stdout.write('project activity concurrency selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
