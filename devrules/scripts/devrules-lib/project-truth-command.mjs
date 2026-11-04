import { output } from './cli-io.mjs';
import { runProjectTruthCommand } from './project-truth.mjs';

export async function commandProjectTruth(action, options) {
  const result = await runProjectTruthCommand(action, options);
  output(result, options, (data) => {
    console.log(`Project truth ${action}: ${data.status}`);
    console.log(`Repository: ${data.repo}`);
    for (const entry of data.entries || []) {
      console.log(`- ${entry.id} [${entry.state}/${entry.kind}] ${entry.claim}`);
    }
    for (const issue of data.issues || []) console.log(`- ${issue}`);
    for (const warning of data.warnings || []) console.log(`- warning: ${warning}`);
    for (const item of data.actions || []) {
      console.log(`- ${item.action}: ${item.path || ''} (${item.reason})`);
    }
  });
  if (['fail', 'invalid'].includes(result.status)) process.exitCode = 1;
  return result;
}
