// Test-only local provider shared by real SDK and CLI smoke lanes. It emits
// tool calls; native Pi, rather than this fixture, performs file mutations.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function rotationFixtureProvider({ createStream, getGoalDigest, counters, getForcedFailure = () => false }) {
  return {
    name: 'Local deterministic rotation probe', baseUrl: 'http://127.0.0.1.invalid', apiKey: 'local-test-only', api: 'openai-completions',
    models: [{ id: 'fixture', name: 'Fixture', reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 512 }],
    streamSimple(model, context) {
      counters.modelCalls++;
      assert.ok(counters.modelCalls < 50, 'runtime probe must stop at a failed proof chain instead of looping');
      const sourceBoundary = JSON.stringify(context.messages).includes('OLD_RAW_TRANSCRIPT');
      if (!sourceBoundary) assert.ok(JSON.stringify(context.messages).includes('Preserve existing user bytes'), 'successor model must receive the correction');
      const stream = createStream();
      const output = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id,
        usage: { input: 7, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 10, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'stop', timestamp: Date.now() };
      queueMicrotask(() => {
        if (getForcedFailure() && !sourceBoundary) {
          output.stopReason = 'error'; output.errorMessage = 'Controlled native model failure.';
        } else if (sourceBoundary) {
          output.usage.input = 7000; output.usage.totalTokens = 7003;
          output.content.push({ type: 'text', text: 'Current atomic action settled. Continue the canonical remaining work.' });
        } else {
          const results = context.messages.filter(message => message.role === 'toolResult');
          const successful = name => results.some(message => message.toolName === name && !message.isError);
          const digest = getGoalDigest();
          if (!results.length) {
            counters.toolCalls++;
            output.stopReason = 'toolUse';
            output.content.push({ type: 'toolCall', id: 'repair-' + counters.toolCalls, name: 'bash', arguments: { command: 'node repair.mjs && node check.mjs' } });
          } else if (digest && !successful('record_goal_checkpoint')) {
            output.stopReason = 'toolUse';
            if (results.at(-1)?.toolName === 'record_goal_checkpoint' && results.at(-1)?.isError) {
              counters.verificationCalls++;
              output.content.push({ type: 'toolCall', id: 'verify-' + counters.verificationCalls, name: 'bash', arguments: { command: 'node check.mjs' } });
            } else {
              const lastBash = results.filter(message => message.toolName === 'bash' && !message.isError).at(-1);
              const receiptId = 'tool-' + createHash('sha256').update('existing-goal:' + lastBash.toolCallId).digest('hex').slice(0, 20);
              output.content.push({ type: 'toolCall', id: 'checkpoint-' + counters.modelCalls, name: 'record_goal_checkpoint', arguments: {
                phase: 'repair', summary: 'Parser and existing user data checks passed.',
                alignment: { objective_digest: digest, phase_id: 'repair', criterion_ids: ['criterion-1'], planned_action: 'Verify parser and preserve user data.', scope_delta: 'none' },
                acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: receiptId, summary: 'Actual Bash repair and Node checks passed.', verifier: 'node check.mjs', current: true }],
              } });
            }
          } else if (digest && !successful('update_goal')) {
            output.stopReason = 'toolUse';
            output.content.push({ type: 'toolCall', id: 'complete', name: 'update_goal', arguments: { status: 'complete', reason: 'All existing criteria have current tool receipts.' } });
          } else output.content.push({ type: 'text', text: 'The current repair and independent check have completed.' });
        }
        stream.push({ type: 'start', partial: output }); stream.push({ type: 'done', reason: output.stopReason, message: output }); stream.end();
      });
      return stream;
    },
  };
}
