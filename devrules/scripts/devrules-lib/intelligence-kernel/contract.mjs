import {
  fail,
  intelligenceDigest,
} from './contract-core.mjs';
import { assertDecisionPacket as assertDecisionPacketShape } from './decision.mjs';

export * from './contract-core.mjs';
export * from './proposal-snapshot.mjs';
export * from './decision.mjs';
export * from './experience.mjs';
export * from './growth-contract.mjs';

export function assertDecisionPacket(value, contractPath = '$') {
  assertDecisionPacketShape(value, contractPath);
  if (!value.packetDigest) fail('decision-packet-digest-missing', `${contractPath}.packetDigest`);
  const { packetDigest, ...semantic } = value;
  if (intelligenceDigest(semantic) !== packetDigest) {
    fail('decision-packet-digest-mismatch', `${contractPath}.packetDigest`);
  }
  return value;
}
