import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeReferenceObservation, validateReferenceObservation } from './design-hub/reference-observation.mjs';

import {
  DESIGN_HUB_ALL_CONTRACT_KINDS,
  DesignAdapterContractError,
  DesignHubContractError,
  DesignKnowledgeContractError,
  applyDesignHubSession,
  auditDesignHubSourceFreshness,
  compileDesignIntent,
  compileProjectImplementationPlan,
  createCleanRoomAuthorBrief,
  designHubSourceInspect,
  designHubSourceList,
  designHubStatus,
  designKnowledgeRegistryStatus,
  designProductionAdapterInspect,
  designProductionAdapterList,
  inspectDesignHubBrief,
  inspectProjectAdapterSnapshot,
  planDesignHubSession,
  planDesignHubSourceReview,
  publicDesignHubSessionPlan,
  retrieveDesignKnowledge,
  validateDesignHubContract,
} from './design-hub/index.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_INPUT_BYTES = 32 * 1024 * 1024;

function helpText() {
  return `devrules design-hub

Usage:
  devrules design-hub status [--repo <repo>] [--root <template>] [--json]
  devrules design-hub source list [--root <template>] [--json]
  devrules design-hub source inspect --id <source-id> [--root <template>] [--json]
  devrules design-hub source freshness --as-of <YYYY-MM-DD> [--root <template>] [--json]
  devrules design-hub source review-plan --id <source-id> --as-of <YYYY-MM-DD> [--root <template>] [--json]
  devrules design-hub validate --kind <contract-kind> --input <file> [--json]
  devrules design-hub reference sanitize --input <private-observation.json> [--json]
  devrules design-hub reference validate --input <sanitized-observation.json> [--json]
  devrules design-hub brief --repo <repo> --input <brief.json> [--json]
  devrules design-hub intent compile --repo <repo> --input <brief.json> [--preference-input <context.json>] [--format json|markdown|--markdown] [--json]
  devrules design-hub knowledge status [--root <template>] [--json]
  devrules design-hub knowledge retrieve --input <query.json> [--project-input <project-knowledge.json>] [--root <template>] [--json]
  devrules design-hub clean-room author-brief --input <observation.json> [--json]
  devrules design-hub adapter list [--root <template>] [--json]
  devrules design-hub adapter inspect --id <adapter-id> [--root <template>] [--json]
  devrules design-hub adapter snapshot --repo <repo> [--json]
  devrules design-hub adapter plan --repo <repo> --input <request.json> --candidate-set <candidate-set.json> --critique <critique-bundle.json> --pairwise-request <pairwise-request.json> --board <blind-board.json> --decision <decision-receipt.json> [--root <template>] [--json]
  devrules design-hub session init --repo <repo> --input <brief.json> --session-id <id> [--created-at <ISO>] [--expected-plan-digest <sha256:...>] [--apply] [--json]

Phase 5 implements the owner-safe capability chain through project-native,
zero-write project implementation planning:

  design.hub-contract@1
  design.intent@1
  design.knowledge-retrieval@1
  design.direction-synthesis@1
  design.critique@1
  design.pairwise-preference@1
  design.project-compilation@1

Direction candidates and device-private candidate workspaces use:

  devrules design-hub-direction --help

Evidence critique, critical vetoes, blind A/B decisions, one-residual repair plans
and device-private review workspaces use:

  devrules design-hub-review --help

Phase 5 replays the complete Phase 4 decision chain before accepting a selected
candidate: Critique Bundle, Pairwise Request, Blind Board and Decision Receipt
must reproduce the same receipt. Adapter commands remain plan-only in the cloud
lane. They do not install a dependency, execute an external adapter, access a
network, migrate a healthy project stack, write project authority or production
UI, persist preference memory, or claim runtime/device/visual/accessibility/
performance acceptance. Local validation is recorded for later intake and does
not block unrelated cloud development. Session init remains the accepted Phase 0
create-only compatibility bundle.
`;
}

function parseArgs(argv) {
  const values = [...argv];
  const first = values.shift() || 'help';
  const second = ['source', 'session', 'intent', 'knowledge', 'clean-room', 'adapter', 'reference']
    .includes(first)
    ? (values.shift() || '')
    : '';
  const options = {
    action: second ? `${first} ${second}` : first,
    root: process.env.DEVRULES_TEMPLATE_ROOT || DEFAULT_ROOT,
    repo: process.cwd(),
    input: '',
    projectInput: '',
    preferenceInput: '',
    candidateSetInput: '',
    critiqueInput: '',
    pairwiseRequestInput: '',
    blindBoardInput: '',
    decisionInput: '',
    kind: '',
    sourceId: '',
    sessionId: '',
    createdAt: '',
    expectedPlanDigest: '',
    asOf: '',
    format: 'json',
    apply: false,
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--root') options.root = values.shift() || '';
    else if (token === '--repo') options.repo = values.shift() || '';
    else if (token === '--input') options.input = values.shift() || '';
    else if (token === '--project-input') options.projectInput = values.shift() || '';
    else if (token === '--preference-input') options.preferenceInput = values.shift() || '';
    else if (token === '--candidate-set') options.candidateSetInput = values.shift() || '';
    else if (token === '--critique') options.critiqueInput = values.shift() || '';
    else if (token === '--pairwise-request') options.pairwiseRequestInput = values.shift() || '';
    else if (token === '--board') options.blindBoardInput = values.shift() || '';
    else if (token === '--decision') options.decisionInput = values.shift() || '';
    else if (token === '--kind') options.kind = values.shift() || '';
    else if (token === '--id') options.sourceId = values.shift() || '';
    else if (token === '--session-id') options.sessionId = values.shift() || '';
    else if (token === '--created-at') options.createdAt = values.shift() || '';
    else if (token === '--expected-plan-digest') options.expectedPlanDigest = values.shift() || '';
    else if (token === '--as-of') options.asOf = values.shift() || '';
    else if (token === '--format') options.format = values.shift() || '';
    else if (token === '--markdown') options.format = 'markdown';
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error('Design Hub command option is unknown');
  }

  const actions = new Set([
    'status',
    'source list',
    'source inspect',
    'source freshness',
    'source review-plan',
    'validate',
    'reference sanitize',
    'reference validate',
    'brief',
    'intent compile',
    'knowledge status',
    'knowledge retrieve',
    'clean-room author-brief',
    'adapter list',
    'adapter inspect',
    'adapter snapshot',
    'adapter plan',
    'session init',
    'help',
  ]);
  if (!actions.has(options.action)) throw new Error('Design Hub command is unknown');
  if (!options.root || !options.repo) {
    throw new Error('Design Hub root and repository values are required');
  }
  if (['source inspect', 'adapter inspect'].includes(options.action) && !options.sourceId) {
    throw new Error('Design Hub source or adapter id is required');
  }
  if (options.action === 'source freshness' && !options.asOf) {
    throw new Error('Design Hub freshness date is required');
  }
  if (options.action === 'source review-plan' && (!options.sourceId || !options.asOf)) {
    throw new Error('Design Hub source id and review date are required');
  }
  if (options.action === 'validate') {
    if (!DESIGN_HUB_ALL_CONTRACT_KINDS.includes(options.kind)) {
      throw new Error('Design Hub contract kind is invalid');
    }
    if (!options.input) throw new Error('Design Hub validation input is required');
  }
  if (options.action.startsWith('reference ') && !options.input) {
    throw new Error('Design Hub reference input is required');
  }
  if (['brief', 'intent compile'].includes(options.action) && !options.input) {
    throw new Error('Design Hub Brief input is required');
  }
  if (options.action === 'knowledge retrieve' && !options.input) {
    throw new Error('Design Hub knowledge query is required');
  }
  if (options.action === 'clean-room author-brief' && !options.input) {
    throw new Error('Design Hub clean-room observation is required');
  }
  const proofInputs = [
    options.candidateSetInput,
    options.critiqueInput,
    options.pairwiseRequestInput,
    options.blindBoardInput,
    options.decisionInput,
  ];
  if (options.action === 'adapter plan'
    && (!options.input || proofInputs.some((value) => !value))) {
    throw new Error('Design Hub adapter plan requires request, candidate set, critique, pairwise request, blind board and decision receipt inputs');
  }
  if (options.action !== 'adapter plan' && proofInputs.some(Boolean)) {
    throw new Error('Design Hub candidate and Phase 4 decision-proof inputs are only available for adapter plan');
  }
  if (!['json', 'markdown'].includes(options.format)) {
    throw new Error('Design Hub output format is invalid');
  }
  if (options.action !== 'intent compile' && options.format !== 'json') {
    throw new Error('Design Hub Markdown output is only available for intent compile');
  }
  if (options.action !== 'intent compile' && options.preferenceInput) {
    throw new Error('Design Hub preference input is only available for intent compile');
  }
  if (options.action !== 'knowledge retrieve' && options.projectInput) {
    throw new Error('Design Hub project knowledge input is only available for knowledge retrieve');
  }
  if (options.format === 'markdown' && options.json) {
    throw new Error('Design Hub output mode is ambiguous');
  }
  if (options.action === 'session init') {
    if (!options.input || !options.sessionId) {
      throw new Error('Design Hub Brief and Session id are required');
    }
    if (options.apply && (!options.createdAt || !options.expectedPlanDigest)) {
      throw new Error('Design Hub apply requires reviewed createdAt and plan digest');
    }
  } else if (options.apply) {
    throw new Error('Design Hub apply is only available for Session initialization');
  }
  return options;
}

async function readInput(filePath, label) {
  const target = path.resolve(filePath);
  const stat = await fs.stat(target).catch(() => null);
  if (!stat?.isFile() || stat.size > MAX_INPUT_BYTES) {
    throw new Error(`${label} is unavailable or too large`);
  }
  const content = await fs.readFile(target, 'utf8');
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
}

function render(result) {
  if (result.command === 'design-hub status') {
    return `Design Hub Phase ${result.phase}: ${result.status}; ${result.adapters.adapterCount} adapter descriptor(s); project authority ${result.project.status}`;
  }
  if (result.command === 'design-hub source list') {
    return `Design Hub sources: ${result.sourceCount}; rights mode ${result.rightsMode}`;
  }
  if (result.command === 'design-hub source inspect') {
    return `Design Hub source ${result.source.id}: ${result.source.status}/${result.source.integrationMode}; ingestion disabled`;
  }
  if (result.command === 'design-hub source review-plan') {
    return `Design Hub source ${result.source.id}: ${result.status}; ${result.source.freshness}; network verification not performed`;
  }
  if (result.command === 'design-hub brief') {
    return `Design Hub Brief: ${result.status}; ${result.sufficiency.status}; ${result.briefDigest}`;
  }
  if (result.command === 'design-hub intent compile') {
    return `Design Intent ${result.intent.intentId}: ${result.status}; ${result.intentDigest}`;
  }
  if (result.command === 'design-hub knowledge status') {
    return `Design Hub knowledge: ${result.status}; ${result.catalogCount} catalogs; ${result.digest}`;
  }
  if (result.command === 'design-hub knowledge retrieve') {
    return `Design Hub knowledge: ${result.status}; ${result.results.length} result(s); ${result.queryDigest}`;
  }
  if (result.command === 'design-hub adapter list') {
    return `Design Hub adapters: ${result.adapterCount}; ${result.defaultPolicy.selection}; external execution disabled`;
  }
  if (result.command === 'design-hub adapter inspect') {
    return `Design Hub adapter ${result.adapter.id}: ${result.adapter.status}; install/external execution/project write disabled`;
  }
  if (result.command === 'design-hub adapter snapshot') {
    return `Design Hub project adapter snapshot: ${result.status}; ${result.snapshot.targets.join(', ')}; project writes 0`;
  }
  if (result.command === 'design-hub adapter plan') {
    return `Design Hub project plan ${result.plan.planId}: ${result.status}; ${result.plan.adapterDecisions.length} adapter decision(s); project writes 0`;
  }
  if (result.command === 'design-hub session init') {
    return `Design Hub Session ${result.sessionId}: ${result.status}; ${result.actions.length} create-only target(s); ${result.planDigest}`;
  }
  if (result.kind) {
    return `Design Hub contract ${result.kind}: ${result.status}; ${result.digest}`;
  }
  if (result.atlasDigest && result.counts) {
    return `Design Hub source freshness: ${result.status}; ${result.counts.stale} stale source(s)`;
  }
  if (result.authorBriefId) {
    return `Design Hub clean-room author brief: ${result.status}; ${result.observationDigest}`;
  }
  return 'Design Hub command completed.';
}

function safeError(error) {
  if (error instanceof DesignHubContractError
    || error instanceof DesignKnowledgeContractError
    || error instanceof DesignAdapterContractError) {
    return error.message;
  }
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('Design Hub') ? message : 'Design Hub operation failed';
}

export async function runDesignHubCli(argv, io = {}, dependencies = {}) {
  const out = (value) => io.stdout?.(value);
  const err = (value) => io.stderr?.(value);
  try {
    const options = parseArgs(argv);
    if (options.action === 'help') {
      out(helpText());
      return { exitCode: 0 };
    }
    const root = dependencies.root || options.root;
    const repo = dependencies.repo || options.repo;
    let result;
    if (options.action.startsWith('reference ')) {
      const input = await readInput(options.input, 'Design Hub reference input');
      result = options.action === 'reference sanitize'
        ? sanitizeReferenceObservation(input) : validateReferenceObservation(input);
    } else if (options.action === 'status') {
      result = await designHubStatus(root, repo);
    } else if (options.action === 'source list') {
      result = await designHubSourceList(root);
    } else if (options.action === 'source inspect') {
      result = await designHubSourceInspect(root, options.sourceId);
    } else if (options.action === 'source freshness') {
      result = await auditDesignHubSourceFreshness(root, options.asOf);
    } else if (options.action === 'source review-plan') {
      result = await planDesignHubSourceReview(root, options.sourceId, options.asOf);
    } else if (options.action === 'knowledge status') {
      result = await designKnowledgeRegistryStatus(root);
    } else if (options.action === 'knowledge retrieve') {
      const query = await readInput(options.input, 'Design Hub knowledge query');
      const projectContext = options.projectInput
        ? await readInput(options.projectInput, 'Design Hub project knowledge context')
        : null;
      result = {
        ...(await retrieveDesignKnowledge(root, query, { projectContext })),
        command: 'design-hub knowledge retrieve',
      };
    } else if (options.action === 'clean-room author-brief') {
      result = createCleanRoomAuthorBrief(
        await readInput(options.input, 'Design Hub clean-room observation'),
      );
    } else if (options.action === 'adapter list') {
      result = await designProductionAdapterList(root);
    } else if (options.action === 'adapter inspect') {
      result = await designProductionAdapterInspect(root, options.sourceId);
    } else if (options.action === 'adapter snapshot') {
      result = await inspectProjectAdapterSnapshot(repo);
    } else if (options.action === 'adapter plan') {
      result = await compileProjectImplementationPlan({
        templateRoot: root,
        repoPath: repo,
        request: await readInput(options.input, 'Design Hub project compilation request'),
        candidateSet: await readInput(options.candidateSetInput, 'Design Hub direction candidate set'),
        decisionProof: {
          critiqueBundle: await readInput(options.critiqueInput, 'Design Hub evidence-bound critique bundle'),
          pairwiseRequest: await readInput(options.pairwiseRequestInput, 'Design Hub pairwise request'),
          blindBoard: await readInput(options.blindBoardInput, 'Design Hub blind pairwise board'),
        },
        decisionReceipt: await readInput(options.decisionInput, 'Design Hub pairwise decision receipt'),
      });
    } else if (options.action === 'validate') {
      result = validateDesignHubContract(
        options.kind,
        await readInput(options.input, 'Design Hub contract input'),
      );
    } else if (options.action === 'brief') {
      const brief = await readInput(options.input, 'Design Hub Brief');
      result = await inspectDesignHubBrief({ repoPath: repo, brief });
    } else if (options.action === 'intent compile') {
      const brief = await readInput(options.input, 'Design Hub Brief');
      const preferenceContext = options.preferenceInput
        ? await readInput(options.preferenceInput, 'Design Hub preference context')
        : null;
      result = await compileDesignIntent({ repoPath: repo, brief, preferenceContext });
    } else {
      const brief = await readInput(options.input, 'Design Hub Brief');
      if (options.apply) {
        result = await applyDesignHubSession({
          templateRoot: root,
          repoPath: repo,
          brief,
          sessionId: options.sessionId,
          createdAt: options.createdAt,
          expectedPlanDigest: options.expectedPlanDigest,
        });
      } else {
        result = publicDesignHubSessionPlan(await planDesignHubSession({
          templateRoot: root,
          repoPath: repo,
          brief,
          sessionId: options.sessionId,
          ...(options.createdAt ? { createdAt: options.createdAt } : {}),
        }));
      }
    }
    if (options.action === 'intent compile' && options.format === 'markdown') {
      out(result.markdown);
    } else {
      out(options.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : `${render(result)}\n`);
    }
    return {
      exitCode: ['blocked', 'fail', 'failed', 'conflict', 'truncated'].includes(result.status) ? 1 : 0,
      result,
    };
  } catch (error) {
    err(`design-hub error: ${safeError(error)}\n`);
    return { exitCode: 1 };
  }
}
