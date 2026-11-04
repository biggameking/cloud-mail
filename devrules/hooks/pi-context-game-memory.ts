import { privateProjectIdentity, sha256 } from './retrospective-privacy.mjs';

export type ProjectMemoryService = {
  load(cwd: string, options?: Record<string, unknown>): Promise<any>;
  gameContext?(cwd: string, request?: Record<string, unknown>, options?: Record<string, unknown>): Promise<any>;
  record(cwd: string, bundle: unknown): Promise<any>;
  planReflection(cwd: string, options?: Record<string, unknown>): Promise<any>;
};

export async function loadPiContextMemory(
  service: ProjectMemoryService | undefined,
  cwd: string,
  sessionId: string,
  request: Record<string, unknown> = {},
) {
  if (!service) {
    return {
      active: false,
      projectId: privateProjectIdentity(cwd, { includeLabel: false }).projectRef,
      loadout: '',
      cacheEnvelope: {},
      limitations: ['project-memory-service-unavailable'],
    };
  }
  const memory = await service.load(cwd, { sessionId });
  if (!service.gameContext) return memory;
  const domain = await service.gameContext(cwd, {
    host: 'pi',
    event: 'context-compression',
    allowActiveTask: true,
    ...request,
  });
  if (domain.status !== 'injected') return { ...memory, gameContext: domain };
  const genericEnvelope = memory.cacheEnvelope || {};
  const receipt = domain.receipt;
  return {
    ...memory,
    loadout: [memory.loadout, domain.additionalContext].filter(Boolean).join('\n\n'),
    cacheEnvelope: {
      ...genericEnvelope,
      strategy: 'stable-prefix-project-memory-plus-game-packet',
      stablePrefixDigest: `sha256:${sha256(`${genericEnvelope.stablePrefixDigest || ''}|${receipt.stablePrefixDigest}`)}`,
      observationDigest: `sha256:${sha256(`${genericEnvelope.observationDigest || ''}|${receipt.liveSuffixDigest}`)}`,
      stablePrefixChars: Number(genericEnvelope.stablePrefixChars || 0) + Number(domain.packet.cacheEnvelope.stablePrefixChars || 0),
      observationChars: Number(genericEnvelope.observationChars || 0) + Number(domain.packet.cacheEnvelope.liveSuffixChars || 0),
    },
    gameContext: domain,
  };
}
