import { output } from './cli-io.mjs';
import { runAutomationAudit } from './automation-audit.mjs';

export async function commandAutomationAudit(options = {}) {
  const result = await runAutomationAudit(options);
  output(result, options, (data) => {
    console.log(`Automation audit: ${data.status.toUpperCase()}`);
    console.log(`Scope: ${data.scope} (${data.root})`);
    console.log(`Repositories: ${data.summary.repositoryCount}`);
    console.log(`Project Truth ready: ${data.summary.projectTruthReadyCount}/${data.summary.repositoryCount}`);
    console.log(`Findings: errors=${data.summary.errorCount}, warnings=${data.summary.warningCount}, info=${data.summary.infoCount}`);
    console.log(`Repeated manual-work candidates: ${data.summary.repeatedManualWorkCount}`);
    console.log(`Work receipts: ${data.summary.workReceiptCount}`);
    console.log(`Remediation: safe=${data.remediationPlan.counts.safeCommands}, review=${data.remediationPlan.counts.reviewRequired}, candidates=${data.remediationPlan.counts.candidates}`);
    for (const repo of data.repositories) {
      const layers = Object.entries(repo.layers)
        .map(([name, value]) => `${name}=${value.status}`)
        .join(', ');
      console.log(`- ${repo.name}: ${repo.status}, truth=${repo.projectTruth.status}, ${layers}`);
    }
  });
  if (options.strict === true && result.status === 'blocked') process.exitCode = 1;
  return result;
}
