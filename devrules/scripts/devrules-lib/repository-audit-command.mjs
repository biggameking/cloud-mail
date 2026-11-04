import path from 'node:path';

import { inspectGitHubRepositoryRegistration } from './git-repository.mjs';
import {
  resolveProjectDirectoryContract,
  scanProjectDirectoryViolations,
} from './project-directory-contract.mjs';
import {
  auditTemplateContent,
  formatTemplateContentAudit,
  templateContentAuditIssue,
} from './template-content-audit.mjs';

export async function runRepositoryAuditCommand(options, context) {
  if (!options.repo) throw new Error('audit requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const sharedTemplateRoot = await context.isSharedTemplateRoot(repo);
  const templateContent = sharedTemplateRoot
    ? null
    : await auditTemplateContent({
      repoPath: repo,
      templateRoot: context.templateRoot,
      directoryNames: context.directoryNames,
      rootFiles: context.rootFiles,
    });
  const result = await context.auditRepo(repo);
  if (!sharedTemplateRoot) {
    const githubRegistration = await inspectGitHubRepositoryRegistration(repo);
    result.githubRegistration = githubRegistration;
    if (result.hasDevRulesInstance && !githubRegistration.registered) {
      result.issues.unshift({
        severity: 'error',
        message: `Devrules adoption requires an existing registered GitHub repository: ${githubRegistration.reasons.join('; ')}.`,
      });
    }
    if (result.hasDevRulesInstance) {
      try {
        const contract = await resolveProjectDirectoryContract(repo);
        const violations = await scanProjectDirectoryViolations(repo, { contract });
        result.directoryContract = {
          schemaVersion: 1,
          profile: contract.profile,
          catalogVersion: contract.catalogVersion,
          violationCount: violations.length,
          violations,
        };
        for (const violation of violations) {
          result.issues.push({
            severity: violation.severity || 'warning',
            message: `Directory contract ${violation.kind}: ${violation.path}${violation.suggestedPath ? `; suggested ${violation.suggestedPath}` : ''}.`,
          });
        }
      } catch (error) {
        result.issues.push({
          severity: 'error',
          message: `Project directory contract is invalid: ${error instanceof Error ? error.message : String(error)}.`,
        });
      }
    }
  }
  if (templateContent) {
    result.templateContent = templateContent;
    const issue = templateContentAuditIssue(templateContent);
    result.templateIssues = issue ? [issue] : [];
  }
  context.output(result, options, (data) => {
    console.log(`Audit: ${data.repo}`);
    if (data.templateContent) {
      for (const line of formatTemplateContentAudit(data.templateContent)) console.log(line);
      for (const issue of data.templateIssues || []) {
        console.log(`- [template ${issue.severity}] ${issue.message}`);
      }
    }
    if (data.templateMode) {
      console.log(`Mode: shared template (${data.auditScope === 'local-content' ? 'local content/schema' : data.auditScope || 'content'})`);
      if (data.releaseStateChecked === false) {
        console.log(`Release state: not checked (use ${data.releaseAuditCommand || 'devrules template release-audit'})`);
      }
    } else {
      console.log(`Adoption profile: ${data.adoptionProfile || 'unselected'}`);
      console.log(`Observed adoption level: ${data.maturityLevel}`);
      if (data.directoryContract) {
        console.log(`Directory contract: ${data.directoryContract.profile} catalog=${data.directoryContract.catalogVersion}; observations=${data.directoryContract.violationCount}`);
      }
    }
    if (!data.issues.length) {
      console.log('No issues found.');
    } else {
      for (const issue of data.issues) console.log(`- [${issue.severity}] ${issue.message}`);
    }
    if (data.recommendations?.length) {
      console.log('Recommendations:');
      for (const recommendation of data.recommendations) {
        console.log(`- [level ${recommendation.level}] ${recommendation.message}`);
      }
    }
  });
  return result;
}
