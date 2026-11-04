import { auditProjectPublication } from './project-publication-governance.mjs';
import { auditProjectSkillRequirements } from './skills-router.mjs';

export async function auditProjectHostGovernance(repoPath, config) {
  const [publicationIssues, skillRequirements] = await Promise.all([
    auditProjectPublication(repoPath, config),
    auditProjectSkillRequirements(config.skills),
  ]);
  return [
    ...publicationIssues,
    ...skillRequirements.issues,
    ...skillRequirements.recommendations.map((item) => ({
      severity: 'warn',
      message: item.message,
    })),
  ];
}
