// devrules-source adapter for the project showcase. It adds the facts only
// the devrules source repository can provide (capability-module manifests,
// routing domains, host adapters, runtime spine, enforcement truth, the Goal
// benchmark, unmeasurable north stars and live demo route receipts) and the
// coverage rules that keep the authored narrative in step with them.

import fs from 'node:fs';
import path from 'node:path';

import { routeFractalContext } from '../../../hooks/fractal-routing-runtime.mjs';
import { hostCapabilityRegistry } from '../../../hooks/host-capability-registry.mjs';
import { UNMEASURABLE_NORTH_STARS } from '../automation-metrics.mjs';
import { auditEnforcementTruth } from '../enforcement-truth.mjs';

function readText(root, relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

function readJson(root, relPath) {
  return JSON.parse(readText(root, relPath));
}

function readOptionalJson(root, relPath) {
  try {
    return readJson(root, relPath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function exists(root, relPath) {
  return fs.existsSync(path.join(root, relPath));
}

export function isDevrulesSource(root) {
  const template = readOptionalJson(root, 'template.json');
  return Boolean(String(template?.templateId || '').endsWith('/devrules')
    && exists(root, 'routing/root.json') && exists(root, 'modules') && exists(root, 'system-map.md'));
}

export function parseRuntimeSpine(markdown) {
  const start = markdown.indexOf('## 4. Runtime Spine');
  if (start < 0) throw new Error('system-map.md has no "## 4. Runtime Spine" section');
  const end = markdown.indexOf('\n## ', start + 4);
  const section = markdown.slice(start, end < 0 ? undefined : end);
  const rows = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const id = /^`(C\d{2})`$/.exec(cells[0] || '');
    if (!id || cells.length < 6) continue;
    rows.push({ id: id[1], component: cells[1], trigger: cells[2], reads: cells[3], output: cells[4], authority: cells[5] });
  }
  if (!rows.length) throw new Error('system-map.md runtime spine table has no C-rows');
  return rows;
}

function deriveModules(root) {
  const dir = path.join(root, 'modules');
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'module.json')))
    .map((entry) => {
      const manifest = readJson(root, `modules/${entry.name}/module.json`);
      const projections = manifest.projections || {};
      return {
        id: manifest.id,
        revision: manifest.revision,
        archetypes: manifest.archetypes || [],
        owner: manifest.owner || '',
        summary: manifest.summary || '',
        requires: manifest.requires?.modules || [],
        hosts: Object.keys(projections).sort(),
        limitations: [...new Set(Object.values(projections).flatMap((projection) => projection.limitations || []))].sort(),
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

function deriveDomains(root) {
  const dir = path.join(root, 'routing', 'domains');
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const domain = readJson(root, `routing/domains/${name}`);
      return {
        id: domain.id,
        description: domain.description || '',
        nodeCount: (domain.nodes || []).length,
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

function deriveHosts() {
  return Object.values(hostCapabilityRegistry().hosts)
    .map((host) => ({
      id: host.id,
      tier: host.tier,
      adapterStatus: host.adapterStatus,
      events: host.events || [],
      limitations: host.limitations || [],
    }))
    .sort((left, right) => right.tier - left.tier || left.id.localeCompare(right.id));
}

function deriveCliGroups(root) {
  const help = readText(root, 'scripts/devrules-lib/cli-help.mjs');
  const groups = new Set();
  for (const match of help.matchAll(/^\s*devrules ([a-z][a-z0-9-]*)/gm)) groups.add(match[1]);
  return { text: help, groups: [...groups].sort() };
}

function countSelftests(root) {
  let count = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && (entry.name.endsWith('-selftest.mjs') || entry.name === 'selftest.mjs')) count += 1;
    }
  };
  walk(path.join(root, 'scripts'));
  return count;
}

function countGovernance(root) {
  const result = {};
  for (const area of ['rules', 'workflows']) {
    const files = fs.readdirSync(path.join(root, area)).filter((name) => name.endsWith('.md') && name !== 'README.md');
    const maturity = { validated: 0, experimental: 0, undeclared: 0 };
    for (const name of files) {
      const head = readText(root, `${area}/${name}`).slice(0, 2000);
      const declared = /^maturity:\s*([a-z-]+)\s*$/m.exec(head)?.[1];
      if (declared === 'validated' || declared === 'experimental') maturity[declared] += 1;
      else maturity.undeclared += 1;
    }
    result[area] = { count: files.length, maturity };
  }
  return result;
}

function deriveDemoRoutes(root, steps) {
  if (exists(root, 'hooks/hooks.local.json')) {
    throw new Error('hooks/hooks.local.json is present; demo route receipts must come from the committed routing catalog only');
  }
  const receipts = {};
  for (const step of steps || []) {
    if (!step.routePrompt) continue;
    const result = routeFractalContext(root, { prompt: step.routePrompt, prefix: '' });
    receipts[step.id] = {
      prompt: step.routePrompt,
      matchedDomains: (result.receipt?.matchedDomains || []).map((domain) => domain.id),
      routes: (result.routes || []).map((route) => ({
        id: route.id,
        domain: route.domain,
        target: route.target,
        invocationPolicy: route.invocationPolicy,
        actions: (route.activationContract?.requiredActions || []).map((item) => item.id),
        evidence: (route.activationContract?.requiredEvidence || []).map((item) => item.id),
        protectedAction: route.protectedAction ? {
          requiresExplicitAuthority: route.protectedAction.requiresExplicitAuthority === true,
          sideEffects: route.protectedAction.sideEffects || '',
        } : null,
      })),
    };
  }
  return receipts;
}


export function deriveDevrulesFacts(root, content, release) {
  const enforcement = auditEnforcementTruth({ root });
  const benchmark = readOptionalJson(root, 'docs/goal-long-horizon-benchmark-results.json');
  const releaseSmoke = readOptionalJson(root, 'registry/release-smoke.json');
  const cli = deriveCliGroups(root);
  const modules = deriveModules(root);
  const domains = deriveDomains(root);
  const hosts = deriveHosts();
  const selftestCount = countSelftests(root);
  const claimingByCompiled = Object.fromEntries(['compiled-enforce', 'compiled-observe', 'compiled-empty', 'text-only'].map((status) => [
    status,
    enforcement.documents.filter((document) => ['hard', 'gate'].includes(document.declared) && document.compiledStatus === status).length,
  ]));
  const goalBenchmark = benchmark ? (benchmark.systems || []).map((system) => ({
    name: system.name,
    measurement: system.measurement,
    decisions: system.decisions,
    taskSuccessRate: system.taskSuccessRate,
    falseCompleteRate: system.falseCompleteRate,
    falseRejectRate: system.falseRejectRate,
  })) : null;
  const integrated = hosts.filter((host) => host.adapterStatus === 'integrated').length;
  const groups = (content?.groups || []).filter((group) => (group.modules || []).length).length;
  const nodes = domains.reduce((sum, domain) => sum + domain.nodeCount, 0);
  const v2 = (goalBenchmark || []).find((system) => system.name === 'devrules-goal-v2');
  const v1 = (goalBenchmark || []).find((system) => system.name === 'devrules-goal-v1');
  const safeguard = modules.find((module) => module.id === 'safeguard');
  return {
    adapter: 'devrules-source',
    spine: parseRuntimeSpine(readText(root, 'system-map.md')),
    domains,
    domainUnit: '条路由',
    modules,
    componentSource: '数据来自各模块清单声明的依赖',
    hosts,
    guardHosts: safeguard?.hosts || [],
    cliGroups: cli.groups,
    governance: countGovernance(root),
    selftestCount,
    releaseSmoke: releaseSmoke?.tests || [],
    enforcement: {
      total: enforcement.summary.total,
      machineClaiming: enforcement.summary.machineClaiming,
      gaps: enforcement.summary.gaps,
      byCompiled: enforcement.summary.byCompiled,
      claimingByCompiled,
    },
    goalBenchmark,
    northStars: UNMEASURABLE_NORTH_STARS.map(({ id, definition, reason, requiredInstrumentation }) => ({ id, definition, reason, requiredInstrumentation })),
    demoRoutes: deriveDemoRoutes(root, content?.scenario?.steps),
    stats: [
      [String(release.releaseCount), '个已发布版本', `${release.firstReleaseDate} 起`, 'violet'],
      [String(modules.length), '个能力模块', `分属 ${groups} 个能力组`, 'coral'],
      [String(domains.length), '个任务领域', `${nodes} 条路由`, 'teal'],
      [String(integrated), '个 AI 工具深度接入', `共登记 ${hosts.length} 个`, 'sky'],
      [String(selftestCount), '个自动化自测', '改动与发布前运行', 'amber'],
    ],
    tiles: [
      [`${claimingByCompiled['compiled-enforce']}/${enforcement.summary.machineClaiming}`, '硬性规则由程序强制', `其余 ${claimingByCompiled['text-only']} 份靠提示文字`, 'coral'],
      ...(v2 ? [[`${Math.round(v2.taskSuccessRate * v2.decisions)}/${v2.decisions}`, '完成判定基准', v1 ? `旧规则 ${Math.round(v1.taskSuccessRate * v1.decisions)}/${v1.decisions}` : '', 'green']] : []),
    ],
    sources: [
      ['系统名称、版本号、修订号', 'template.json'],
      ['发布日期、发布总数、近期变化', 'CHANGELOG.md'],
      ['流程图节点核对（运行主干）', 'system-map.md 第 4 节'],
      ['能力模块、模块依赖与接入工具', 'modules/*/module.json'],
      ['任务领域与路由节点数', 'routing/domains/*.json'],
      ['AI 工具接入时刻', 'hooks/host-capability-registry.mjs、modules/safeguard/module.json'],
      ['演示中的路由回执', 'routing/（生成时实时计算）'],
      ['规则强制力统计', 'scripts/devrules-lib/enforcement-truth.mjs'],
      ['长目标完成判定基准', 'docs/goal-long-horizon-benchmark-results.json'],
      ['无法测量的核心指标', 'scripts/devrules-lib/automation-metrics.mjs'],
      ['自测脚本数、发布冒烟清单', 'scripts/、registry/release-smoke.json'],
      ['规则 / 流程数量与成熟度', 'rules/、workflows/ 的 frontmatter'],
    ],
  };
}

function coverageIssues(label, expectedIds, authored, issues) {
  const expected = new Set(expectedIds);
  const actual = new Set(Object.keys(authored || {}));
  for (const id of expected) {
    if (!actual.has(id)) issues.push(`${label} "${id}" exists in the repository but has no plain-language entry in the showcase content`);
    else if (typeof authored[id] !== 'string' || authored[id].trim().length < 2) issues.push(`${label} "${id}" needs a non-empty plain-language entry`);
  }
  for (const id of actual) {
    if (!expected.has(id)) issues.push(`${label} "${id}" is described in the showcase content but no longer exists in the repository`);
  }
}

// Narrative coverage that only the devrules source can verify.
export function validateDevrulesContent(content, facts, issues) {
  const moduleIds = facts.modules.map((module) => module.id);
  const domainIds = facts.domains.map((domain) => domain.id);
  coverageIssues('module', moduleIds, content?.modules, issues);
  coverageIssues('module display name', moduleIds, content?.moduleNames, issues);
  coverageIssues('module example', moduleIds, content?.moduleExamples, issues);
  coverageIssues('routing domain', domainIds, content?.domains, issues);
  coverageIssues('routing domain display name', domainIds, content?.domainNames, issues);
  coverageIssues('routing domain example', domainIds, content?.domainExamples, issues);
  coverageIssues('host adapter', facts.hosts.map((host) => host.id), content?.hosts, issues);
  const events = new Set(facts.hosts.flatMap((host) => host.events));
  for (const step of content?.scenario?.steps || []) {
    if (step.event && !events.has(step.event)) issues.push(`scenario step "${step.id}" event "${step.event}" is not declared by any host in hooks/host-capability-registry.mjs`);
  }
  const notes = content?.scenario?.routeNotes || {};
  for (const [stepId, receipt] of Object.entries(facts.demoRoutes)) {
    if (!receipt.routes.length) issues.push(`scenario step "${stepId}" routePrompt no longer selects any route`);
    for (const route of receipt.routes) {
      for (const key of [route.id, ...route.actions, ...route.evidence]) {
        if (!notes[key]) issues.push(`scenario routeNotes lacks a plain-language note for "${key}" (selected by step "${stepId}")`);
        if (!content?.scenario?.routeLabels?.[key]) issues.push(`scenario routeLabels lacks a display name for "${key}" (selected by step "${stepId}")`);
      }
    }
  }
}
