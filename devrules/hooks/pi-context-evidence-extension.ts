import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import {
  CONTEXT_EVIDENCE_DEFAULTS,
  applyContextEvidenceRollout,
  contextEvidenceStatus,
  recoverContextEvidence,
} from './context-management/evidence.mjs';
import { branchMessageItems } from './context-management/contract.mjs';

export const CONTEXT_EVIDENCE_TOOL_NAME = 'devrules_context_evidence';

type ContextEvidenceOptions = {
  hostId?: string;
  mode?: 'off' | 'shadow' | 'active';
  admission?: Record<string, unknown>;
};

function branchMessages(ctx: ExtensionContext) {
  return branchMessageItems(ctx.sessionManager.getBranch()).map(({ message }) => message);
}

function result(value: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    details: value,
  };
}

function errorFrom(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

export default function registerContextEvidenceExtension(
  pi: ExtensionAPI,
  options: ContextEvidenceOptions = {},
) {
  const admission = options.admission || {};
  const mode = options.mode || 'shadow';
  if (!['off', 'shadow', 'active'].includes(mode)) throw new Error(`unsupported context evidence mode: ${mode}`);
  let lastProjection: Record<string, unknown> | null = null;

  pi.registerTool({
    name: CONTEXT_EVIDENCE_TOOL_NAME,
    label: 'DevRules Context Evidence',
    description: 'Inspect deterministic tool-result evidence admission or recover a bounded page of a fully redacted tool result from the current Pi branch. Follow nextOffset and viewDigest to continue. Omit evidence_id for status. This tool never mutates the transcript, files, Goal state, or external systems.',
    promptSnippet: 'Inspect or recover bounded deterministic context evidence',
    promptGuidelines: [
      'Use devrules_context_evidence without evidence_id to inspect evidence admission status.',
      'Use an evidence_id shown in a DEVRULES_CONTEXT_EVIDENCE envelope to recover bounded redacted evidence only when the compact form is insufficient.',
      'Continue with offset=nextOffset and expected_view_digest=viewDigest while hasMore is true. Restart at offset 0 if the view changes. Never rerun a mutating tool just to recover old evidence.',
    ],
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        evidence_id: {
          type: 'string',
          pattern: '^ctx-evidence-[a-f0-9]{24}$',
          description: 'Optional evidence ID to recover from the current branch. Omit for status.',
        },
        max_chars: {
          type: 'integer',
          minimum: 1_000,
          maximum: 48_000,
          description: `Maximum UTF-16 code units per recovered page (default ${CONTEXT_EVIDENCE_DEFAULTS.maxRecoverChars}).`,
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'Offset in the redacted view (default 0). Use the returned nextOffset; not an offset in the original raw message.',
        },
        expected_view_digest: {
          type: 'string',
          pattern: '^sha256:[a-f0-9]{64}$',
          description: 'Previously returned viewDigest. Required for a nonzero offset; prevents joining different evidence versions.',
        },
      },
    },
    async execute(_toolCallId: string, params: any, _signal: AbortSignal, _onUpdate: unknown, ctx: ExtensionContext) {
      if (!params?.evidence_id && (params?.offset !== undefined || params?.expected_view_digest !== undefined)) {
        throw new Error('evidence_id is required for recovery pagination');
      }
      const messages = branchMessages(ctx);
      if (!params?.evidence_id) return result({
        ...contextEvidenceStatus(messages, admission),
        mode,
        lastProjection,
      });
      return result(recoverContextEvidence(messages, params.evidence_id, {
        ...admission,
        maxChars: params.max_chars,
        offset: params.offset,
        expectedViewDigest: params.expected_view_digest,
      }));
    },
  } as any);

  pi.registerCommand('devrules-context-evidence', {
    description: 'Inspect or recover deterministic DevRules context evidence',
    handler: async (rawArgs, ctx) => {
      const args = rawArgs.trim().split(/\s+/).filter(Boolean);
      try {
        if (args.length === 0 || args[0] === 'status') {
          const status = contextEvidenceStatus(branchMessages(ctx), admission);
          const message = [
            `toolResults=${status.toolResultCount}`,
            `compressible=${status.compressibleToolResultCount}`,
            `savedChars=${status.savedCharacters}`,
          ].join(' · ');
          if (ctx.hasUI) ctx.ui.notify(message, 'info');
          return;
        }
        if (args[0] !== 'recover' || !args[1] || args.length > 5) {
          throw new Error('/devrules-context-evidence accepts status or recover <evidenceId> [maxChars] [offset] [viewDigest]');
        }
        const payload = recoverContextEvidence(branchMessages(ctx), args[1], {
          ...admission,
          maxChars: args[2] ? Number(args[2]) : undefined,
          offset: args[3] === undefined ? undefined : Number(args[3]),
          expectedViewDigest: args[4],
        });
        if (ctx.mode === 'tui') {
          await ctx.ui.editor('DevRules context evidence recovery', JSON.stringify(payload, null, 2));
        } else if (ctx.hasUI) {
          ctx.ui.notify(`Recovered ${payload.recoveredCharacters}/${payload.viewCharacters} redacted evidence characters${payload.hasMore ? ` · nextOffset=${payload.nextOffset} · viewDigest=${payload.viewDigest}` : ''}`, 'info');
        }
      } catch (error) {
        if (ctx.hasUI) ctx.ui.notify(errorFrom(error).message, 'error');
        else throw error;
      }
    },
  });

  pi.on('context', async (event: any) => {
    const rollout = applyContextEvidenceRollout(event.messages, { mode, admission });
    lastProjection = rollout.telemetry;
    return rollout.projected ? { messages: rollout.messages } : undefined;
  });

  return Object.freeze({
    host: options.hostId || 'pi',
    mode,
    toolNames: Object.freeze([CONTEXT_EVIDENCE_TOOL_NAME]),
    defaults: CONTEXT_EVIDENCE_DEFAULTS,
  });
}
