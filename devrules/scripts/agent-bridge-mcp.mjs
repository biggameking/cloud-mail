#!/usr/bin/env node
import readline from 'node:readline';

import { handleAgentBridgeMcpMessage } from './devrules-lib/agent-bridge-mcp-server.mjs';

const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });

for await (const line of lines) {
  if (!line.trim()) continue;
  let response;
  try {
    response = await handleAgentBridgeMcpMessage(JSON.parse(line));
  } catch (error) {
    response = { jsonrpc: '2.0', id: null, error: { code: -32700, message: error.message || String(error) } };
  }
  if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
}
