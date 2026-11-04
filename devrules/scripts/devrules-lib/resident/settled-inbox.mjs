import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import { branchEntriesFromSessionJsonl } from '../goal/replay.mjs';
import { sessionKey } from './contract.mjs';

export const SETTLED_KIND = 'operator-check-after-settle';
export const settledInboxPath = (paths, file) => path.join(paths.mailboxDir, `${sessionKey(file)}.settled.json`);
export const settledDirectivePath = (paths, file) => path.join(paths.mailboxDir, `${sessionKey(file)}.settled-directive.json`);

// Only identities and the tool loadout enter the inbox, never transcript text.
export function settledAnchor(branch) {
  const user = branch.findLast((e) => e.type === 'message' && e.message?.role === 'user');
  const assistant = branch.findLast((e) => e.type === 'message' && e.message?.role === 'assistant');
  if (!user?.id || !assistant?.id || branch.indexOf(assistant) < branch.indexOf(user)) return null;
  if (['error', 'aborted'].includes(assistant.message.stopReason)) return null;
  const afterUser = branch.slice(branch.indexOf(user) + 1);
  if (afterUser.some((e) => e.customType === 'devrules-resident-check')) return null;
  return { userEntryId: user.id, assistantEntryId: assistant.id };
}

export async function sessionAnchor(file) {
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size > 128 * 1024 * 1024) throw new Error('unreadable session');
  return settledAnchor(branchEntriesFromSessionJsonl(await fs.readFile(file, 'utf8')));
}

export function makeSettledEvent({ sessionFile, sessionId, anchor, tools = [], now = new Date() }) {
  if (!path.isAbsolute(sessionFile) || !sessionId || !anchor?.userEntryId || !anchor?.assistantEntryId) throw new Error('missing settled identity');
  if (!Array.isArray(tools) || tools.length > 200 || tools.some((s) => typeof s !== 'string' || !/^[a-zA-Z0-9_.-]{1,200}$/.test(s))) throw new Error('invalid tool loadout');
  const key = sessionKey(sessionFile);
  const id = crypto.createHash('sha256').update(`${key}:${sessionId}:${anchor.userEntryId}:${anchor.assistantEntryId}`).digest('hex').slice(0, 24);
  return { schemaVersion: 1, kind: SETTLED_KIND, id, sessionFile, sessionId, sessionKey: key, ...anchor, tools: [...new Set(tools)], at: new Date(now).toISOString(), status: 'pending' };
}

export async function readSettledEvent(paths, file) {
  const p = settledInboxPath(paths, file);
  const stat = await fs.lstat(p).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32_768) throw new Error('invalid settled inbox');
  const event = JSON.parse(await fs.readFile(p, 'utf8'));
  const expected = makeSettledEvent({ ...event, anchor: event });
  if (event.kind !== SETTLED_KIND || event.schemaVersion !== 1 || event.id !== expected.id || event.sessionKey !== expected.sessionKey || event.sessionFile !== file) throw new Error('settled identity mismatch');
  return event;
}

export async function updateSettledEvent(paths, file, mutate) {
  const p = settledInboxPath(paths, file);
  return withFileLock(`${p}.lock`, async () => {
    const current = await readSettledEvent(paths, file);
    const next = await mutate(current);
    if (next) await atomicWriteFile(p, `${JSON.stringify(next)}\n`, { mode: 0o600 });
    return next || current;
  }, { waitMs: 3_000, staleMs: 120_000 });
}

export async function enqueueSettledEvent(paths, event) {
  const file = await fs.realpath(event.sessionFile);
  if (file !== event.sessionFile) throw new Error('settled path must be canonical');
  const anchor = await sessionAnchor(file);
  if (!anchor || anchor.userEntryId !== event.userEntryId || anchor.assistantEntryId !== event.assistantEntryId) throw new Error('settled branch changed');
  return updateSettledEvent(paths, file, (current) => current?.id === event.id ? null : event);
}

export async function writeSettledDirective(paths, file, directive) {
  await atomicWriteFile(settledDirectivePath(paths, file), `${JSON.stringify(directive)}\n`, { mode: 0o600 });
}

export function matchesSettledAnchor(value, anchor) {
  return Boolean(anchor && value.userEntryId === anchor.userEntryId && value.assistantEntryId === anchor.assistantEntryId);
}
