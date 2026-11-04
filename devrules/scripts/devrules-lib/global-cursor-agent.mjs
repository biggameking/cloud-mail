import { cursorAgentGlobalOrientationContext } from '../../hooks/cursor-agent-global-orientation.mjs';
import { resolveExecutableOnPath } from './path-executable.mjs';

export const CURSOR_AGENT_CLI_COMMANDS = Object.freeze(['cursor-agent', 'agent']);

export { cursorAgentGlobalOrientationContext };

export async function probeCursorAgentCli({ pathValue = process.env.PATH || '' } = {}) {
  for (const name of CURSOR_AGENT_CLI_COMMANDS) {
    const resolved = await resolveExecutableOnPath(name, pathValue);
    if (resolved) {
      return { available: true, command: name, resolvedPath: resolved };
    }
  }
  return { available: false, command: null, resolvedPath: null };
}

export function cursorAgentCliAuditCheck(probe, options = {}) {
  const required = options.required === true;
  const available = probe?.available === true;
  if (required && !available) {
    return {
      name: 'cursor-agent-cli-available',
      ok: false,
      detail: 'cursor-agent/agent is required on this device but was not found on PATH',
    };
  }
  return {
    name: 'cursor-agent-cli-available',
    ok: true,
    detail: available
      ? `${probe.command} at ${probe.resolvedPath}`
      : required
        ? 'cursor-agent/agent is required on this device but was not found on PATH'
        : 'cursor-agent/agent not on PATH (optional unless the device profile marks cursorAgentCli=required)',
  };
}
