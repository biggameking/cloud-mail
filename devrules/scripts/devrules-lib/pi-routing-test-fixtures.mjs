import path from 'node:path';

export function execResult(stdout = '', code = 0, stderr = '') {
  return { stdout, stderr, code, killed: false };
}

export function dispatchIndex(repo, sealedCatalogVersion = 1) {
  return {
    schemaVersion: 1,
    status: 'ready',
    catalogDigest: 'sha256:catalog',
    sealedCatalogDigest: `sha256:sealed-catalog-${sealedCatalogVersion}`,
    profileDigest: 'sha256:profile',
    activeProfiles: ['core'],
    activeSkillCount: 3,
    coldSkillCount: 3,
    skills: [
      {
        skillId: 'agent-reach', name: 'agent-reach',
        description: 'Search and research anything on the internet, including recent news and public information.',
        instructionPath: path.join(repo, 'fixture-authority', 'agent-reach', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'hot', profiles: ['core'],
      },
      {
        skillId: 'code-reviewer', name: 'code-reviewer',
        description: 'Review code, diffs, patches, commits, and pull requests.',
        instructionPath: path.join(repo, 'fixture-authority', 'code-reviewer', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'hot', profiles: ['core'],
      },
      {
        skillId: 'jax-skill-index', name: 'jax-skill-index',
        description: 'Manage the skill catalog, profiles, manifest, and on-demand loading.',
        instructionPath: path.join(repo, 'fixture-authority', 'jax-skill-index', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'hot', profiles: ['core'],
      },
      {
        skillId: 'long-novel-framework', name: 'long-novel-framework',
        description: 'Plan a Chinese long-form novel from an idea into worldbuilding, characters, and chapter outlines.',
        instructionPath: path.join(repo, 'fixture-authority', 'long-novel-framework', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'cold', profiles: ['creative-writing'],
      },
      {
        skillId: 'jax-novel-creation', name: 'jax-novel-creation',
        description: 'Resume and produce chapters for an existing Chinese long-form novel project.',
        instructionPath: path.join(repo, 'fixture-authority', 'jax-novel-creation', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'cold', profiles: ['creative-writing'],
      },
      {
        skillId: 'novel-package-workflow', name: 'novel-package-workflow',
        description: 'Package a novel project for fiction-editor delivery.',
        instructionPath: path.join(repo, 'fixture-authority', 'novel-package-workflow', 'SKILL.md'),
        trust: { status: 'review' },
        activation: 'cold', profiles: ['creative-writing'],
      },
    ],
  };
}
