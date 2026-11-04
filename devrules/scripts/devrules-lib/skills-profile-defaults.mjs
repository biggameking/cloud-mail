export const DEFAULT_SKILL_PROFILE_SEEDS = [
  {
    name: 'core',
    description: 'Skill discovery, research, review, and shared Agent operations.',
    skills: [
      'agent-reach',
      'article-internalizer',
      'code-reviewer',
      'find-skills',
      'jax-skill-index',
      'mcp-management',
    ],
  },
  {
    name: 'frontend',
    description: 'Web application implementation, design, animation, and review.',
    skills: [
      'aesthetic',
      'backend-development',
      'chrome-devtools',
      'design-taste-frontend',
      'frontend-design',
      'image-to-code',
      'ui-visual-quality',
      'ui-styling',
      'visual-style-reconstruction',
      'web-frameworks',
    ],
  },
  {
    name: 'game-production',
    description: 'Unified game-product planning, durable production operation, governed capability intake, and evidence-bounded implementation.',
    skills: [
      'develop-game',
      'integrate-game-production-tools',
      'plan-game-production',
      'run-game-production',
      'visual-style-reconstruction',
    ],
  },
  {
    name: 'ui-reproduction',
    description: 'High-fidelity UI implementation from screenshots, mockups, Figma, and structured design sources.',
    skills: ['ui-visual-quality', 'visual-style-reconstruction'],
  },
  {
    name: 'content',
    description: 'Chinese writing, editing, research, and long-form content workflows.',
    skills: [
      'article-internalizer',
      'chinese-novelist',
      'humanizer',
      'humanizer-zh',
      'jax-newmedia-writer',
      'short-story-writing',
    ],
  },
  {
    name: 'media',
    description: 'Image, audio, video, animation, and multimodal production.',
    skills: [
      'ai-multimodal',
      'imagegen-frontend-mobile',
      'imagegen-frontend-web',
      'media-processing',
      'remotion-best-practices',
      'seedance',
      'video-downloader',
      'visual-style-reconstruction',
    ],
  },
  {
    name: 'investment',
    description: 'Investment research, financial evidence, portfolio, and thesis workflows.',
    skills: [
      'earnings-review',
      'financial-data',
      'industry-research',
      'investment-checklist',
      'investment-research',
      'investment-team',
      'portfolio-review',
      'thesis-tracker',
    ],
  },
];

// Profile seeds are creation defaults. Existing device profiles are user-owned
// configuration, so released changes must arrive as explicit one-time additive
// migrations instead of replacing the whole file.
export const DEFAULT_SKILL_PROFILE_MIGRATIONS = [
  {
    id: '5.39.0-visual-style-reconstruction',
    skills: ['visual-style-reconstruction'],
    profiles: ['frontend', 'game-production', 'media', 'ui-reproduction'],
  },
];
