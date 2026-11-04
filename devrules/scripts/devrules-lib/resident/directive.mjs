import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile } from '../safe-files.mjs';
import { sessionKey } from './contract.mjs';

export const DIRECTIVE_RECORD_TYPE = 'devrules-resident-directive';
export const DIRECTIVE_KIND_OPERATOR_CHECK = 'operator-check';
export const OPERATOR_CHECK_TTL_MS = 30 * 60_000;

export function directiveFilePath(paths, sessionFile) {
  return path.join(paths.mailboxDir, `${sessionKey(sessionFile)}.json`);
}

export function receiptFilePath(paths, sessionFile) {
  return path.join(paths.mailboxDir, `${sessionKey(sessionFile)}.receipt.json`);
}

export function directiveTicket() {
  return `dir-${crypto.randomBytes(12).toString('hex')}`;
}

export function buildOperatorCheckDirective({ sessionFile, sessionId, now = new Date(), ttlMs = OPERATOR_CHECK_TTL_MS }) {
  const issuedAt = new Date(now).toISOString();
  return {
    schemaVersion: 1,
    recordType: DIRECTIVE_RECORD_TYPE,
    kind: DIRECTIVE_KIND_OPERATOR_CHECK,
    ticket: directiveTicket(),
    sessionKey: sessionKey(sessionFile),
    sessionId: String(sessionId || ''),
    issuedAt,
    expiresAt: new Date(new Date(now).getTime() + ttlMs).toISOString(),
  };
}

export function validDirective(value, now = new Date()) {
  if (!value || typeof value !== 'object') return false;
  if (value.schemaVersion !== 1 || value.recordType !== DIRECTIVE_RECORD_TYPE) return false;
  if (value.kind !== DIRECTIVE_KIND_OPERATOR_CHECK) return false;
  if (!/^dir-[a-f0-9]{24}$/.test(String(value.ticket || ''))) return false;
  if (!/^[a-f0-9]{24}$/.test(String(value.sessionKey || ''))) return false;
  if (!Number.isFinite(Date.parse(value.issuedAt || ''))) return false;
  const expiresAt = Date.parse(value.expiresAt || '');
  if (!Number.isFinite(expiresAt)) return false;
  return expiresAt > new Date(now).getTime();
}

export async function writeDirective(paths, sessionFile, directive) {
  await atomicWriteFile(directiveFilePath(paths, sessionFile), `${JSON.stringify(directive, null, 2)}\n`, { mode: 0o600 });
  return directiveFilePath(paths, sessionFile);
}

export async function readReceipt(paths, sessionFile) {
  try {
    const value = JSON.parse(await fs.readFile(receiptFilePath(paths, sessionFile), 'utf8'));
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export async function pendingOperatorCheck(paths, sessionFile, ticket, now = new Date()) {
  if (!ticket) return false;
  const receipt = await readReceipt(paths, sessionFile);
  if (receipt?.ticket === ticket && ['consumed', 'declined'].includes(receipt.status)) return false;
  for (const file of [directiveFilePath(paths, sessionFile), path.join(paths.mailboxDir, `${sessionKey(sessionFile)}.settled-directive.json`)]) {
    const stat = await fs.lstat(file).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    if (!stat) continue;
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32768) throw new Error('invalid pending check');
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    if (value.ticket === ticket && validDirective({ ...value, kind: 'operator-check' }, now)) return true;
  }
  return false;
}

export async function writeReceipt(paths, sessionFile, receipt) {
  await atomicWriteFile(receiptFilePath(paths, sessionFile), `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
  return receipt;
}

export function operatorReviewInstruction(ticket) {
  return `最后一行输出 <resident-review>{"ticket":"${ticket}","status":"complete|continue|blocked","evidence":["实际依据"]}</resident-review>。只能选一个 status。complete 仅指用户整个请求已验证完成，不是一个步骤或报告结束；尚有安全授权工作选 continue 并执行；真正的外部/权限阻碍才选 blocked。evidence 简短引用实际结果，不含凭据、原文或内部思考；不能捏造。这个标记只管理接续，不授予资金等权限。`;
}

export function activeOperatorCheck(branch) {
  const user = branch.findLast((e) => e.type === 'message' && e.message?.role === 'user');
  const check = branch.findLast((e) => e.customType === 'devrules-resident-check');
  if (!user?.id || !check || branch.indexOf(check) <= branch.indexOf(user)) return null;
  const ticket = check.details?.ticket || /ticket=(dir-[a-f0-9]{24})/.exec(typeof check.content === 'string' ? check.content : '')?.[1];
  return /^dir-[a-f0-9]{24}$/.test(ticket || '') ? { user, check, ticket } : null;
}

function observationJson(value) {
  const ordered = v => Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, ordered(v[key])])) : v;
  return JSON.stringify(ordered(value));
}

// Only an actual final assistant on the current checked branch can supply a
// disposition. Tool output, quoted completion words and abandoned forks cannot.
export function operatorReviewFromBranch(branch) {
  const active = activeOperatorCheck(branch);
  const assistant = branch.findLast((e) => e.type === 'message' && e.message?.role === 'assistant');
  if (!active || !assistant?.id || branch.indexOf(assistant) <= branch.indexOf(active.check)
    || ['error', 'aborted', 'toolUse'].includes(assistant.message.stopReason)) return null;
  const content = assistant.message.content;
  const text = typeof content === 'string' ? content : (content || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n');
  const match = /<resident-review>([^\n]{1,4096})<\/resident-review>\s*$/.exec(text);
  let packet = null;
  try { if (match) packet = JSON.parse(match[1]); } catch { /* unknown, never completed */ }
  const valid = packet?.ticket === active.ticket && ['complete', 'continue', 'blocked'].includes(packet.status)
    && Array.isArray(packet.evidence) && packet.evidence.length > 0 && packet.evidence.length <= 20
    && packet.evidence.every((s) => typeof s === 'string' && s.trim() && s.length <= 500);
  const previous = branch.slice(branch.indexOf(active.check) + 1, branch.indexOf(assistant)).findLast((e) => e.type === 'message' && e.message?.role === 'assistant' &&
    (typeof e.message.content === 'string' ? e.message.content : (e.message.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n')).includes('<resident-review>'));
  const phaseStart = previous ? branch.indexOf(previous) : branch.indexOf(active.check);
  const phase = branch.slice(phaseStart + 1);
  const calls = new Map(phase.flatMap(e => e.type === 'message' && e.message?.role === 'assistant' && Array.isArray(e.message.content)
    ? e.message.content.filter(p => p.type === 'toolCall').map(p => [p.id, [p.name, p.arguments]]) : []));
  const observations = [...new Set(phase.filter(e => e.type === 'message' && e.message?.role === 'toolResult')
    .map(e => observationJson([calls.get(e.message.toolCallId), e.message.toolName, e.message.isError === true, e.message.content])))].sort();
  return {
    ticket: active.ticket, userEntryId: active.user.id, assistantEntryId: assistant.id,
    status: !valid ? 'unknown' : packet.status === 'continue' && !observations.length ? 'no-progress' : packet.status,
    // Claims alone cannot invent progress. Deduped independent phase observations
    // bind actual call inputs and outputs, not call IDs or narrative rewording.
    progressHash: crypto.createHash('sha256').update(JSON.stringify(observations.length ? observations : valid ? [...packet.evidence].sort() : [])).digest('hex'),
  };
}

export function operatorCheckMessage(ticket) {
  return [
    `[devrules-resident-check ticket=${ticket}]`,
    '操作者例行检查（代理代为发起，不是新需求，也不是用户消息）：',
    '1. 对照本会话中用户已经提出的需求，判断任务是否真的已经完成。',
    '2. 如果已经完成：用一两句话说明完成情况与依据，然后停止；不要开始新工作。',
    '3. 如果尚未完成：直接说明你要执行的下一步以及一句话理由，然后立即执行它并验证；在单轮运行时限内接着推进其他安全、已授权且未验收的工作。完成一个步骤、写进度总结或提交代码都不是结束父需求的理由。',
    '4. 分项等待只约束该分项：通知渠道、发布批准等尚未明确时，记录实际待决事项并继续不依赖它的工作，不把整个任务设为等待。',
    '5. 对主人明确要求持续推进的目标，核对已有 Goal 和会话接续状态；回合结束是有界交接，不是关闭未验收目标。沿用已有租约、资源保护和调度，不创建重复 Goal 或第二个调度器；普通请求不得擅自转为持久 Goal。',
    '不要只回复“继续”，不要扩大原始需求；实际资源/平台限制、受保护权限或外部等待必须如实记录，不能伪装完成。',
    '受保护的操作（发布、付款、凭据、破坏性操作及设备安全等级要求确认的操作）仍须保持原有用户确认与安全门。',
    operatorReviewInstruction(ticket),
  ].join('\n');
}
