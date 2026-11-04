function usage(contextUsage = '') {
  return `devrules session

Usage:
  devrules session snapshot [--repo <dir>] [--max-age-days <n>] [--json]
  devrules session boundary --repo <dir> [--host <host>] [--prompt <task>] [--fact <key=value>]... [--input <facts.json>] [--data-root <dir>] [--json]

Session snapshot reports bounded SessionStart evidence. Session boundary is a
read-only projection over current Routing, Workflow Session, Host Capability,
and caller-supplied task facts.${contextUsage ? `\n\n${contextUsage}` : ''}`;
}

export async function runSessionCli(argv, io = {}, dependencies = {}) {
  const [action, ...rest] = argv;
  if (!action || ['help', '--help', '-h'].includes(action)) {
    const { contextBoundaryUsage } = await import('./context-boundary-command.mjs');
    io.stdout?.(`${usage(contextBoundaryUsage())}\n`);
    return { exitCode: 0, result: null };
  }
  if (action === 'boundary') {
    const { runContextBoundaryCli } = await import('./context-boundary-command.mjs');
    return runContextBoundaryCli(rest, io, dependencies);
  }
  if (action === 'snapshot' && rest.some((token) => ['--help', '-h'].includes(token))) {
    const { contextBoundaryUsage } = await import('./context-boundary-command.mjs');
    io.stdout?.(`${usage(contextBoundaryUsage())}\n`);
    return { exitCode: 0, result: null };
  }
  const { runSessionSnapshotCli } = await import('./session-snapshot-command.mjs');
  return runSessionSnapshotCli(argv, io);
}
