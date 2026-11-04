import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

// Native CLI successor execution, using the same model and effort. The caller
// has already proved entry, persisted activation and retired the old executor.
// Extension/config paths are host-owned inputs, not commands from a transcript.
export function createPiCliContinuationExecutor({ binary = 'pi', extensionPaths = [], noExtensions = false,
  noContextFiles = false, env = {}, timeoutMs = 120000 } = {}) {
  return async ({ sourceSession, sessionManager, request, prompt, goalState, cwd, agentDir }) => {
    const model = sourceSession.model;
    if (!model?.provider || !model.id) throw new Error('Pi CLI continuation requires the exact current model');
    const requestKey = crypto.createHash('sha256').update(request.continuationAttemptKey).digest('hex');
    const args = ['--mode', 'rpc', '--session', sessionManager.getSessionFile(), '--provider', model.provider,
      '--model', model.id, '--thinking', sourceSession.thinkingLevel, '--tools', sourceSession.getActiveToolNames().join(',')];
    if (noExtensions) args.push('--no-extensions');
    if (noContextFiles) args.push('--no-context-files', '--no-skills');
    for (const extension of extensionPaths) args.push('--extension', extension);
    return new Promise((resolve, reject) => {
      const child = spawn(binary, args, { cwd, env: { ...process.env, ...env,
        ...(agentDir ? { PI_CODING_AGENT_DIR: agentDir } : {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let buffer = '', settled = false, submitted = false, stateVerified = false, readbackAccepted = false;
      let stopped = false, nativeState, failed = false;
      const timer = setTimeout(() => { failed = true; close(); }, timeoutMs);
      let killTimer;
      let hardKillTimer;
      const close = () => {
        if (stopped) return;
        stopped = true; child.stdin.end();
        killTimer = setTimeout(() => child.kill('SIGTERM'), 1500);
        hardKillTimer = setTimeout(() => child.kill('SIGKILL'), 3000);
      };
      const send = (id, type, values = {}) => child.stdin.write(`${JSON.stringify({ id, type, ...values })}\n`);
      child.stdin.on('error', () => { failed = true; close(); });
      child.stderr.resume(); // No native diagnostic body enters an Agent-visible sink.
      child.stdout.on('data', chunk => {
        buffer += chunk;
        if (buffer.length > 2 * 1024 * 1024) { failed = true; close(); return; }
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          let event;
          try { event = JSON.parse(line); } catch { failed = true; close(); continue; }
          if (event.type === 'response' && event.success === false) { failed = true; close(); continue; }
          if (event.id === 'identity' && event.type === 'response') {
            nativeState = event.data;
            stateVerified = nativeState.sessionId === request.successorTaskId && nativeState.model?.provider === model.provider
              && nativeState.model?.id === model.id && nativeState.thinkingLevel === sourceSession.thinkingLevel;
            if (!stateVerified) { close(); continue; }
            if (goalState.goal) send('goal-readback', 'prompt', { message: `/devrules-goal-runtime-readback ${requestKey}` });
            else { submitted = true; send('continue', 'prompt', { message: prompt }); }
          }
          if (event.id === 'goal-readback' && event.type === 'response') {
            readbackAccepted = event.data?.disposition === 'handled';
            if (!readbackAccepted) { close(); continue; }
            // An active Goal resumes through its own native startup ticket. A
            // second user prompt would reopen the wrong execution origin.
            submitted = true;
            if (settled) close();
          }
          if (event.type === 'agent_settled') { settled = true; if (submitted) close(); }
        }
      });
      child.on('error', error => { clearTimeout(timer); clearTimeout(killTimer); clearTimeout(hardKillTimer); reject(new Error(`Pi CLI spawn failed: ${error.code || 'unknown'}`)); });
      child.on('close', code => {
        clearTimeout(timer); clearTimeout(killTimer); clearTimeout(hardKillTimer);
        if (failed || !stateVerified || !submitted || !settled || (code !== 0 && code !== null)) return reject(new Error(`Pi CLI did not prove settled continuation (exit ${code ?? 'signal'})`));
        resolve({ settled: true, source: 'native-cli', sessionId: request.successorTaskId, requestKey,
          goalReadbackRequired: Boolean(goalState.goal), goalReadbackAccepted: readbackAccepted });
      });
      send('identity', 'get_state');
    });
  };
}
