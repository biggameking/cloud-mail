import path from 'node:path';

import {
  bridgeGameProductionMemory,
  buildGameProductionContextPacket,
  createGameProductionMemoryBundle,
} from './project-memory/index.mjs';

function optionValues(value) {
  const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return values.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
}

export async function runProjectMemoryBridgeCommand(options = {}) {
  if (!options.repo) throw new Error('memory bridge requires --repo <game-project>');
  if (!options.input) throw new Error('memory bridge requires --input <project-observation.json>');
  const repo = path.resolve(String(options.repo));
  if (options.check === true || options['dry-run'] === true) {
    const bundle = await createGameProductionMemoryBundle(repo, String(options.input), options);
    return {
      schemaVersion: 1,
      command: 'memory bridge',
      status: 'validated',
      profile: bundle.domain.profile,
      authority: bundle.domain.authority,
      projectId: bundle.projectId,
      bundleId: bundle.bundleId,
      source: {
        ref: bundle.domain.sourceRef,
        digest: bundle.source.sourceDigest,
        observationId: bundle.domain.sourceObservationId,
      },
      lane: bundle.domain.lane,
      subjectCount: bundle.domain.subjectIds.length,
      evidenceCount: bundle.domain.evidenceIds.length,
      repositoryTruthMutation: 'none',
    };
  }
  return bridgeGameProductionMemory(repo, String(options.input), options);
}

export function renderProjectMemoryBridgeResult(result) {
  return [
    `Project memory bridge: ${result.status}`,
    `Profile: ${result.profile} (${result.lane})`,
    `Authority: ${result.authority}; repository truth mutation=${result.repositoryTruthMutation}`,
    `Bundle: ${result.bundleId}`,
    `Source: ${result.source.ref} (${result.source.digest})`,
    `Evidence: ${result.evidenceCount}; subjects=${result.subjectCount}`,
  ].join('\n');
}

export async function runProjectMemoryPacketCommand(options = {}) {
  if (!options.repo) throw new Error('memory packet requires --repo <game-project>');
  const taskId = options.task ? String(options.task) : null;
  const subjectIds = optionValues(options.subject);
  const packet = await buildGameProductionContextPacket(path.resolve(String(options.repo)), {
    taskId,
    lane: options.lane,
    subjectIds,
  }, {
    ...options,
    maxChars: options['max-chars'] ?? options.maxChars,
  });
  return {
    ...packet,
    command: 'memory packet',
  };
}

export function renderProjectMemoryPacketResult(result) {
  return result.text;
}
