// Synthetic provider-account mapping, privacy and maintenance-queue integration.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectProjectRegistration, listProjectPendingDecisions, loadProjectPortfolioSync, projectPortfolioPromptContext } from '../hooks/project-portfolio-core.mjs';
import { inspectProjectServiceUsage } from './devrules-lib/project-service-usage.mjs';
import { run, writeJson } from './project-portfolio-test-support.mjs';

export async function verifyPortfolioServices({ root, sourceRoot, gammaRepo, decisionDirectory }) {
  let portfolio;
  await fs.mkdir(path.join(gammaRepo, 'supabase'), { recursive: true });
  await fs.writeFile(path.join(gammaRepo, 'supabase', 'config.toml'), 'project_id = "safe-placeholder"\n');
  await writeJson(path.join(gammaRepo, 'package.json'), {
    name: 'gamma-api',
    dependencies: { '@supabase/supabase-js': '^2.0.0' },
  });
  await fs.writeFile(path.join(gammaRepo, '.env.example'), 'SUPABASE_URL=https://example.invalid\nSUPABASE_SERVICE_ROLE_KEY=placeholder\n');
  await fs.writeFile(path.join(gammaRepo, '.env'), 'SUPABASE_ACCESS_TOKEN=sk_test_never-record-this\n');
  const missingServiceAccount = await run(sourceRoot, ['service-audit', '--project', 'Gamma']);
  assert.equal(missingServiceAccount.result.status, 'needs-review');
  assert.equal(missingServiceAccount.result.summary.missingCount, 1);
  assert.deepEqual(missingServiceAccount.result.missing[0].evidence.map((item) => item.value), [
    '@supabase/supabase-js',
    '.env.example:<redacted-secret-variable>',
    '.env.example:SUPABASE_URL',
    'supabase',
    'supabase/config.toml',
  ]);
  assert.doesNotMatch(JSON.stringify(missingServiceAccount.result), /SERVICE_ROLE_KEY|ACCESS_TOKEN|sk_test_never-record-this/,
    'service audit must never persist secret-bearing environment names or values');
  const pendingAccountContext = projectPortfolioPromptContext(gammaRepo, '继续开发 Gamma 项目', {
    registryRoot: sourceRoot, decisionDataRoot: decisionDirectory,
  });
  assert.equal(inspectProjectRegistration(gammaRepo, { registryRoot: sourceRoot }).checkoutRole, 'local-replica');
  assert.equal(pendingAccountContext, '', 'service-account maintenance must stay out of ordinary product prompts');
  const pendingAccountDecisions = listProjectPendingDecisions({
    repoPath: gammaRepo, dataRoot: decisionDirectory,
  });
  assert.ok(pendingAccountDecisions.some((decision) => decision.kind === 'service-account-identity'));
  const pendingAccountOperatorContext = projectPortfolioPromptContext(gammaRepo,
    'Open the operator proxy project-maintenance pending decision queue.', {
      registryRoot: sourceRoot, decisionDataRoot: decisionDirectory,
    });
  assert.match(pendingAccountOperatorContext, /service-account-identity/);
  assert.doesNotMatch(pendingAccountContext, /sk_test_never-record-this|SUPABASE_ACCESS_TOKEN/,
    'prompt-time account reminders must not expose secret values or local secret variable names');
  const recordedServiceAccount = await run(sourceRoot, [
    'service-account', 'set', '--project', 'Gamma', '--provider', 'supabase',
    '--account-ref', 'supabase:jojoeyred', '--login-email', 'jojoeyred@gmail.com',
    '--browser-lane', 'in-app-browser', '--browser-session-ref', 'supabase:jojoeyred:in-app',
    '--evidence', 'package.json,supabase/config.toml,.env.example', '--status', 'verified', '--apply',
    '--now', '2026-08-24T08:30:00.000Z',
  ]);
  assert.equal(recordedServiceAccount.result.serviceAccount.loginIdentity.email, 'jojoeyred@gmail.com');
  assert.equal(recordedServiceAccount.result.serviceAccount.lastVerifiedAt, '2026-08-24T08:30:00.000Z');
  for (const decision of pendingAccountDecisions.filter(({ kind }) => kind === 'service-account-identity')) {
    await run(sourceRoot, [
      'pending-decision', 'resolve', '--id', decision.decisionId,
      '--disposition', 'completed', '--decision-root', decisionDirectory, '--apply',
    ]);
  }
  const serviceAudit = await run(sourceRoot, ['service-audit', '--project', 'Gamma', '--strict']);
  assert.equal(serviceAudit.exitCode, 0);
  assert.equal(serviceAudit.result.status, 'pass');
  assert.equal(serviceAudit.result.summary.mappedProviderCount, 1);
  const listedServiceAccounts = await run(sourceRoot, ['service-account', 'list', '--project', 'Gamma']);
  assert.equal(listedServiceAccounts.result.count, 1);
  assert.equal(listedServiceAccounts.result.serviceAccounts[0].login, 'jojoeyred@gmail.com');
  await assert.rejects(
    run(sourceRoot, [
      'service-account', 'set', '--project', 'Gamma', '--provider', 'supabase',
      '--account-ref', 'supabase:jojoeyred', '--login-label', 'Bearer sk_test_never-record-this', '--apply',
    ]),
    /looks like secret material/,
    'service-account mappings must reject token-like login values',
  );
  portfolio = loadProjectPortfolioSync(sourceRoot);
  const gamma = portfolio.projects.find((record) => record.recordId === 'gamma').project;
  assert.equal(gamma.serviceAccounts[0].loginIdentity.email, 'jojoeyred@gmail.com');
  assert.equal(projectPortfolioPromptContext(gammaRepo, '', {
    registryRoot: sourceRoot, decisionDataRoot: decisionDirectory,
  }), '', 'SessionStart must not inject an already-resolved service-account maintenance item');
  assert.doesNotMatch(projectPortfolioPromptContext(gammaRepo, '继续开发 Gamma 项目', { registryRoot: sourceRoot }), /账号登记待确认/);

  const vercelFixture = path.join(root, 'workspace', 'VercelFixture');
  await fs.mkdir(vercelFixture, { recursive: true });
  await writeJson(path.join(vercelFixture, 'package.json'), { devDependencies: { vercel: '^1.0.0' } });
  await fs.writeFile(path.join(vercelFixture, '.env.local'), 'VERCEL_TOKEN=sk_test_never-record-this\n');
  const vercelUsage = await inspectProjectServiceUsage(vercelFixture);
  assert.deepEqual(vercelUsage.providers.map((provider) => provider.provider), ['vercel']);
  assert.doesNotMatch(JSON.stringify(vercelUsage), /VERCEL_TOKEN|sk_test_never-record-this/,
    'provider audit must ignore secret-bearing local environment files');
  return portfolio;
}
