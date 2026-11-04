import path from 'node:path';

import { leafCardPath } from '../../hooks/fractal-routing-cards.mjs';

import {
  mergeHookRegistries,
  selectHookTarget,
} from '../../hooks/cursor-routing-core.mjs';

const ROUTING_START = '<!-- DEVRULES:ROUTING-START -->';
const ROUTING_END = '<!-- DEVRULES:ROUTING-END -->';

export function routingCardCandidatePaths(rulesRoot) {
  const root = path.resolve(rulesRoot);
  return [...new Set([
    path.join(root, '.cursor', 'rules', 'devrules.mdc'),
    path.join(path.dirname(root), '.cursor', 'rules', 'devrules.mdc'),
  ])];
}

function qualify(prefix, target) {
  return [String(prefix || '').replace(/\/$/, ''), String(target || '').replace(/^\//, '')]
    .filter(Boolean)
    .join('/');
}

function localRouteLines(localRegistry, prefix) {
  const lines = [];
  for (const hook of Array.isArray(localRegistry?.hooks) ? localRegistry.hooks : []) {
    if (!hook?.id) continue;
    lines.push(`- local:${hook.id} -> ${selectHookTarget(hook, { prefix }).replace(/^\.\//, '')}`);
  }
  return lines;
}

export function buildRoutingCard({
  routingRoot,
  sharedRegistry,
  localRegistry,
  prefix = '',
  includeMemoryGate = false,
  leafCards = false,
}) {
  const domains = Array.isArray(routingRoot?.domains) ? routingRoot.domains : [];
  const source = qualify(prefix, domains.length > 0 ? 'routing/root.json' : 'hooks/hooks.json');
  const query = qualify(prefix, 'scripts/routing-query.mjs');
  const codeWorkflow = qualify(prefix, 'workflows/code-change.md');
  const codeHealth = qualify(prefix, 'scripts/code-health.mjs');
  const memoryRule = qualify(prefix, 'rules/memory-governance.md');
  const lines = [
    ROUTING_START,
    '## devrules Routing Card (generated)',
    '',
    `Generated from \`${source}\`; do not edit by hand.`,
  ];

  if (domains.length > 0) {
    lines.push(
      'Match the current prompt, file, or command to the smallest domain below.',
      'A runtime receipt normally selects the leaf and dependency closure. Without one,',
      leafCards
        ? `read only the matched domain's leaf card below (one line per leaf), choose the leaves that fit, and record the choice with \`node ${query} --repo <repo> --prompt "<task>" --select <leaf-id> --json\`.`
        : `run \`node ${query} --repo <repo> ... --json\` or inspect only the matched domain manifest.`,
      'Do not scan the generated flat hook registry or full domain manifests during normal routing.',
      '',
    );
    for (const domain of domains) {
      if (!domain?.id || !domain?.manifest) continue;
      const target = leafCards ? leafCardPath(domain.id, prefix) : qualify(prefix, domain.manifest);
      lines.push(`- ${domain.id} -> ${target}: ${domain.description}`);
    }
    const localLines = localRouteLines(localRegistry, prefix);
    if (localLines.length > 0) {
      lines.push('', 'Project-local routes:', ...localLines);
    }
  } else {
    lines.push(
      'Compatibility mode: select the matching hook id and read only its primary target.',
      'Upgrade the project to the hierarchical routing catalog when practical.',
      '',
    );
    for (const hook of mergeHookRegistries(sharedRegistry, localRegistry)) {
      if (!hook?.id) continue;
      lines.push(`- ${hook.id} -> ${selectHookTarget(hook).replace(/^\.\//, '')}`);
    }
  }

  lines.push('');
  const always = `Always: for executable changes read \`${codeWorkflow}\` and use the closest sufficient proof; run \`node ${codeHealth} audit --repo .\` only when the repository declares it as a gate or touched files show health pressure`;
  lines.push(includeMemoryGate
    ? `${always}; write project memory only when authorized (\`${memoryRule}\`).`
    : `${always}.`);
  lines.push(ROUTING_END);
  return lines.join('\n');
}
