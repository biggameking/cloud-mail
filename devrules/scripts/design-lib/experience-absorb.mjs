import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { summarizeDesignEvidenceBundle, validateDesignEvidenceBundle } from './design-evidence.mjs';

const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.next', '.nuxt', '.output', '.turbo', '.venv', 'build', 'coverage',
  'dist', 'node_modules', 'out', 'target', 'vendor',
]);
const TEXT_EXTENSIONS = new Set([
  '.css', '.html', '.htm', '.json', '.jsx', '.js', '.less', '.md', '.mdx', '.mjs', '.py',
  '.sass', '.scss', '.svg', '.svelte', '.swift', '.toml', '.ts', '.tsx', '.vue', '.yaml', '.yml',
]);
const LICENSE_NAMES = /^(?:licen[cs]e|copying|notice)(?:\.[a-z0-9]+)?$/i;
const MAX_FILES = 12_000;
const MAX_FILE_BYTES = 2_000_000;
const SIGNALS = [
  signal('visual-explanation-grammar', 'abstract', /(?:diagram[-_ ]?types?|visual[-_ ]?grammar|layout[-_ ]?grammar|flowcharts?|sequence[-_ ]?diagrams?|treemap|sankey|swimlane|graphviz|mermaid|draw\.?io)/i),
  signal('diagram-artifact-contract', 'adapt', /(?:self[-_ ]contained(?:[-_ ]html)?|standalone[-_ ]?svg|inline[-_ ]?svg|<svg\b|viewBox|aria-labelledby|role=["']img["']|diagram[-_ ]?artifact|single[-_ ]?file[-_ ]?output)/i),
  signal('visual-integrity-verification', 'abstract', /(?:verify[-_ ]?geometry|screenshot[-_ ]?freshness|fidelity[-_ ]?ledger|area[-_ ]?fidelity|label[-_ ]?fit|visual[-_ ]?regression|render[-_ ]?manifest|source[-_ ]?hash)/i),
  signal('design-system', 'reference', /(?:design\.md|tokens?|variables?|theme|design[-_ ]system)/i),
  signal('agent-design-skill', 'adapt', /(?:skills?\/[^\n]*?SKILL\.md|name:\s*(?:frontend|ui|visual[-_ ]?design|design[-_ ]?craft)\b|design[-_ ]?workflow[-_ ]?skill)/i),
  signal('surface-contract', 'abstract', /(?:skin[-_ ]?contract|surface[-_ ]?contract|app[-_ ]?shell|workspace[-_ ]?layout|navigation|route[-_ ]?registry)/i),
  signal('component-catalog', 'abstract', /(?:component[-_ ]?catalog|catalog\.ts|catalog\.json|schema\.ts|schema\.json|generative[-_ ]?ui)/i),
  signal('state-model', 'abstract', /(?:state[-_ ]machine|runtime|reducer|store|inprogress|in-progress|awaiting[-_ ]user|executing|reconnecting|restored)/i),
  signal('hitl-approval', 'abstract', /(?:human[-_ ]in[-_ ]the[-_ ]loop|\bhitl\b|inline[-_ ]approval|approval[-_ ]?(?:request|gate|state|queue|event)|action[-_ ]confirmation|confirmation[-_ ]action|(?:approve|deny)[-_ ]?(?:action|button|event)|\bapprove\b.{0,48}\b(?:deny|reject)\b|\b(?:deny|reject)\b.{0,48}\bapprove\b)/i),
  signal('event-protocol', 'abstract', /(?:agent[-_ ]protocol|event[-_ ]protocol|message[-_ ]stream|state[-_ ]stream|toolcallid|tool[-_ ]call)/i),
  signal('renderer-registry', 'abstract', /(?:renderer[-_ ]registry|tool[-_ ]renderer|artifact[-_ ]renderer|renderers?\/|workspace[-_ ]renderer)/i),
  signal('replay-trace', 'abstract', /(?:event[-_ ]timeline|execution[-_ ]trace|trace[-_ ]viewer|(?:agent|event|execution)[-_ ]?replay|replay[-_ ]?(?:log|trace|event|session))/i),
  signal('templates-skills-plugins', 'adapt', /(?:design[-_ ]templates?|templates?\/|skills?\/|plugins?\/|pipeline|atoms?|evals?\/)/i),
  signal('preview-sandbox', 'reference', /(?:preview|sandbox|iframe|live[-_ ]artifact|artifact\.json|provenance\.json)/i),
  signal('motion-choreography', 'abstract', /(?:ScrollTrigger|SplitText|scroll[-_ ]linked|animation[-_ ]timeline|stagger|timeline\s*\()/i),
  signal('navigation-transition', 'abstract', /(?:view[-_ ]transition|page[-_ ]transition|route[-_ ]transition|barba\.|swup\b)/i),
  signal('immersive-rendering', 'adapt', /(?:three\.js|\bWebGL\b|\bWebGPU\b|\bGLSL\b|fragmentShader|vertexShader)/i),
];

export function inspectExperienceSource(sourcePath, options = {}) {
  const evidenceBundle = options.evidenceBundle ?? null;
  if (evidenceBundle) validateDesignEvidenceBundle(evidenceBundle);
  if (!sourcePath && !evidenceBundle) throw new Error('experience absorption requires a source directory or design evidence bundle');
  const root = sourcePath ? path.resolve(sourcePath) : null;
  if (root && (!fs.existsSync(root) || !fs.statSync(root).isDirectory())) throw new Error(`experience absorption source is not a directory: ${sourcePath}`);
  const files = root ? collectFiles(root) : [];
  const fingerprints = [];
  const licenses = [];
  const signalMap = new Map(SIGNALS.map((item) => [item.id, { ...item, files: [], occurrences: 0 }]));
  let remoteReferences = 0;
  let executableFiles = 0;
  let assets = 0;
  let secretLikeFields = 0;

  for (const file of files) {
    const relative = slash(path.relative(root, file));
    const name = path.basename(file);
    const stat = fs.statSync(file);
    const extension = path.extname(file).toLowerCase();
    const content = stat.size <= MAX_FILE_BYTES && TEXT_EXTENSIONS.has(extension) ? fs.readFileSync(file, 'utf8') : '';
    const searchable = `${relative}\n${content.slice(0, 240_000)}`;
    fingerprints.push(`${relative}:${stat.size}:${sha256(content || String(stat.size))}`);
    if (LICENSE_NAMES.test(name) && path.dirname(relative) === '.') licenses.push(relative);
    if (['.js', '.jsx', '.mjs', '.py', '.swift', '.ts', '.tsx', '.vue', '.svelte'].includes(extension)) executableFiles += 1;
    if (/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(name)) assets += 1;
    remoteReferences += count(content, /https?:\/\/[^\s'"<>]+/gi);
    secretLikeFields += count(content, /\b(?:api[_-]?key|access[_-]?token|private[_-]?key|client[_-]?secret)\b/gi);
    for (const definition of SIGNALS) {
      const matches = count(searchable, new RegExp(definition.pattern.source, 'gi'));
      if (!matches) continue;
      const item = signalMap.get(definition.id);
      item.occurrences += matches;
      if (item.files.length < 24) item.files.push(relative);
    }
  }

  const dynamicEvidence = evidenceBundle ? summarizeDesignEvidenceBundle(evidenceBundle) : null;
  if (dynamicEvidence) addDynamicFindings(signalMap, dynamicEvidence);
  const findings = [...signalMap.values()]
    .filter((item) => item.occurrences > 0)
    .map((item) => ({ id: item.id, disposition: item.disposition, occurrences: item.occurrences, files: [...new Set(item.files)].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const classification = classifySource(findings);
  const decisions = findings.map((finding) => ({
    capability: finding.id,
    disposition: finding.disposition,
    reason: decisionReason(finding.id, finding.disposition),
    sourceBytesAllowed: false,
  }));
  decisions.push({ capability: 'brand-assets-and-product-copy', disposition: 'reject', reason: 'Identity, customer data, product copy, and source assets are excluded from independent synthesis.', sourceBytesAllowed: false });

  return {
    schemaVersion: 1,
    generatedBy: 'devrules-experience-absorb@4',
    source: {
      label: safeLabel(options.sourceLabel ?? evidenceBundle?.source.label ?? path.basename(root)),
      url: sanitizeUrl(options.sourceUrl ?? evidenceBundle?.source.canonicalUrl),
      revision: sanitizeRevision(options.revision ?? evidenceBundle?.source.revision),
      fingerprint: sha256(fingerprints.length ? fingerprints.sort().join('\n') : `evidence:${dynamicEvidence.receiptRef}`),
    },
    classification,
    rights: {
      requestedMode: normalizeRightsMode(options.rightsMode ?? evidenceBundle?.source.rightsMode),
      licenseFiles: licenses.sort(),
      reviewRequired: true,
      sourceBytesReusable: false,
      conclusion: 'License files are evidence, not permission inference. Independent authorship remains the default until rights are reviewed per subtree and asset.',
    },
    safety: {
      sourceExecution: false,
      sourceMutation: false,
      symlinksFollowed: false,
      secretsCaptured: false,
      fileLimit: MAX_FILES,
      perFileByteLimit: MAX_FILE_BYTES,
    },
    metrics: {
      relevantFiles: files.length,
      executableFiles,
      assets,
      remoteReferences,
      secretLikeFieldsDetected: secretLikeFields,
      capabilitySignals: findings.length,
    },
    findings,
    dynamicEvidence,
    decisions,
    synthesis: {
      mode: 'clean-room-original',
      ...synthesisContract(classification),
      prohibited: ['executing source scripts', 'implicit license inference', 'brand impersonation', 'secret or customer-data capture', 'silent target overwrite'],
    },
  };
}

export function renderExperienceSynthesis(report, id) {
  const findings = report.findings.map((item) => `- \`${item.id}\`: ${item.disposition}; ${item.files.length} evidence file(s)`).join('\n');
  const decisions = report.decisions.map((item) => `- [ ] ${item.disposition.toUpperCase()} \`${item.capability}\` — ${item.reason}`).join('\n');
  const gates = completionGates(report.classification).map((item) => `- [ ] ${item}`).join('\n');
  return `---\n` +
    `description: Clean-room design-source absorption synthesis for ${id}.\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: advisory\n` +
    `decision_owner: devrules\n` +
    `side_effects: none\n` +
    `---\n\n` +
    `# External design source synthesis: ${id}\n\n` +
    `- Source: \`${report.source.label}\` at \`${report.source.revision ?? 'revision-not-recorded'}\`\n` +
    `- Classification: \`${report.classification.primary}\` (${report.classification.confidence}); recommended artifact: \`${report.classification.recommendedArtifact}\`\n` +
    `- Rights: \`${report.rights.requestedMode}\`; human review required\n` +
    `- Intake safety: no source execution, mutation, symlink following, or secret capture\n` +
    `- Authorship: clean-room original; no source files or assets were copied\n\n` +
    `## Capability findings\n\n${findings || '- No reusable design-source signals found.'}\n\n` +
    `## Dynamic observation evidence\n\n${renderDynamicEvidence(report.dynamicEvidence)}\n\n` +
    `## Candidate decisions\n\n${decisions}\n\n` +
    `## Routing decision\n\n${routingDecision(report.classification)}\n\n` +
    `## Required completion gates\n\n${gates}\n`;
}

function addDynamicFindings(signalMap, summary) {
  const additions = [];
  if (summary.designLayers['motion-language'] || summary.motionProperties && Object.keys(summary.motionProperties).length) additions.push(['motion-choreography', 'abstract']);
  if (summary.triggers.navigation) additions.push(['navigation-transition', 'abstract']);
  if (summary.designLayers['rendering-technique']) additions.push(['immersive-rendering', 'adapt']);
  if (summary.designLayers['interaction-pattern'] && !summary.triggers.navigation) additions.push(['surface-contract', 'abstract']);
  for (const [id, disposition] of additions) {
    const item = signalMap.get(id) ?? { id, disposition, files: [], occurrences: 0 };
    item.occurrences += 1;
    item.files = [...new Set([...item.files, `evidence:${summary.receiptRef}`])];
    signalMap.set(id, item);
  }
}

function renderDynamicEvidence(summary) {
  if (!summary) return '- No browser-observation bundle supplied.';
  return `- Observations: ${summary.observationCount}\n- State steps: ${summary.sequenceStepCount}\n- Triggers: ${Object.keys(summary.triggers).join(', ')}\n- Motion properties: ${Object.keys(summary.motionProperties).join(', ') || 'none'}\n- Every observation includes reduced-motion and narrow-viewport fallbacks.`;
}

function classifySource(findings) {
  const ids = new Set(findings.map((item) => item.id));
  const core = ['event-protocol', 'hitl-approval', 'renderer-registry', 'replay-trace'].filter((id) => ids.has(id));
  const supporting = ['component-catalog', 'state-model', 'surface-contract'].filter((id) => ids.has(id));
  const hasDesignSystem = ids.has('design-system');
  const hasAgentDesignSkill = ids.has('agent-design-skill');
  const visual = ['visual-explanation-grammar', 'diagram-artifact-contract', 'visual-integrity-verification'].filter((id) => ids.has(id));
  if (visual.length === 3) {
    return {
      primary: 'visual-explanation-system',
      confidence: 'high',
      recommendedArtifact: hasDesignSystem ? 'visual-explanation-contract-and-design-pack' : 'visual-explanation-contract',
      reasons: [
        'semantic/layout grammar, artifact output, and visual-integrity evidence form an independent visual-explanation cluster',
        hasDesignSystem
          ? 'keep source-specific visual language in a separate Design Pack'
          : 'generic state or renderer words alone do not establish a product Experience Pack',
      ],
    };
  }
  if (hasAgentDesignSkill && hasDesignSystem && !(core.length >= 2 && supporting.length >= 1)) {
    return {
      primary: 'design-workflow-skill',
      confidence: 'high',
      recommendedArtifact: 'ui-workflow-and-visual-evaluation-corpus',
      reasons: [
        'an Agent-facing design workflow and visual-system guidance form the owning capability',
        core.length
          ? `${core.length} isolated experience-core word(s) do not establish states, actions, recovery, and scenarios as one reusable runtime contract`
          : 'no coherent Agent event, HITL, renderer, replay, state, and recovery contract is present',
      ],
    };
  }
  if (hasDesignSystem && core.length === 0) {
    return {
      primary: 'design-system',
      confidence: supporting.length > 0 ? 'high' : 'medium',
      recommendedArtifact: 'design-pack-and-platform-adapter',
      reasons: ['design-system evidence is present', 'no Agent/event/HITL/renderer/replay orchestration signal is present'],
    };
  }
  if (hasDesignSystem && core.length >= 2 && supporting.length >= 1) {
    return {
      primary: 'mixed',
      confidence: 'high',
      recommendedArtifact: 'design-pack-and-experience-pack',
      reasons: [`design-system evidence plus ${core.length} experience-core signal(s)`, `core: ${core.join(', ')}`],
    };
  }
  if (core.length >= 2 && supporting.length >= 1) {
    return {
      primary: 'experience-system',
      confidence: 'high',
      recommendedArtifact: 'experience-pack',
      reasons: [`${core.length} experience-core signal(s)`, `supporting: ${supporting.join(', ') || 'none'}`],
    };
  }
  if (ids.has('state-model') && ids.has('surface-contract')) {
    return {
      primary: 'experience-system',
      confidence: 'medium',
      recommendedArtifact: 'experience-pack-review',
      reasons: ['state and surface contracts are both present', 'no strong event/HITL/renderer/replay cluster was found'],
    };
  }
  if (ids.has('motion-choreography') && ids.has('surface-contract')) {
    return {
      primary: 'experience-system',
      confidence: 'medium',
      recommendedArtifact: 'experience-pack-review',
      reasons: ['dynamic state-sequence evidence and a reusable surface contract are both present', 'implementation-library choice remains a platform-adapter concern'],
    };
  }
  return {
    primary: 'undetermined',
    confidence: 'low',
    recommendedArtifact: 'reference-review',
    reasons: ['current signals do not establish a reusable Design Pack or Experience Pack boundary'],
  };
}

function routingDecision(classification) {
  if (classification.primary === 'visual-explanation-system') {
    return 'Do not force this source into an Experience Pack. Author a project-native Visual Explanation Contract that separates semantic meaning from layout grammar, records source-fidelity decisions, and defines layered visual proof; keep any reusable visual language in a separate Design Pack.';
  }
  if (classification.primary === 'design-system') {
    return 'Do not author an Experience Pack from this evidence. Route visual language, components, motion, and effects to a Design Pack plus target-platform adapter guidance; retain this report only as boundary evidence.';
  }
  if (classification.primary === 'design-workflow-skill') {
    return 'Treat this as a domain workflow and evaluation source. Re-author only the portable decision method, visual diagnostics, and evidence loop in the devrules UI workflow or Skill; keep style examples as a reference corpus, and do not create an Experience Pack without an independent runtime contract.';
  }
  if (classification.primary === 'mixed') {
    return 'Keep the Design Pack and Experience Pack independent. Visual tokens and component texture belong to the Design Pack; states, events, approvals, renderers, and recovery belong to the Experience Pack.';
  }
  if (classification.primary === 'experience-system') {
    return 'Proceed with an original Experience Pack after rights review, while keeping any visual language in a separately selectable Design Pack.';
  }
  return 'Retain the source as reference evidence and gather stronger design or orchestration signals before authoring a reusable pack.';
}

function synthesisContract(classification) {
  const common = ['receipt', 'rights-review', 'capability-map', 'candidate-decisions'];
  if (classification.primary === 'visual-explanation-system') {
    return {
      requiredOutputs: ['visual-explanation-brief.md', 'project-native-visual-artifact', 'project-native-verification-evidence'],
      sequence: [...common, 'semantic-model', 'layout-grammar', 'output-context', 'original-authoring', 'layered-verification', 'human-review'],
    };
  }
  if (classification.primary === 'design-system') {
    return {
      requiredOutputs: ['style.json', 'design.tokens.json', 'DESIGN.md', 'application.md', 'evidence.json', 'dist/manifest.json'],
      sequence: [...common, 'original-design-pack-authoring', 'platform-adapter-review', 'validation', 'human-review', 'publish'],
    };
  }
  if (classification.primary === 'design-workflow-skill') {
    return {
      requiredOutputs: ['project-native-ui-workflow', 'visual-direction-brief', 'visual-evidence-contract', 'original-evaluation-fixtures'],
      sequence: [...common, 'workflow-decomposition', 'portable-principle-selection', 'original-skill-or-workflow-authoring', 'rendered-evidence-loop', 'behavioral-validation', 'human-review'],
    };
  }
  if (classification.primary === 'mixed') {
    return {
      requiredOutputs: [
        'design-pack/style.json', 'design-pack/design.tokens.json', 'design-pack/DESIGN.md', 'design-pack/application.md', 'design-pack/evidence.json',
        'experience-pack/experience.json', 'experience-pack/catalog.json', 'experience-pack/scenarios/*.json', 'experience-pack/application.md', 'experience-pack/evidence.json',
        'composition/evidence.json',
      ],
      sequence: [...common, 'separate-contracts', 'original-authoring', 'scenario-build', 'orthogonality-check', 'validation', 'human-review', 'publish'],
    };
  }
  if (classification.primary === 'experience-system') {
    return {
      requiredOutputs: ['experience.json', 'catalog.json', 'scenarios/*.json', 'application.md', 'evidence.json', 'dist/manifest.json'],
      sequence: [...common, 'original-authoring', 'scenario-build', 'validation', 'human-review', 'publish'],
    };
  }
  return {
    requiredOutputs: ['reference-review.md', 'rights-review.md'],
    sequence: [...common, 'evidence-gap-review'],
  };
}

function completionGates(classification) {
  const common = [
    'Pin the canonical URL and immutable revision.',
    'Review license, trademark, fonts, assets, privacy, and each relevant subtree.',
  ];
  if (classification.primary === 'visual-explanation-system') {
    return [...common,
      'Confirm that a visual materially outperforms prose or a table for the reader question.',
      'Model semantic meaning separately from the chosen layout grammar and visual style.',
      'Record format, destination or reading distance, detail level, and audience wording.',
      'Record retained, merged, collapsed, dropped, and inferred source facts in a fidelity ledger.',
      'Keep complete meaning in the static accessible artifact; motion may enhance but must not carry missing meaning.',
      'Verify semantic truth, structure and safety, geometry and legibility, quantitative integrity when claimed, and rendered output freshness.',
    ];
  }
  if (classification.primary === 'design-system') {
    return [...common,
      'Re-author a product-neutral Design Pack and keep platform implementation in an adapter.',
      'Build deterministic offline previews and bind generated artifacts to current source hashes.',
      'Validate tokens, contrast, assets, responsive behavior, and rendered output before publishing or applying.',
    ];
  }
  if (classification.primary === 'design-workflow-skill') {
    return [...common,
      'Separate domain workflow guidance from any product Experience Pack or shared runtime contract.',
      'Retain only portable design decisions, counterexamples, and evaluation methods; independently author wording, fixtures, and structure.',
      'Keep taste-sensitive diagnostics as contextual guidance rather than universal style bans.',
      'Require fresh rendered evidence for visual-quality claims; code inspection and self-scoring alone are insufficient.',
      'Behavior-test routing for open design, established-system changes, reference study, exact reproduction, and audit modes.',
    ];
  }
  if (classification.primary === 'mixed') {
    return [...common,
      'Author Design Pack and Experience Pack sources independently, without shared hidden state.',
      'Cover happy, streaming, approval, denial, retry, restore, narrow, and reduced-motion scenarios.',
      'Prove that changing either pack does not silently change or stale the other contract.',
      'Validate and visually review both packs and their composition before publishing or applying.',
    ];
  }
  if (classification.primary === 'experience-system') {
    return [...common,
      'Re-author product-neutral surfaces, states, actions, renderers, and recovery rules.',
      'Cover happy, streaming, approval, denial, retry, restore, narrow, and reduced-motion scenarios.',
      'Build deterministic offline previews and bind every artifact to source hashes.',
      'Validate and visually review before publishing or applying.',
    ];
  }
  return [...common,
    'Document the missing evidence and stop before authoring or publishing a reusable contract.',
  ];
}

function signal(id, disposition, pattern) {
  return { id, disposition, pattern };
}

function decisionReason(id, disposition) {
  if (disposition === 'adapt') return `${id} can inform a devrules-native contract after rights review and independent re-authoring.`;
  if (disposition === 'reference') return `${id} is reference evidence; retain principles and security lessons without copying implementation bytes.`;
  return `${id} is a portable architectural concept to express through an original devrules schema and fixtures.`;
}

function collectFiles(root) {
  const output = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name)) visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(extension) && !LICENSE_NAMES.test(entry.name) && !/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(entry.name)) continue;
      output.push(full);
      if (output.length > MAX_FILES) throw new Error(`experience source exceeds ${MAX_FILES} relevant files`);
    }
  };
  visit(root);
  return output;
}

function normalizeRightsMode(value = 'reference-only') {
  if (!['reference-only', 'licensed-reuse', 'original'].includes(value)) throw new Error(`unsupported rights mode: ${value}`);
  return value;
}

function sanitizeUrl(value) {
  if (!value) return null;
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('source URL must be a valid http(s) URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('source URL must use http or https');
  parsed.username = '';
  parsed.password = '';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

function sanitizeRevision(value) {
  if (!value) return null;
  if (!/^[A-Za-z0-9._/-]{4,128}$/.test(value)) throw new Error('revision contains unsupported characters');
  return value;
}

function safeLabel(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'source';
}

function count(content, pattern) {
  return [...content.matchAll(pattern)].length;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function slash(value) {
  return value.split(path.sep).join('/');
}
