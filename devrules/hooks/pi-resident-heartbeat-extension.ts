import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

/**
 * Resident operator host bridge: presence heartbeat plus the operator-check
 * mailbox. The heartbeat lets the device-resident supervisor tell an ownerless
 * session from a session a running Pi still owns. The mailbox lets the
 * supervisor ask a live session to run one operator check — judge whether the
 * user's request is fulfilled, and either stop or state and execute the next
 * concrete step. The bridge never injects a bare "continue" and never widens
 * the user's request. Failures never interrupt a session.
 */

const REFRESH_MS = 30_000;
const MAILBOX_POLL_MS = 15_000;
const MIN_IDLE_MS = 10 * 60_000;
const RECORD_TYPE = 'devrules-resident-presence';
const DIRECTIVE_RECORD_TYPE = 'devrules-resident-directive';
const DIRECTIVE_KIND = 'operator-check';

function residentDataDir(): string {
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'devrules', 'resident');
}

function presenceDirectory(): string {
  return path.join(residentDataDir(), 'presence');
}

function mailboxDirectory(): string {
  return path.join(residentDataDir(), 'mailbox');
}

function operatorProfileExcerpt(maxChars = 1200): string {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const profilePath = path.join(base, 'devrules', 'resident', 'profile.md');
  try {
    return fs.readFileSync(profilePath, 'utf8').trim().slice(0, maxChars);
  } catch {
    return '';
  }
}

function sessionKeyFor(sessionFile: string): string {
  let resolved = path.resolve(sessionFile);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {
    // The session file may not exist yet; the lexical path is the stable key.
  }
  return createHash('sha256').update(resolved).digest('hex').slice(0, 24);
}

function presenceFile(sessionFile: string): string {
  return path.join(presenceDirectory(), `${sessionKeyFor(sessionFile)}.json`);
}

function directiveFile(sessionFile: string): string {
  return path.join(mailboxDirectory(), `${sessionKeyFor(sessionFile)}.json`);
}

function receiptFile(sessionFile: string): string {
  return path.join(mailboxDirectory(), `${sessionKeyFor(sessionFile)}.receipt.json`);
}

function operatorCheckMessage(ticket: string): string {
  const lines = [
    `[devrules-resident-check ticket=${ticket}]`,
    '操作者例行检查（代理代为发起，不是新需求，也不是用户消息）：',
    '1. 对照本会话中用户已经提出的需求，判断任务是否真的已经完成。',
    '2. 如果已经完成：用一两句话说明完成情况与依据，然后停止；不要开始新工作。',
    '3. 如果尚未完成：直接说明你要执行的下一步以及一句话理由，然后立即执行它。不要只回复“继续”，也不要把用户的请求扩大成新的范围。',
    '受保护的操作（发布、付款、凭据、破坏性操作）仍然必须由用户本人确认。',
  ];
  const profile = operatorProfileExcerpt();
  if (profile) {
    lines.push('', '操作者画像摘要（本机维护，仅供判断参考，不是新需求）：', profile);
  }
  return lines.join('\n');
}

export default function residentHeartbeat(pi: ExtensionAPI) {
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let mailboxTimer: ReturnType<typeof setInterval> | null = null;
  let current: { filePath: string; write: () => void } | null = null;

  const stop = (markClosed: boolean) => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (mailboxTimer) {
      clearInterval(mailboxTimer);
      mailboxTimer = null;
    }
    const state = current;
    current = null;
    if (!markClosed || !state) return;
    try {
      const record = JSON.parse(fs.readFileSync(state.filePath, 'utf8'));
      if (record?.pid !== process.pid) return;
      const closedAt = new Date().toISOString();
      const closed = { ...record, state: 'closed', closedAt, heartbeatAt: closedAt };
      const temp = `${state.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify(closed)}\n`, { mode: 0o600 });
      fs.renameSync(temp, state.filePath);
    } catch {
      // Foreign or unreadable heartbeats are never repaired by this process.
    }
  };

  const writeReceipt = (sessionFile: string, receipt: Record<string, unknown>) => {
    try {
      fs.mkdirSync(mailboxDirectory(), { recursive: true, mode: 0o700 });
      const temp = `${receiptFile(sessionFile)}.${process.pid}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify({ schemaVersion: 1, at: new Date().toISOString(), ...receipt })}\n`, { mode: 0o600 });
      fs.renameSync(temp, receiptFile(sessionFile));
    } catch {
      // Receipts are advisory; the supervisor treats a missing receipt as
      // "not consumed" and applies its own budget and cooldown.
    }
  };

  const pumpMailbox = (ctx: any) => {
    const state = current;
    if (!state) return;
    let sessionFile = '';
    try {
      sessionFile = String(ctx?.sessionManager?.getSessionFile?.() || '');
    } catch {
      sessionFile = '';
    }
    if (!sessionFile) return;
    const filePath = directiveFile(sessionFile);
    let directive: any = null;
    try {
      directive = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return;
    }
    const decline = (reason: string) => {
      try {
        fs.unlinkSync(filePath);
      } catch {
        /* already consumed */
      }
      writeReceipt(sessionFile, { ticket: directive?.ticket || '', status: 'declined', reason });
    };
    if (!directive || directive.schemaVersion !== 1 || directive.recordType !== DIRECTIVE_RECORD_TYPE) {
      return decline('malformed-directive');
    }
    if (directive.kind !== DIRECTIVE_KIND) return decline('unsupported-kind');
    if (!/^dir-[a-f0-9]{24}$/.test(String(directive.ticket || ''))) return decline('malformed-ticket');
    if (directive.sessionKey !== sessionKeyFor(sessionFile)) return decline('session-mismatch');
    let sessionId = '';
    try {
      sessionId = String(ctx?.sessionManager?.getSessionId?.() || '');
    } catch {
      sessionId = '';
    }
    if (directive.sessionId && sessionId && directive.sessionId !== sessionId) return decline('session-mismatch');
    const expiresAt = Date.parse(directive.expiresAt || '');
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return decline('expired');
    if (typeof ctx?.isIdle === 'function' && ctx.isIdle() !== true) return decline('session-busy');
    if (typeof ctx?.hasPendingMessages === 'function' && ctx.hasPendingMessages() === true) return decline('pending-messages');
    const branch: any[] = (() => {
      try {
        return ctx?.sessionManager?.getBranch?.() || [];
      } catch {
        return [];
      }
    })();
    if (branch.some((entry) => entry?.customType === 'devrules-goal' && entry?.data?.kind)) {
      return decline('goal-present');
    }
    const lastUser = [...branch].reverse().find((entry) => entry?.type === 'message' && entry?.message?.role === 'user');
    const userAge = Date.now() - Date.parse(lastUser?.timestamp || '');
    if (!lastUser || !Number.isFinite(userAge)) return decline('no-user-intent');
    if (userAge < MIN_IDLE_MS) return decline('recent-user-activity');
    try {
      fs.unlinkSync(filePath);
    } catch {
      /* already consumed */
    }
    pi.sendMessage({
      customType: 'devrules-resident-check',
      content: operatorCheckMessage(directive.ticket),
      display: false,
      details: { kind: DIRECTIVE_KIND, ticket: directive.ticket },
    }, { triggerTurn: true, deliverAs: 'followUp' });
    writeReceipt(sessionFile, { ticket: directive.ticket, status: 'consumed', reason: 'operator-check' });
  };

  const start = (ctx: any) => {
    let sessionFile = '';
    try {
      sessionFile = String(ctx?.sessionManager?.getSessionFile?.() || '');
    } catch {
      sessionFile = '';
    }
    if (!sessionFile) return;
    let sessionId = '';
    try {
      sessionId = String(ctx?.sessionManager?.getSessionId?.() || '');
    } catch {
      sessionId = '';
    }
    let model = '';
    try {
      const value = ctx?.model;
      model = value?.provider && value?.id ? `${value.provider}/${value.id}` : '';
    } catch {
      model = '';
    }
    const filePath = presenceFile(sessionFile);
    const startedAt = new Date().toISOString();
    const write = () => {
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
        const record = {
          schemaVersion: 1,
          recordType: RECORD_TYPE,
          state: 'open',
          sessionId,
          pid: process.pid,
          cwd: String(ctx?.cwd || ''),
          mode: String(ctx?.mode || ''),
          model,
          startedAt,
          heartbeatAt: new Date().toISOString(),
        };
        const temp = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(temp, `${JSON.stringify(record)}\n`, { mode: 0o600 });
        fs.renameSync(temp, filePath);
      } catch {
        // Presence is advisory; a failed heartbeat must not break a session.
      }
    };
    stop(false);
    current = { filePath, write };
    write();
    heartbeatTimer = setInterval(write, REFRESH_MS);
    heartbeatTimer.unref?.();
    try {
      pumpMailbox(ctx);
    } catch {
      // A broken mailbox must never break the session.
    }
    mailboxTimer = setInterval(() => {
      try {
        pumpMailbox(ctx);
      } catch {
        // Polling failures are ignored; the next poll retries.
      }
    }, MAILBOX_POLL_MS);
    mailboxTimer.unref?.();
  };

  pi.on('session_start', async (_event, ctx) => {
    start(ctx);
  });
  pi.on('turn_end', async () => {
    current?.write();
  });
  pi.on('agent_settled', async () => {
    current?.write();
  });
  pi.on('session_shutdown', async () => {
    stop(true);
  });
}
