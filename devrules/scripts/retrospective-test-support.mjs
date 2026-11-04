// Synthetic conversation stores and work receipts in one temporary home; no tests run on import.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { recordWorkReceipt } from './devrules-lib/work-receipts.mjs';

export async function write(filePath, content, mode = 0o644) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, { mode });
}

function jsonl(records) {
  return `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
}

export async function digest(filePath) {
  return crypto.createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

async function cursorFixture(filePath, project, token) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(filePath);
  try {
    database.exec(`
      CREATE TABLE composerHeaders (
        composerId TEXT PRIMARY KEY,
        workspaceId TEXT,
        createdAt INTEGER,
        lastUpdatedAt INTEGER,
        isArchived INTEGER,
        isSubagent INTEGER,
        recency INTEGER,
        checkpointAt INTEGER,
        value TEXT
      );
      CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);
    `);
    database.prepare(`
      INSERT INTO composerHeaders (
        composerId, workspaceId, createdAt, lastUpdatedAt, isArchived,
        isSubagent, recency, checkpointAt, value
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'cursor-one',
      'private-workspace',
      Date.parse('2026-07-23T05:00:00.000Z'),
      Date.parse('2026-07-23T05:01:00.000Z'),
      1,
      0,
      Date.parse('2026-07-23T05:01:00.000Z'),
      0,
      JSON.stringify({ composerId: 'cursor-one' }),
    );
    const insert = database.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)');
    insert.run(
      'bubbleId:cursor-one:user',
      JSON.stringify({
        type: 1,
        createdAt: '2026-07-23T05:00:00.000Z',
        text: `请自动化验证，但不要泄漏 ${token} 或 ${project}.`,
      }),
    );
    insert.run(
      'bubbleId:cursor-one:assistant',
      JSON.stringify({
        type: 2,
        createdAt: '2026-07-23T05:01:00.000Z',
        text: 'The focused verification passed.',
      }),
    );
  } finally {
    database.close();
  }
}

export async function fixture(homeDir) {
  const project = path.join(homeDir, 'Projects', 'private-app');
  const token = 'sk-abcdefghijklmnopqrstuvwxyz123456';
  const parentRecords = [
    {
      timestamp: '2026-07-20T01:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'codex-parent', cwd: project, source: 'cli', type: 'session_meta' },
    },
    {
      timestamp: '2026-07-20T01:01:00.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: `不对，我希望每周自动化复盘，但不要泄漏 ${token} 或 ${homeDir}/secret.txt` }],
      },
    },
    {
      timestamp: '2026-07-20T01:02:00.000Z',
      type: 'response_item',
      payload: { type: 'agent_message', message: 'The first command failed with permission denied.' },
    },
    {
      timestamp: '2026-07-20T01:03:00.000Z',
      type: 'response_item',
      payload: { type: 'function_call_output', output: 'tests passed; exit code 0' },
    },
    {
      timestamp: '2026-07-20T01:03:30.000Z',
      type: 'event_msg',
      payload: { type: 'task_complete' },
    },
  ];
  const activeStore = path.join(homeDir, 'codex-session-store');
  const activeRoot = path.join(homeDir, '.codex', 'sessions');
  const active = path.join(activeStore, '2026', '07', '20', 'parent.jsonl');
  const archived = path.join(homeDir, '.codex', 'archived_sessions', 'parent.jsonl');
  await write(active, jsonl(parentRecords));
  await write(archived, jsonl(parentRecords));
  await write(path.join(activeStore, '2026', '07', '20', 'child.jsonl'), jsonl([
    {
      timestamp: '2026-07-20T01:04:00.000Z',
      type: 'session_meta',
      payload: {
        id: 'codex-child',
        cwd: project,
        source: { subagent: { thread_spawn: { parent_thread_id: 'codex-parent' } } },
      },
    },
    {
      timestamp: '2026-07-20T01:05:00.000Z',
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ text: '不要把子 Agent 委派提示当成新的用户偏好。' }] },
    },
    {
      timestamp: '2026-07-20T01:06:00.000Z',
      type: 'response_item',
      payload: { type: 'agent_message', message: 'Tool timeout while checking the route.' },
    },
  ]));
  await fs.mkdir(path.dirname(activeRoot), { recursive: true });
  await fs.symlink(activeStore, activeRoot, process.platform === 'win32' ? 'junction' : 'dir');
  await write(path.join(homeDir, '.claude', 'projects', 'private-app', 'conversation.jsonl'), jsonl([
    {
      sessionId: 'claude-one',
      cwd: project,
      timestamp: '2026-07-21T02:00:00.000Z',
      type: 'user',
      message: { role: 'user', content: '我希望定期分析，重点是验证与根因。' },
    },
    {
      sessionId: 'claude-one',
      cwd: project,
      timestamp: '2026-07-21T02:01:00.000Z',
      type: 'assistant',
      message: { role: 'assistant', content: 'The verification command failed.' },
    },
  ]));
  await write(path.join(homeDir, '.factory', 'sessions', 'private-app', 'factory-one.jsonl'), jsonl([
    {
      id: 'factory-one',
      type: 'session_start',
      version: 1,
      cwd: project,
    },
    {
      id: 'factory-message-one',
      type: 'message',
      timestamp: '2026-07-21T03:00:00.000Z',
      message: { role: 'user', content: '请把重复的检查步骤沉淀为脚本。' },
    },
    {
      id: 'factory-message-two',
      type: 'message',
      timestamp: '2026-07-21T03:01:00.000Z',
      message: { role: 'assistant', content: [{ type: 'text', text: 'The first audit failed.' }] },
    },
  ]));

  const openRoot = path.join(homeDir, '.local', 'share', 'opencode', 'storage');
  await write(path.join(openRoot, 'session', 'project-one', 'ses_open.json'), JSON.stringify({
    id: 'ses_open',
    parentID: '',
    directory: project,
    time: { created: Date.parse('2026-07-22T03:00:00.000Z'), updated: Date.parse('2026-07-22T03:03:00.000Z') },
  }));
  await write(path.join(openRoot, 'message', 'ses_open', 'msg_user.json'), JSON.stringify({
    id: 'msg_user',
    role: 'user',
    sessionID: 'ses_open',
    time: { created: Date.parse('2026-07-22T03:00:00.000Z') },
  }));
  await write(path.join(openRoot, 'message', 'ses_open', 'msg_assistant.json'), JSON.stringify({
    id: 'msg_assistant',
    role: 'assistant',
    sessionID: 'ses_open',
    time: { created: Date.parse('2026-07-22T03:01:00.000Z'), completed: Date.parse('2026-07-22T03:03:00.000Z') },
  }));
  await write(path.join(openRoot, 'part', 'msg_user', 'part_user.json'), JSON.stringify({
    id: 'part_user',
    messageID: 'msg_user',
    sessionID: 'ses_open',
    type: 'text',
    text: '每次都要重复这个步骤，请做成自动化工作流。',
    time: { start: Date.parse('2026-07-22T03:00:00.000Z') },
  }));
  await write(path.join(openRoot, 'part', 'msg_assistant', 'part_assistant.json'), JSON.stringify({
    id: 'part_assistant',
    messageID: 'msg_assistant',
    sessionID: 'ses_open',
    type: 'text',
    text: 'The tool failed with an unknown command.',
    time: { start: Date.parse('2026-07-22T03:01:00.000Z') },
  }));

  await write(path.join(homeDir, '.gemini', 'tmp', 'chat-one', 'conversation.json'), JSON.stringify({
    id: 'gemini-one',
    cwd: project,
    messages: [
      { role: 'user', timestamp: '2026-07-23T04:00:00.000Z', content: '必须保持隐私，并提供测试验证。' },
      { role: 'model', timestamp: '2026-07-23T04:01:00.000Z', content: 'Build succeeded and tests passed.' },
    ],
  }));
  await cursorFixture(
    path.join(homeDir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    project,
    token,
  );
  await write(path.join(homeDir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'conversation-search.db'), 'opaque');
  return { active, project, token };
}

export async function receiptFixture(tempRoot, homeDir) {
  const repo = path.join(tempRoot, 'receipt-repo');
  await fs.mkdir(repo, { recursive: true });
  execFileSync('git', ['-C', repo, 'init', '--quiet'], { stdio: 'ignore' });
  execFileSync('git', [
    '-C', repo,
    '-c', 'user.email=fixture@example.invalid',
    '-c', 'user.name=fixture',
    'commit', '--allow-empty', '--no-gpg-sign', '-m', 'fixture',
  ], { stdio: 'ignore' });
  await recordWorkReceipt({
    objective: 'Ship the first-pass fixture change',
    summary: 'Every verification passed on the first attempt.',
    changedPaths: ['src/app.mjs'],
    verification: [{ command: 'node scripts/selftest.mjs', status: 'pass', summary: 'clean run' }],
    completedAt: '2026-07-26T10:00:00.000Z',
  }, { homeDir, repo, apply: true });
  await recordWorkReceipt({
    objective: 'Ship the rework fixture change',
    summary: 'One verification failed before the retry passed.',
    changedPaths: ['src/app.mjs'],
    verification: [
      { command: 'node scripts/selftest.mjs', status: 'fail', summary: 'first attempt failed' },
      { command: 'node scripts/selftest.mjs', status: 'pass', summary: 'retry passed' },
    ],
    completedAt: '2026-07-26T11:00:00.000Z',
  }, { homeDir, repo, apply: true });
}

