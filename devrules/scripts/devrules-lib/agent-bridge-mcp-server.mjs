import path from 'node:path';

import { agentHandleMatches } from './agent-bridge-contract.mjs';
import { readAgentBridgeHandle } from './agent-bridge-credentials.mjs';
import { defaultAgentBridgeStateFile, readAgentBridgeState, runAgentBridgeCommand } from './agent-bridge-orchestration.mjs';

export const AGENT_BRIDGE_MCP_PROTOCOL_VERSION = '2025-11-25';

const EMPTY_SCHEMA = { type: 'object', additionalProperties: false };
const TOOLS = [
  {
    name: 'agent_bridge_status',
    description: 'Read this local agent registration and delivery metadata. Secrets and other agents are omitted.',
    inputSchema: EMPTY_SCHEMA,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'agent_bridge_claim',
    description: 'Explicitly claim the next FIFO delivery for this agent, or one named pending action.',
    inputSchema: {
      type: 'object',
      properties: { actionId: { type: 'string' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'agent_bridge_ack',
    description: 'Acknowledge receipt of a claimed delivery. This is distinct from completing it.',
    inputSchema: {
      type: 'object',
      properties: { actionId: { type: 'string' } },
      required: ['actionId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'agent_bridge_report',
    description: 'Report completion, a blocker, or a decision request for an acknowledged delivery.',
    inputSchema: {
      type: 'object',
      properties: {
        actionId: { type: 'string' },
        reportId: { type: 'string' },
        reportStatus: { type: 'string', enum: ['completed', 'blocked', 'needs-decision'] },
        summary: { type: 'string' },
        changedPaths: { type: 'array', items: { type: 'string' } },
        actualEffects: { type: 'array', items: { type: 'string', enum: ['local-read', 'local-write', 'provider-read'] } },
        evidence: { type: 'array', items: { type: 'string' } },
        risks: { type: 'array', items: { type: 'string' } },
        decisionNeeded: { type: 'string' },
      },
      required: ['actionId', 'reportId', 'reportStatus', 'summary', 'changedPaths', 'actualEffects', 'evidence', 'risks'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'agent_bridge_heartbeat',
    description: 'Renew this agent registration lease.',
    inputSchema: EMPTY_SCHEMA,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function toolResult(value, isError = false) {
  const structuredContent = value && typeof value === 'object' ? value : { value };
  return {
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
    ...(isError ? { isError: true } : {}),
  };
}

function ownStatus(result, agentId) {
  return {
    command: 'status',
    status: result.status,
    agent: result.bridge.agents.find((agent) => agent.id === agentId) || null,
    deliveries: result.bridge.deliveries.filter((delivery) => delivery.targetAgentId === agentId),
  };
}

function ownCommandResult(result, agentId) {
  if (!result.bridge) return result;
  const { bridge, ...rest } = result;
  return {
    ...rest,
    bridge: {
      schemaVersion: bridge.schemaVersion,
      updatedAt: bridge.updatedAt,
      agent: bridge.agents.find((agent) => agent.id === agentId) || null,
      deliveries: bridge.deliveries.filter((delivery) => delivery.targetAgentId === agentId),
    },
  };
}

async function identity(environment) {
  const agentId = String(environment.DEVRULES_AGENT_ID || '');
  const handleFile = String(environment.DEVRULES_AGENT_HANDLE_FILE || '');
  if (!agentId || !handleFile) throw new Error('DEVRULES_AGENT_ID and DEVRULES_AGENT_HANDLE_FILE are required');
  const credential = await readAgentBridgeHandle({ filePath: path.resolve(handleFile), expectedAgentId: agentId });
  return credential;
}

export async function callAgentBridgeMcpTool(name, args = {}, {
  environment = process.env,
  stateFile = environment.DEVRULES_AGENT_BRIDGE_STATE || defaultAgentBridgeStateFile(),
} = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('tool arguments must be an object');
  const allowedArguments = {
    agent_bridge_status: [],
    agent_bridge_claim: ['actionId'],
    agent_bridge_ack: ['actionId'],
    agent_bridge_report: ['actionId', 'reportId', 'reportStatus', 'summary', 'changedPaths', 'actualEffects', 'evidence', 'risks', 'decisionNeeded'],
    agent_bridge_heartbeat: [],
  };
  const unexpected = Object.keys(args).filter((key) => !(allowedArguments[name] || []).includes(key));
  if (unexpected.length > 0) throw new Error(`unsupported tool arguments: ${unexpected.join(', ')}`);
  const credential = await identity(environment);
  if (name === 'agent_bridge_status') {
    const privateState = await readAgentBridgeState({ filePath: path.resolve(stateFile) });
    if (!privateState.available) throw new Error(privateState.error);
    const privateAgent = privateState.state.agents.find((agent) => agent.id === credential.agentId);
    if (!privateAgent || !agentHandleMatches(credential.agentHandle, privateAgent.handleHash)) throw new Error('agent handle is invalid');
    const status = await runAgentBridgeCommand({ command: 'status', filePath: path.resolve(stateFile) });
    if (status.status === 'fail') throw new Error(status.error);
    return ownStatus(status, credential.agentId);
  }
  const commands = {
    agent_bridge_claim: 'claim',
    agent_bridge_ack: 'ack',
    agent_bridge_report: 'report',
    agent_bridge_heartbeat: 'heartbeat',
  };
  const command = commands[name];
  if (!command) throw new Error(`unknown tool: ${name}`);
  const result = await runAgentBridgeCommand({
    command,
    input: { ...args, agentId: credential.agentId, agentHandle: credential.agentHandle },
    apply: true,
    filePath: path.resolve(stateFile),
  });
  if (result.status === 'fail') throw new Error(result.error);
  return ownCommandResult(result, credential.agentId);
}

export async function handleAgentBridgeMcpMessage(message, context = {}) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcError(message?.id, -32600, 'Invalid Request');
  }
  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return null;
  if (message.method === 'initialize') {
    return rpcResult(message.id, {
      protocolVersion: AGENT_BRIDGE_MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'devrules-agent-bridge', version: '1.0.0' },
      instructions: 'Pull-only local delivery bridge. Claim and acknowledge before reporting. Governance and review remain in the main agent thread.',
    });
  }
  if (message.method === 'ping') return rpcResult(message.id, {});
  if (message.method === 'tools/list') return rpcResult(message.id, { tools: TOOLS });
  if (message.method === 'tools/call') {
    const name = message.params?.name;
    if (!TOOLS.some((tool) => tool.name === name)) return rpcError(message.id, -32602, `Unknown tool: ${String(name || '')}`);
    try {
      return rpcResult(message.id, toolResult(await callAgentBridgeMcpTool(name, message.params?.arguments || {}, context)));
    } catch (error) {
      return rpcResult(message.id, toolResult({ status: 'fail', error: error.message || String(error) }, true));
    }
  }
  return rpcError(message.id, -32601, `Method not found: ${message.method}`);
}

export function agentBridgeMcpTools() {
  return structuredClone(TOOLS);
}
