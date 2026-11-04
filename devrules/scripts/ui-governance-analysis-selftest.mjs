#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { analyzeAntiAiUi } from './devrules-lib/ui/anti-ai.mjs';
import { discoverUiProject, loadUiConfig } from './devrules-lib/ui/config.mjs';
import {
  evaluateUiGovernance,
  selectUiGovernancePolicy,
  UI_GOVERNANCE_POLICY_VERSION,
} from './devrules-lib/ui/governance.mjs';
import { projectPortfolioRecordFileId } from '../hooks/project-portfolio-core.mjs';

async function fixture(name, callback) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), name));
  try { await callback(root); } finally { await fs.rm(root, { recursive: true, force: true }); }
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function snapshot(sourceText = 'export const App = () => <main />;') {
  return {
    graph: {
      platforms: ['web'],
      summary: { surfaces: 1 },
      sourceDigest: `sha256:${'1'.repeat(64)}`,
      authority: {
        paths: ['docs/design-materials/system.md'],
        digest: `sha256:${'2'.repeat(64)}`,
      },
    },
    sourceFiles: [{
      path: 'src/App.tsx',
      text: sourceText,
      surfaceId: 'surface.screen.app',
    }],
  };
}

async function gitIdentity(root, owner = 'biggameking', repo = 'sample-product') {
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await fs.writeFile(path.join(root, '.git', 'config'), `[remote "origin"]\n\turl = https://github.com/${owner}/${repo}.git\n`);
}

async function writeGitConfig(root, content) {
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await fs.writeFile(path.join(root, '.git', 'config'), content);
}

async function writePortfolio(sourceRoot, repoPath, maintenanceStatus = 'maintained') {
  const observedAt = '2026-08-26T08:00:00.000Z';
  const device = {
    schemaVersion: 1,
    status: 'active',
    recordType: 'device-profile',
    recordId: 'device-a',
    updatedAt: observedAt,
    deviceProfile: {
      deviceId: 'device-a',
      displayName: 'Device A',
      aliases: [],
      runtimeDeviceIds: [],
    },
  };
  const project = {
    schemaVersion: 1,
    status: 'active',
    recordType: 'project',
    recordId: 'sample-product',
    updatedAt: observedAt,
    project: {
      projectId: 'sample-product',
      displayName: 'sample-product',
      aliases: [],
      maintenanceStatus,
      activeDeviceId: 'device-a',
      assignedDeviceId: 'device-a',
      repositoryNames: ['sample-product'],
      locations: [{
        deviceId: 'device-a',
        path: repoPath,
        status: 'active',
        directoryName: 'sample-product',
        repositoryName: 'sample-product',
        repositoryOwner: 'biggameking',
        provider: 'github',
      }],
      overviewDocuments: [],
      provenance: 'selftest',
    },
  };
  const registry = path.join(sourceRoot, 'registry');
  await writeJson(
    path.join(registry, 'device-profile-records', `${projectPortfolioRecordFileId(device.recordId)}.json`),
    device,
  );
  await writeJson(
    path.join(registry, 'project-records', `${projectPortfolioRecordFileId(project.recordId)}.json`),
    project,
  );
  await fs.mkdir(path.join(registry, 'project-event-records'), { recursive: true });
}

async function withPortfolio(sourceRoot, callback) {
  const previous = process.env.DEVRULES_SOURCE_ROOT;
  process.env.DEVRULES_SOURCE_ROOT = sourceRoot;
  try {
    return await callback();
  } finally {
    if (previous == null) delete process.env.DEVRULES_SOURCE_ROOT;
    else process.env.DEVRULES_SOURCE_ROOT = previous;
  }
}

await fixture('ui-governance-owner-', async (root) => {
  await gitIdentity(root);
  const portfolioRoot = path.join(root, 'portfolio');
  await writePortfolio(portfolioRoot, root);
  await withPortfolio(portfolioRoot, async () => {
    const selected = await selectUiGovernancePolicy(root, {
      uiGovernance: { ownerAccounts: ['biggameking'] },
    }, { platforms: ['web'] });
    assert.equal(selected.policy, 'personal_portfolio_mandatory');
    assert.equal(selected.portfolioStatus, 'maintained');
    assert.equal(selected.repository.canonical, 'github:biggameking/sample-product');

  const disabled = await evaluateUiGovernance(root, snapshot(), {
    enabled: false,
    projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
  });
  assert.equal(disabled.policy, 'personal_portfolio_mandatory');
  assert.equal(disabled.health, 'un-enrolled');
  assert(disabled.findings.some(({ code }) => code === 'ui-governance-un-enrolled'));

  const missing = await evaluateUiGovernance(root, snapshot(), {
    enabled: true,
    projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
  });
  assert.equal(missing.health, 'baseline-required');

  const contractPath = path.join(root, 'docs/design-materials/ui-governance.json');
  await fs.mkdir(path.dirname(contractPath), { recursive: true });
  await fs.writeFile(contractPath, `${JSON.stringify({
    schemaVersion: 1,
    policyVersion: UI_GOVERNANCE_POLICY_VERSION,
    status: 'accepted',
    repository: { owner: 'biggameking', name: 'sample-product' },
    designSystemMode: 'project_native',
    authority: { paths: ['docs/design-materials/system.md'], digest: `sha256:${'2'.repeat(64)}` },
    coverage: {
      mode: 'affected-ready',
      surfaceIds: ['surface.screen.app'],
      categories: Object.fromEntries([
        'product-and-content-hierarchy',
        'visual-foundations-and-semantic-tokens',
        'component-pattern-owners-and-states',
        'responsive-platform-and-localization',
        'accessibility-motion-and-performance',
        'enforcement-exceptions-migrations-and-evidence',
      ].map((key) => [key, 'complete'])),
    },
    componentOwners: [{
      id: 'button.primary',
      source: 'src/components/Button.tsx',
      purpose: 'Advance the current primary task.',
      states: ['default', 'focus', 'disabled', 'loading'],
    }],
    antiAi: { mode: 'strict', exceptions: [] },
  }, null, 2)}\n`);
  const current = await evaluateUiGovernance(root, snapshot(), {
    enabled: true,
    projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'], antiAiMode: 'strict' } },
  });
  assert.equal(current.health, 'current', JSON.stringify(current.findings));

  const validExemption = await selectUiGovernancePolicy(root, {
    uiGovernance: {
      ownerAccounts: ['biggameking'],
      exemption: {
        status: 'bounded-experiment',
        owner: 'design-review',
        reason: 'Temporary migration experiment.',
        scope: 'settings-surface',
        reviewAfter: '2027-02-26',
        rollbackCondition: 'Re-enable mandatory governance when the experiment ends.',
      },
    },
  }, { platforms: ['web'] });
  assert.equal(validExemption.mandatory, false);
  assert.equal(validExemption.exemption.rollbackCondition, 'Re-enable mandatory governance when the experiment ends.');
  for (const exemption of [
    {
      status: 'bounded-experiment', owner: 'design-review', reason: 'Missing rollback.',
      scope: 'settings-surface', reviewAfter: '2027-02-26',
    },
    {
      status: 'bounded-experiment', owner: 'design-review', reason: 'Bad date.',
      scope: 'settings-surface', reviewAfter: 'y', rollbackCondition: 'Restore the mandatory policy.',
    },
    {
      status: 'bounded-experiment', owner: 'design-review', reason: 'Expired.',
      scope: 'settings-surface', reviewAfter: '2020-01-01', rollbackCondition: 'Restore the mandatory policy.',
    },
  ]) {
    const invalidExemption = await selectUiGovernancePolicy(root, {
      uiGovernance: { ownerAccounts: ['biggameking'], exemption },
    }, { platforms: ['web'] });
    assert.equal(invalidExemption.exemption, null);
    assert.equal(invalidExemption.mandatory, true);
  }
  });
});

await fixture('ui-governance-portfolio-status-', async (root) => {
  await gitIdentity(root);
  const portfolioRoot = path.join(root, 'portfolio');
  await writePortfolio(portfolioRoot, root);
  await withPortfolio(portfolioRoot, async () => {
    for (const status of ['paused', 'archived', 'excluded']) {
      await writePortfolio(portfolioRoot, root, status);
      const selected = await selectUiGovernancePolicy(root, {
        uiGovernance: { ownerAccounts: ['biggameking'] },
      }, { platforms: ['web'] });
      assert.equal(selected.portfolioStatus, status);
      assert.equal(selected.mandatory, false);
      assert.equal(selected.unresolved, false);
      assert.equal(selected.policy, 'project_native');
      const analyzed = analyzeAntiAiUi(snapshot('export const App = () => <main className="hero bg-[linear-gradient(90deg,#2563eb,#a855f7)]" />;'), {
        governancePolicy: selected,
        projectConfig: { uiGovernance: { antiAiMode: 'strict' } },
      });
      assert.equal(analyzed.mode, 'guidance', `${status} projects must not inherit mandatory anti-AI enforcement`);
    }
    await writePortfolio(portfolioRoot, root, 'maintained');
    await fs.rm(path.join(portfolioRoot, 'registry', 'project-records', `${projectPortfolioRecordFileId('sample-product')}.json`));
    const unresolved = await evaluateUiGovernance(root, snapshot(), {
      enabled: false,
      projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
    });
    assert.equal(unresolved.health, 'portfolio-unresolved');
    assert(unresolved.findings.some(({ code }) => code === 'ui-governance-portfolio-unresolved'));
  });
});

await fixture('ui-governance-origin-selection-', async (root) => {
  const portfolioRoot = path.join(root, 'portfolio');
  await writePortfolio(portfolioRoot, root);
  await withPortfolio(portfolioRoot, async () => {
    for (const config of [
      '[remote "upstream"]\n\turl = https://github.com/other-owner/upstream.git\n[remote "origin"]\n\turl = https://github.com/biggameking/sample-product.git\n',
      '[remote "origin"]\n\turl = https://github.com/biggameking/sample-product.git\n[remote "upstream"]\n\turl = https://github.com/other-owner/upstream.git\n',
    ]) {
      await writeGitConfig(root, config);
      const selected = await selectUiGovernancePolicy(root, {
        uiGovernance: { ownerAccounts: ['biggameking'] },
      }, { platforms: ['web'] });
      assert.equal(selected.repository.originStatus, 'ok');
      assert.equal(selected.repository.canonical, 'github:biggameking/sample-product');
      assert.equal(selected.mandatory, true);
      assert.equal(selected.unresolved, false);
    }

    for (const config of [
      '[remote "upstream"]\n\turl = https://github.com/biggameking/sample-product.git\n',
      '[remote "origin"]\n\turl = https://github.com/biggameking/sample-product.git\n\turl = https://github.com/biggameking/sample-product-mirror.git\n',
      '[remote "origin"]\n\turl = ::::\n',
      '',
      '[remote "origin"]\n\turl = https://github.com/another-owner/sample-product.git\n',
      '[remote "origin"]\n\turl = https://github.com/biggameking\n',
      '[remote "origin"]\n\turl = https://github.com/biggameking/other.git\n',
    ]) {
      await writeGitConfig(root, config);
      const selected = await selectUiGovernancePolicy(root, {
        uiGovernance: { ownerAccounts: ['biggameking'] },
      }, { platforms: ['web'] });
      assert.equal(selected.ownerMatch, config.includes('/other.git'));
      assert.equal(selected.canonicalIdentityMatch, false);
      assert.equal(selected.mandatory, false);
      assert.equal(selected.unresolved, true);
      assert.equal(selected.unresolvedReason, 'exact-maintained-project-identity-untrusted');
    }
  });
});

await fixture('ui-governance-custom-probes-', async (root) => {
  await writeGitConfig(root, '[remote "origin"]\n\turl = https://github.com/biggameking/sample-product.git\n');
  await fs.mkdir(path.join(root, 'ui'), { recursive: true });
  await fs.writeFile(path.join(root, 'ui', 'App.uix'), 'export const App = () => <main />;\n');
  const portfolioRoot = path.join(root, 'portfolio');
  await writePortfolio(portfolioRoot, root);
  await writeJson(path.join(root, 'devrules', 'config.json'), {
    schemaVersion: 1,
    ui: {
      enabled: false,
      sourceGlobs: ['ui/**/*.uix'],
      sourceExtensions: ['uix'],
    },
    uiGovernance: { ownerAccounts: ['biggameking'] },
  });
  await withPortfolio(portfolioRoot, async () => {
    const config = await loadUiConfig(root);
    assert.equal(config.governancePolicy.uiObserved, true);
    assert.equal(config.governancePolicy.mandatory, true);
    const discovery = await discoverUiProject(root, config);
    assert.equal(discovery.observedFileCount > 0, true);
    assert.equal(discovery.customScopeObserved, true);
  });
});

await fixture('ui-governance-identity-redaction-', async (root) => {
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await fs.writeFile(
    path.join(root, '.git', 'config'),
    '[remote "origin"]\n\turl = https://build-user:super-secret@github.com/biggameking/sample-product.git\n',
  );
  const portfolioRoot = path.join(root, 'portfolio');
  await writePortfolio(portfolioRoot, root);
  await withPortfolio(portfolioRoot, async () => {
    const result = await evaluateUiGovernance(root, snapshot(), {
      enabled: false,
      projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
    });
    assert.equal(result.repository.canonical, 'github:biggameking/sample-product');
    assert.equal(result.repository.remote, undefined);
    assert.doesNotMatch(JSON.stringify(result), /super-secret/);
  });
});

await fixture('ui-governance-third-party-', async (root) => {
  await gitIdentity(root, 'another-owner', 'product');
  const result = await evaluateUiGovernance(root, snapshot(), {
    enabled: false,
    projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
  });
  assert.equal(result.policy, 'project_native');
  assert.equal(result.health, 'project-native');
  assert.equal(result.mandatory, false);
});

await fixture('ui-governance-control-plane-', async (root) => {
  await gitIdentity(root, 'biggameking', 'devrules');
  await fs.writeFile(path.join(root, 'template.json'), JSON.stringify({ templateId: 'devrules', sourceRepository: 'x' }));
  const result = await evaluateUiGovernance(root, snapshot(), {
    enabled: false,
    projectConfig: { uiGovernance: { ownerAccounts: ['biggameking'] } },
  });
  assert.equal(result.health, 'exempt');
  assert.equal(result.mandatory, false);
});

const aiSource = `
export function Landing() {
  return <main className="hero bg-[linear-gradient(90deg,#2563eb,#a855f7)]">
    <Card><Panel><Surface><h1>Supercharge everything you need</h1>
      <button className="primary">Primary action</button>
      <button className="secondary">Secondary action</button>
      <div className="feature-grid"><Card>84%</Card><Card>96%</Card><Card>18+</Card></div>
    </Surface></Panel></Card>
  </main>;
}`;
const strict = analyzeAntiAiUi(snapshot(aiSource), {
  projectConfig: { uiGovernance: { enforcement: 'personal_portfolio_mandatory', antiAiMode: 'strict' } },
});
assert(strict.findings.some(({ rule, level }) => rule === 'ai-blue-purple-gradient' && level === 'blocker'));
assert(strict.findings.some(({ rule }) => rule === 'false-containment-nesting'));
assert(strict.findings.some(({ rule }) => rule === 'generic-saas-page-fingerprint'));
assert(strict.findings.some(({ rule }) => rule === 'generic-ai-interface-copy'));

const domainBoxSource = `
struct BoxHistoryView {
  let box: BoxSummary
  var id: String { box.id }
  var title: String { box.title }
  var subtitle: String { box.subtitle }
  var participants: [Participant] { box.participants }
  var sessions: [Session] { box.sessions }
  var items: [HistoryItem] { box.items }
  var isArchived: Bool { box.isArchived }
  var ownerName: String { box.ownerName }
  var lastPlayedAt: Date { box.lastPlayedAt }
  var iconName: String { box.iconName }
  var sortOrder: Int { box.sortOrder }
  var historyKey: String { "records.box.history" }
  var summaryKey: String { "records.box.summary" }
  var participantKey: String { "records.box.participant" }
  var accessibilityID: String { "records.box.history.\\(box.id)" }
}`;
const domainBoxAnalysis = analyzeAntiAiUi(snapshot(domainBoxSource), {
  projectConfig: { uiGovernance: { antiAiMode: 'strict' } },
});
assert(!domainBoxAnalysis.findings.some(({ rule }) => rule === 'container-chrome-saturation'),
  'business entity names and localization/accessibility keys containing “box” are not visual chrome');

const denseChromeSource = `
<main>
${Array.from({ length: 4 }, () => '<div className="card panel surface tile rounded shadow"></div>').join('\n')}
</main>`;
const denseChromeAnalysis = analyzeAntiAiUi(snapshot(denseChromeSource), {
  projectConfig: { uiGovernance: { antiAiMode: 'strict' } },
});
assert(denseChromeAnalysis.findings.some(({ rule, level }) => rule === 'container-chrome-saturation' && level === 'blocker'),
  'the detector continues to flag repeated, real container chrome');

const excepted = analyzeAntiAiUi(snapshot(aiSource), {
  projectConfig: {
    uiGovernance: {
      antiAiMode: 'strict',
      antiAiExceptions: [{
        rule: 'ai-blue-purple-gradient',
        path: 'src/App.tsx',
        owner: 'brand-system',
        reason: 'Approved fixed brand spectrum.',
        reviewAfter: '2027-02-26',
      }],
    },
  },
});
assert(excepted.findings.some(({ rule, level, exception }) => rule === 'ai-blue-purple-gradient' && level === 'guidance' && exception));

for (const exception of [
  {
    rule: 'ai-blue-purple-gradient', path: 'src/App.tsx', owner: 'brand-system',
    reason: 'Bad date format.', reviewAfter: 'y',
  },
  {
    rule: 'ai-blue-purple-gradient', path: 'src/App.tsx', owner: 'brand-system',
    reason: 'Expired exception.', reviewAfter: '2020-01-01',
  },
  {
    rule: 'ai-blue-purple-gradient', path: '../outside', owner: 'brand-system',
    reason: 'Escapes repository.', reviewAfter: '2027-02-26',
  },
  {
    rule: 'unknown-rule', path: 'src/App.tsx', owner: 'brand-system',
    reason: 'Unknown rule.', reviewAfter: '2027-02-26',
  },
]) {
  const invalid = analyzeAntiAiUi(snapshot(aiSource), {
    projectConfig: { uiGovernance: { antiAiMode: 'strict', antiAiExceptions: [exception] } },
  });
  assert(invalid.findings.some(({ rule, level }) => rule === 'ai-blue-purple-gradient' && level === 'blocker'));
}
const directoryException = analyzeAntiAiUi(snapshot(aiSource), {
  projectConfig: {
    uiGovernance: {
      antiAiMode: 'strict',
      antiAiExceptions: [{
        rule: 'ai-blue-purple-gradient',
        scope: 'src',
        owner: 'brand-system',
        reason: 'Approved fixed brand spectrum for the source directory.',
        reviewAfter: '2027-02-26',
      }],
    },
  },
});
assert(directoryException.findings.some(({ rule, level, exception }) => (
  rule === 'ai-blue-purple-gradient' && level === 'guidance' && exception?.path === 'src'
)));

console.log('ui governance analysis selftest: PASS');
