import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { bridgeIdentifier, bridgeText } from './agent-bridge-contract.mjs';

export function defaultAgentBridgeHandleFile(agentId, homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'agent-bridge', 'handles', `${bridgeIdentifier(agentId, 'agentId')}.json`);
}

async function secureRegularFile(filePath) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('agent handle must be stored in a regular file');
  // Windows exposes ACLs rather than meaningful POSIX group/other mode bits.
  if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
    throw new Error('agent handle file permissions must be 0600');
  }
}

async function secureDirectory(directory) {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('agent handle directory must be a regular directory');
  if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
    throw new Error('agent handle directory permissions must be 0700');
  }
}

export async function writeAgentBridgeHandle({ filePath, agentId, agentHandle }) {
  const resolved = path.resolve(filePath || defaultAgentBridgeHandleFile(agentId));
  const directory = path.dirname(resolved);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);
  await secureDirectory(directory);
  const record = {
    schemaVersion: 1,
    agentId: bridgeIdentifier(agentId, 'agentId'),
    agentHandle: bridgeText(agentHandle, 'agentHandle', 256),
  };
  const handle = await fs.open(resolved, 'wx', 0o600).catch((error) => {
    if (error?.code === 'EEXIST') throw new Error(`agent handle file already exists: ${resolved}`);
    throw error;
  });
  try {
    await handle.writeFile(`${JSON.stringify(record, null, 2)}\n`);
    await handle.chmod(0o600);
  } catch (error) {
    await handle.close().catch(() => {});
    await fs.rm(resolved, { force: true }).catch(() => {});
    throw error;
  }
  await handle.close();
  await secureRegularFile(resolved);
  return resolved;
}

export async function readAgentBridgeHandle({ filePath, expectedAgentId = '' }) {
  const resolved = path.resolve(filePath);
  await secureDirectory(path.dirname(resolved));
  await secureRegularFile(resolved);
  const record = JSON.parse(await fs.readFile(resolved, 'utf8'));
  if (record?.schemaVersion !== 1) throw new Error('agent handle file schema is invalid');
  const agentId = bridgeIdentifier(record.agentId, 'agentId');
  if (expectedAgentId && agentId !== bridgeIdentifier(expectedAgentId, 'agentId')) {
    throw new Error('agent handle file belongs to a different agent');
  }
  return { agentId, agentHandle: bridgeText(record.agentHandle, 'agentHandle', 256), filePath: resolved };
}
