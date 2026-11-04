import fs from 'node:fs/promises';
import path from 'node:path';
import { bridgeFingerprint } from './agent-bridge-contract.mjs';
import { readAgentBridgeState, defaultAgentBridgeStateFile } from './agent-bridge-orchestration.mjs';
import { readAgentThreadRegistry, defaultAgentThreadStateFile } from './agent-thread-orchestration.mjs';
import { buildAgentThreadAdvice, abstainAgentThreadAdvice } from './agent-thread-advice.mjs';

async function readRequest(file) {
  if (typeof file !== 'string' || !file.trim()) throw new Error('advise requires --input');
  const target = path.resolve(file);
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536 || await fs.realpath(target) !== target) throw new Error('advice input must be a bounded canonical regular file');
  const bytes = await fs.readFile(target);
  if (bytes.length > 65536) throw new Error('advice input exceeds 64 KiB');
  return JSON.parse(bytes.toString('utf8'));
}

export async function runAgentThreadAdviceCli(options = {}) {
  try {
    if (Object.keys(options).some((key) => !['input', 'state', 'bridge-state', 'json', 'apply', 'dry-run'].includes(key))) {
      return { ...abstainAgentThreadAdvice('unsupported-advice-option'), status: 'fail', error: 'Unsupported advise option; use input, state, bridge-state, json or dry-run.' };
    }
    if (options.apply !== undefined && options.apply !== false) {
      return { ...abstainAgentThreadAdvice('apply-not-supported'), status: 'fail', error: 'advise is read-only; --apply is not supported.' };
    }
    const threadPath = options.state ? path.resolve(String(options.state)) : defaultAgentThreadStateFile();
    const bridgePath = options['bridge-state'] ? path.resolve(String(options['bridge-state'])) : defaultAgentBridgeStateFile();
    const read = async () => {
      const thread = await readAgentThreadRegistry({ filePath: threadPath });
      const bridge = await readAgentBridgeState({ filePath: bridgePath });
      if (!thread.available || !bridge.available) throw new Error('existing agent state is unavailable');
      return { registry: thread.registry, bridge: bridge.state };
    };
    const input = await readRequest(options.input);
    const first = buildAgentThreadAdvice({ ...await read(), input });
    if (first.status === 'fail' || !first.snapshotDigest) return first;
    // No provider callback here: late answers arrive in a second invocation.
    // Re-read the existing owners and cancellation input before returning advice.
    const current = await read();
    const freshInput = await readRequest(options.input);
    if (freshInput?.cancelled === true) return abstainAgentThreadAdvice('request-cancelled');
    if (bridgeFingerprint(input) !== bridgeFingerprint(freshInput)) return abstainAgentThreadAdvice('request-changed-during-read');
    const final = buildAgentThreadAdvice({ ...current, input: freshInput });
    if (final.status === 'fail' || !final.snapshotDigest) return final;
    if (first.snapshotDigest !== final.snapshotDigest) return abstainAgentThreadAdvice('agent-state-changed-during-read');
    return final;
  } catch {
    // Do not echo JSON, filesystem paths, handles or provider text into reports.
    return { ...abstainAgentThreadAdvice('advice-read-failed'), status: 'fail', error: 'Cannot read a valid bounded advice request and existing agent state.' };
  }
}
