#!/usr/bin/env node
// Fixture proof for the project showcase generator and its staleness gate.
// Part 1 (devrules-source adapter): a release bump, a version-only review, a
// new module, a changed repository fact and a hand-edited page must each be
// reported, and a proper review plus rebuild must make the page current.
// Part 2 (generic adapter): versioned and unversioned repositories, the CLI
// contract, scaffolding, and gating only for versioned repositories.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hostCapabilityRegistry } from '../hooks/host-capability-registry.mjs';
import {
  applyProjectShowcase as applySystemShowcase,
  buildProjectShowcase as buildSystemShowcase,
  initProjectShowcase,
  inspectProjectShowcase as inspectSystemShowcase,
  projectShowcaseReleaseIssues as systemShowcaseReleaseIssues,
  scanPublicSafety,
} from './devrules-lib/project-showcase/core.mjs';
import { runProjectShowcaseCli } from './devrules-lib/project-showcase/command.mjs';
import { parseChangelog } from './devrules-lib/project-showcase/facts-generic.mjs';
import { genericShowcaseContent } from './project-showcase-test-support.mjs';

const CONTENT_PATH = 'docs/system-showcase/content.json';
const OUTPUT_PATH = 'docs/system-showcase/index.html';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'system-showcase-'));
const write = (relPath, value) => {
  const file = path.join(root, relPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
};
const read = (relPath) => fs.readFileSync(path.join(root, relPath), 'utf8');
const content = () => JSON.parse(read(CONTENT_PATH));
const options = { identifiers: [] };

const changelog = (versions) => `# Changelog\n\n${versions.map(([version, date, point]) => `## [${version}] - ${date}\n\n- **${point}.** Detail.\n`).join('\n')}`;

try {
  write('template.json', { schemaVersion: 1, templateId: 'fixture/devrules', version: '1.1.0', revision: 2 });
  write('CHANGELOG.md', changelog([['1.1.0', '2026-01-02', 'Second release'], ['1.0.0', '2026-01-01', 'First release']]));
  write('system-map.md', [
    '# Map', '', '## 4. Runtime Spine', '',
    '| ID | Component | Trigger | Reads | Output / effect | Authority and propagation |',
    '| --- | --- | --- | --- | --- | --- |',
    '| `C00` | Host adapter | Session | Host | Context | Adapter only. |',
    '| `C01` | Entry | Every task | Request | Constraints | Hard entry. |',
    '', '## 5. Next', '',
  ].join('\n'));
  write('routing/root.json', { schemaVersion: 1, domains: [] });
  write('routing/domains/core.json', { id: 'core', description: 'Core work.', nodes: [{ id: 'n1' }, { id: 'n2' }] });
  write('modules/alpha/module.json', { id: 'alpha', revision: 1, archetypes: ['foundation'], owner: 'scripts', summary: 'Alpha.', requires: { modules: [] }, projections: {} });
  write('modules/beta/module.json', { id: 'beta', revision: 3, archetypes: ['capability'], owner: 'hooks', summary: 'Beta.', requires: { modules: ['alpha'] }, projections: { pi: { limitations: ['pi-only'] } } });
  write('scripts/devrules-lib/cli-help.mjs', 'export const help = `\n  devrules demo run --repo <dir>\n`;\n');
  write('scripts/demo-selftest.mjs', '');
  write('rules/one.md', '---\nenforcement: advisory\nmaturity: validated\n---\n# One\n');
  write('workflows/two.md', '---\nenforcement: advisory\n---\n# Two\n');
  write('docs/evidence.md', '# Evidence\n');
  write('docs/system-showcase/README.md', '# Showcase\n');

  const hosts = Object.fromEntries(Object.keys(hostCapabilityRegistry().hosts).map((id) => [id, `工具 ${id}`]));
  const item = (title) => ({ title, body: `${title}说明。`, evidence: 'docs/evidence.md' });
  write(CONTENT_PATH, {
    schemaVersion: 1,
    reviews: [{ version: '1.1.0', revision: 2, date: '2026-01-02', changelogDigest: parseChangelog(read('CHANGELOG.md'))[0].digest, summary: '首次建立夹具页面，复核全部叙述与状态。' }],
    hero: { description: 'd', tagline: '夹具系统', lede: '说明', basisNote: '', minute: [item('问题'), item('做法'), item('进度'), item('风险')] },
    scenario: {
      title: '场景', label: '演示案例', labelNote: '示例',
      lanes: [{ id: 'dev', label: '开发者' }, { id: 'tool', label: 'AI 工具' }, { id: 'hook', label: '钩子' }, { id: 'repo', label: '仓库' }],
      steps: [
        { id: 's1', from: 'dev', to: 'tool', label: '提出请求', note: '请求' },
        { id: 's2', from: 'tool', to: 'hook', event: 'onPrompt', label: '收到请求', note: '路由', owners: ['docs/evidence.md'] },
      ],
      routeNotes: {},
    },
    architecture: {
      title: '架构',
      scene: {
        width: 400, height: 200,
        groups: [{ id: 'g', label: '控制平面', x: 150, y: 10, w: 120, h: 180 }],
        nodes: [
          { id: 'tool', label: '工具', sub: '', kind: 'hosts', x: 10, y: 60, w: 100, h: 80, tone: 'tool', note: '工具说明' },
          { id: 'core', label: '核心', sub: '说明', x: 160, y: 60, w: 100, h: 60, tone: 'core', note: '核心说明', modules: ['beta'], owners: ['docs/evidence.md'] },
        ],
        edges: [{ id: 'e1', from: 'tool', to: 'core', label: '请求', points: [[110, 90], [160, 90]] }],
        steps: [{ title: '送达', text: '工具把请求交给核心', nodes: ['tool', 'core'], edges: ['e1'] }],
      },
    },
    workflow: { title: '流程', description: '图', nodes: [{ id: 'w', pos: [0, 0], label: '步骤', plain: '步骤说明', spine: ['C01'] }, { id: 'x', pos: [1, 0], label: '下一步', plain: '下一步说明', spine: ['C00'] }], edges: [['w', 'x']] },
    moduleNames: { alpha: '基础', beta: '能力' },
    moduleExamples: { alpha: '基础示例', beta: '能力示例' },
    domainExamples: { core: '“修复一个问题”' },
    domainNames: { core: '核心领域' },
    capabilityIntro: { title: '能力', body: '说明' },
    groups: [{ id: 'g1', title: '组一', plain: '组说明', modules: ['alpha', 'beta'] }],
    capabilities: [
      { id: 'c1', group: 'g1', status: 'implemented', title: '已实现能力', plain: '共 {{moduleCount}} 个模块', evidence: ['docs/evidence.md'], verify: 'node scripts/demo-selftest.mjs' },
      { id: 'c2', group: 'g1', status: 'planned', title: '计划能力', plain: '计划中', evidence: ['docs/evidence.md'] },
    ],
    investor: { title: '投资', intro: '介绍', changes: [item('变化')], scalability: [item('扩展')], risks: [item('风险')], unknowns: [{ title: '未知', body: '无数据' }] },
    snapshots: [],
    tech: { title: '技术', intro: 'i', spineIntro: 's', modulesIntro: 'm', hostsIntro: 'h', domainsIntro: 'd', interfacesIntro: 'c' },
    interfaces: [{ command: 'devrules demo run', plain: '演示命令', evidence: ['scripts/devrules-lib/cli-help.mjs'] }],
    quality: [item('质量')],
    technicalLimits: [item('限制')],
    extension: [{ title: '扩展', body: '说明', owners: ['docs/evidence.md'] }],
    modules: { alpha: '基础模块', beta: '能力模块' },
    domains: { core: '核心领域' },
    hosts,
    glossary: [{ term: '术语', plain: '解释' }],
    maintenance: { summary: '维护说明', steps: ['步骤一'] },
    sources: [{ section: '定位', source: [CONTENT_PATH], owner: '维护者' }],
  });

  // Absent showcase: release gates are not applicable.
  const absent = fs.mkdtempSync(path.join(os.tmpdir(), 'system-showcase-absent-'));
  assert.equal((await inspectSystemShowcase(absent)).status, 'absent');
  assert.deepEqual(await systemShowcaseReleaseIssues(absent), []);
  fs.rmSync(absent, { recursive: true, force: true });

  // Missing page is stale before the first build.
  let inspected = await inspectSystemShowcase(root, options);
  assert.equal(inspected.status, 'stale');
  assert.match(inspected.issues.join('\n'), /index\.html is missing/);

  // First build writes a page carrying version, derived facts and placeholders.
  const built = await applySystemShowcase(root, { ...options, now: new Date(2026, 0, 2) });
  assert.equal(built.status, 'pass', built.issues.join('\n'));
  assert.equal(built.written, true);
  let html = read(OUTPUT_PATH);
  assert.match(html, /devrules 系统全景 · v1\.1\.0/);
  assert.match(html, /content="2026-01-02"/);
  assert.match(html, /共 2 个模块/);
  assert.match(html, /data-group="g1"/);
  assert.match(html, /data-status="planned"/);
  assert.match(html, /第 1 步/);
  assert.match(html, /data-module-note="beta"[\s\S]*?能力示例/, 'module notes carry their example');
  assert.match(html, /data-domain="core"/);
  assert.doesNotMatch(html, /border-(?:left|top):\s*[3-9]px solid var\(--/, 'no coloured accent edges on cards');
  assert.match(html, /data-snode="core"/);
  assert.match(html, /data-scene-step="0"/);
  assert.doesNotMatch(html.replace(/<details class="fold appendix">[\s\S]*?<\/details>/, ''), /data-module="beta"|>beta</, 'module identifiers stay out of the reading surface');
  assert.match(html, /class="seq-row" data-step="1"/);
  assert.equal((await inspectSystemShowcase(root, options)).status, 'current');

  // Rebuilding unchanged inputs on a later day keeps the bytes and the date.
  const again = await applySystemShowcase(root, { ...options, now: new Date(2026, 5, 1) });
  assert.equal(again.written, false);
  assert.equal(read(OUTPUT_PATH), html);

  // A hand edit is detected.
  fs.writeFileSync(path.join(root, OUTPUT_PATH), html.replace('夹具系统', '更好的系统'));
  inspected = await inspectSystemShowcase(root, options);
  assert.equal(inspected.status, 'stale');
  assert.match(inspected.issues.join('\n'), /differs from the generator output/);
  fs.writeFileSync(path.join(root, OUTPUT_PATH), html);

  // A new release without a narrative review blocks the old page.
  write('template.json', { schemaVersion: 1, templateId: 'fixture/devrules', version: '1.2.0', revision: 3 });
  write('CHANGELOG.md', changelog([['1.2.0', '2026-02-01', 'Third release'], ['1.1.0', '2026-01-02', 'Second release'], ['1.0.0', '2026-01-01', 'First release']]));
  inspected = await inspectSystemShowcase(root, options);
  assert.equal(inspected.status, 'stale');
  assert.match(inspected.issues.join('\n'), /last reviewed for v1\.1\.0, but template\.json is v1\.2\.0/);
  assert.match((await systemShowcaseReleaseIssues(root)).join('\n'), /last reviewed for v1\.1\.0/);
  const refused = await applySystemShowcase(root, options);
  assert.equal(refused.written, false);
  assert.equal(read(OUTPUT_PATH), html, 'a failed build never overwrites the page');

  // Replacing only the version number is not a review.
  const versionOnly = content();
  versionOnly.reviews.unshift({ ...versionOnly.reviews[0], version: '1.2.0', revision: 3 });
  write(CONTENT_PATH, versionOnly);
  inspected = await inspectSystemShowcase(root, options);
  assert.match(inspected.issues.join('\n'), /changelogDigest must be/);

  // A real review bound to the new CHANGELOG entry, then a rebuild, is current.
  const reviewed = content();
  reviewed.reviews[0] = { version: '1.2.0', revision: 3, date: '2026-02-01', changelogDigest: parseChangelog(read('CHANGELOG.md'))[0].digest, summary: '对照 v1.2.0 条目复核：状态不变，更新近期变化。' };
  write(CONTENT_PATH, reviewed);
  const rebuilt = await applySystemShowcase(root, { ...options, now: new Date(2026, 1, 1) });
  assert.equal(rebuilt.status, 'pass', rebuilt.issues.join('\n'));
  html = read(OUTPUT_PATH);
  assert.match(html, /v1\.2\.0/);
  assert.match(html, /Third release/);
  assert.match(html, /content="2026-02-01"/);
  assert.equal((await inspectSystemShowcase(root, options)).status, 'current');

  // A new module must be described and grouped before the page can be current.
  write('modules/gamma/module.json', { id: 'gamma', revision: 1, archetypes: ['capability'], owner: 'scripts', summary: 'Gamma.', requires: { modules: ['beta'] }, projections: {} });
  inspected = await inspectSystemShowcase(root, options);
  assert.equal(inspected.status, 'stale');
  assert.match(inspected.issues.join('\n'), /module "gamma" exists in the repository but has no plain-language entry/);
  assert.match(inspected.issues.join('\n'), /module "gamma" is not assigned to any capability group/);
  const withGamma = content();
  withGamma.modules.gamma = '新增模块';
  withGamma.moduleNames.gamma = '新增模块';
  withGamma.moduleExamples.gamma = '新增模块示例';
  withGamma.groups[0].modules.push('gamma');
  write(CONTENT_PATH, withGamma);
  assert.equal((await applySystemShowcase(root, options)).status, 'pass');
  assert.match(read(OUTPUT_PATH), /新增模块/);

  // A changed repository fact with unchanged narrative still requires a rebuild.
  write('rules/three.md', '---\nenforcement: advisory\n---\n# Three\n');
  inspected = await inspectSystemShowcase(root, options);
  assert.equal(inspected.status, 'stale');
  assert.match(inspected.issues.join('\n'), /generated from different repository facts or content/);
  assert.equal((await applySystemShowcase(root, options)).status, 'pass');

  // Content validation rejects unverifiable or invented claims.
  const invalid = content();
  invalid.capabilities[0].evidence = ['docs/missing.md'];
  invalid.capabilities[1] = { ...invalid.capabilities[1], status: 'implemented' };
  invalid.capabilities.push({ id: 'c3', group: 'g1', status: 'amazing', title: 't', plain: '{{marketSize}}', evidence: ['docs/evidence.md'] });
  invalid.domains.retired = '旧领域';
  invalid.scenario.steps.push({ id: 'bad', from: 'dev', to: 'nowhere', event: 'onTeleport', label: 'x', note: 'x' });
  invalid.architecture.scene.nodes[1].modules.push('ghost');
  invalid.architecture.scene.steps.push({ title: 'x', text: 'x', nodes: ['missing'], edges: ['e9'] });
  delete invalid.moduleNames.alpha;
  delete invalid.moduleExamples.alpha;
  write(CONTENT_PATH, invalid);
  const rejected = (await buildSystemShowcase(root, options)).issues.join('\n');
  assert.match(rejected, /evidence path "docs\/missing\.md" does not exist/);
  assert.match(rejected, /capability "c2" is implemented and must name a verify command/);
  assert.match(rejected, /capability "c3" status must be one of/);
  assert.match(rejected, /unknown placeholder \{\{marketSize\}\}/);
  assert.match(rejected, /routing domain "retired" is described .* but no longer exists/);
  assert.match(rejected, /scenario step "bad" references an unknown lane/);
  assert.match(rejected, /event "onTeleport" is not declared by any host/);
  assert.match(rejected, /architecture node "core" references unknown module "ghost"/);
  assert.match(rejected, /architecture step 2 highlights unknown node "missing"/);
  assert.match(rejected, /architecture step 2 uses unknown edge "e9"/);
  assert.match(rejected, /module display name "alpha" exists in the repository but has no plain-language entry/);
  assert.match(rejected, /module example "alpha" exists in the repository but has no plain-language entry/);

  // Public-safety scan.
  assert.deepEqual(scanPublicSafety('<p>普通文本 v1.2.0 <code>scripts/x.mjs</code></p>', ['Secretproj']), []);
  const fakeToken = ['ghp', 'a'.repeat(24)].join('_');
  const unsafe = scanPublicSafety(`<p>/Users/alice x@example.com ${fakeToken} github.com/org/repo 192.168.1.2 Secretproj</p>`, ['Secretproj']);
  for (const label of ['home-directory path', 'email address', 'credential-shaped token', 'repository URL', 'private network address', 'registered private identifier']) {
    assert.ok(unsafe.some((finding) => finding.startsWith(label) || finding.includes(label)), `expected ${label} in ${unsafe.join('; ')}`);
  }
  const leaked = await buildSystemShowcase(root, { identifiers: ['夹具系统'], renderInvalid: true });
  assert.ok(leaked.issues.some((issue) => issue.includes('registered private identifier')));

  // ---------------------------------------------------------------------
  // Part 2: generic repositories.
  const generic = fs.mkdtempSync(path.join(os.tmpdir(), 'project-showcase-generic-'));
  const gwrite = (relPath, value) => {
    const file = path.join(generic, relPath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
  };
  const noIds = { identifiers: [] };
  try {
    gwrite('package.json', { name: 'fixture-app', version: '1.0.0' });
    gwrite('CHANGELOG.md', '# Changelog\n\n## [1.0.0] - 2026-01-02\n\n- **First release.** Details.\n');
    gwrite('src/index.js', 'export const x = 1;\n');
    gwrite('test/index.test.js', 'import "../src/index.js";\n');

    // Scaffold never overwrites and fails validation until authored.
    assert.deepEqual(initProjectShowcase(generic).planned, ['docs/showcase/content.json', 'docs/showcase/README.md']);
    assert.equal(fs.existsSync(path.join(generic, 'docs/showcase/content.json')), false, 'init is dry-run by default');
    initProjectShowcase(generic, { apply: true });
    const scaffolded = await buildSystemShowcase(generic, noIds);
    assert.equal(scaffolded.status, 'fail');
    assert.match(scaffolded.issues.join('\n'), /hero\.tagline is required/);
    assert.match(scaffolded.issues.join('\n'), /narrative was last reviewed for vnone, but package\.json is v1\.0\.0/);
    assert.deepEqual(initProjectShowcase(generic).planned, [], 'a second init plans nothing');

    // Authored narrative for v1.0.0 builds; the page is generic.
    const digest100 = parseChangelog(fs.readFileSync(path.join(generic, 'CHANGELOG.md'), 'utf8'))[0].digest;
    gwrite('docs/showcase/content.json', genericShowcaseContent({ version: '1.0.0', changelogDigest: digest100 }));
    const gbuilt = await applySystemShowcase(generic, noIds);
    assert.equal(gbuilt.status, 'pass', gbuilt.issues.join('\n'));
    assert.equal(gbuilt.facts.adapter, 'generic');
    assert.equal(gbuilt.facts.release.mode, 'versioned');
    assert.equal(gbuilt.facts.release.versionSource, 'package.json');
    const ghtml = fs.readFileSync(path.join(generic, 'docs/showcase/index.html'), 'utf8');
    assert.match(ghtml, /fixture-app 系统全景 · v1\.0\.0/);
    assert.match(ghtml, /data-group="main"/);
    assert.match(ghtml, /个核心模块/);
    assert.doesNotMatch(ghtml, /各工具在哪些时刻让 devrules 介入/, 'devrules-only sections stay out of generic pages');
    assert.equal((await inspectSystemShowcase(generic, noIds)).status, 'current');

    // A release bump without a review is stale and gated; with --version too.
    gwrite('package.json', { name: 'fixture-app', version: '1.1.0' });
    gwrite('CHANGELOG.md', '# Changelog\n\n## [1.1.0] - 2026-02-01\n\n- **Second release.** Details.\n\n## [1.0.0] - 2026-01-02\n\n- **First release.** Details.\n');
    const gstale = await inspectSystemShowcase(generic, noIds);
    assert.equal(gstale.status, 'stale');
    assert.match(gstale.issues.join('\n'), /last reviewed for v1\.0\.0, but package\.json is v1\.1\.0/);
    assert.ok((await systemShowcaseReleaseIssues(generic, { ...noIds, expectedVersion: '1.1.0' })).length > 0);
    let out = '';
    const cli = await runProjectShowcaseCli(['check', '--repo', generic, '--json'], { stdout: (text) => { out += text; } });
    assert.equal(cli.exitCode, 1, 'CLI check exits 1 for a stale versioned page');
    const parsed = JSON.parse(out);
    assert.equal(parsed.run, 'read-only');
    assert.equal(parsed.mode, 'versioned');

    // Reviewing for v1.1.0 and rebuilding makes it current; a mismatching
    // expected version is still reported.
    const digest110 = parseChangelog(fs.readFileSync(path.join(generic, 'CHANGELOG.md'), 'utf8'))[0].digest;
    gwrite('docs/showcase/content.json', genericShowcaseContent({ version: '1.1.0', changelogDigest: digest110 }));
    assert.equal((await applySystemShowcase(generic, noIds)).status, 'pass');
    assert.equal((await inspectSystemShowcase(generic, noIds)).status, 'current');
    assert.deepEqual(await systemShowcaseReleaseIssues(generic, { ...noIds, expectedVersion: '1.1.0' }), []);
    assert.match((await systemShowcaseReleaseIssues(generic, { ...noIds, expectedVersion: '1.2.0' })).join('\n'), /release being published is v1\.2\.0/);

    // Components are validated like modules: evidence and dependencies must be real.
    const badComponents = genericShowcaseContent({ version: '1.1.0', changelogDigest: digest110 });
    badComponents.components[1].requires = ['ghost'];
    badComponents.components[0].evidence = ['src/missing.js'];
    badComponents.investor.metrics = [{ value: '10x', label: '效率提升' }];
    gwrite('docs/showcase/content.json', badComponents);
    const rejectedGeneric = (await buildSystemShowcase(generic, noIds)).issues.join('\n');
    assert.match(rejectedGeneric, /component "api" requires unknown component "ghost"/);
    assert.match(rejectedGeneric, /evidence path "src\/missing\.js" does not exist/);
    assert.match(rejectedGeneric, /investor metric "效率提升" needs a source path/);
  } finally {
    fs.rmSync(generic, { recursive: true, force: true });
  }

  // Unversioned repositories generate on demand and are never gated.
  const loose = fs.mkdtempSync(path.join(os.tmpdir(), 'project-showcase-loose-'));
  try {
    fs.mkdirSync(path.join(loose, 'src'), { recursive: true });
    fs.writeFileSync(path.join(loose, 'src/main.py'), 'print(1)\n');
    fs.writeFileSync(path.join(loose, 'README.md'), '# Loose\n');
    fs.mkdirSync(path.join(loose, 'docs/showcase'), { recursive: true });
    fs.writeFileSync(path.join(loose, 'docs/showcase/content.json'), `${JSON.stringify(genericShowcaseContent({ evidence: 'README.md' }), null, 2)}\n`);
    const loosely = await applySystemShowcase(loose, noIds);
    assert.equal(loosely.status, 'pass', loosely.issues.join('\n'));
    assert.equal(loosely.facts.release.mode, 'unversioned');
    const lhtml = fs.readFileSync(path.join(loose, 'docs/showcase/index.html'), 'utf8');
    assert.match(lhtml, /未发版仓库 · 按需生成/);
    fs.writeFileSync(path.join(loose, 'src/extra.py'), 'print(2)\n');
    const drift = await inspectSystemShowcase(loose, noIds);
    assert.equal(drift.status, 'stale', 'drift is still reported');
    assert.deepEqual(await systemShowcaseReleaseIssues(loose, noIds), [], 'but an unversioned page never gates');
    let lout = '';
    const lcli = await runProjectShowcaseCli(['check', '--repo', loose], { stdout: (text) => { lout += text; } });
    assert.equal(lcli.exitCode, 0);
    assert.match(lout, /stale \(unversioned\)/);
  } finally {
    fs.rmSync(loose, { recursive: true, force: true });
  }

  console.log('project-showcase selftest: pass');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
