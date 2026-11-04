#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { executeFinalization, resumeFinalization } from './devrules-lib/finalization/executor.mjs';
import { inspectFinalizationGitState } from './devrules-lib/finalization/git-state.mjs';
import { planFinalization } from './devrules-lib/finalization/planner.mjs';
import { readFinalizationRecord } from './devrules-lib/finalization/store.mjs';
import { templateAuthorityIssues } from './devrules-lib/template-authority.mjs';
import { createFinalizationFixtureRepo as createRepo, finalizationFixtureManifest as manifest, fixtureGit as git } from './devrules-lib/finalization-selftest-fixtures.mjs';

// A candidate receipt cannot prove a published release. All non-publication
// integrity failures must still fail, even when branch/tag publication is pending.
const candidate = {
  manifestValid: true, versionMatchesTool: true, versionMatchesChangelog: true,
  gitRepository: true, commit: 'a'.repeat(40), remote: 'fixture',
  remoteTopologyValid: true, objectOverlayClean: true, remoteMatchesDeclaration: true,
  upstream: 'origin/main', upstreamIsOrigin: true, managedCommitMatches: true,
  managedIntegrityIssues: [], dirty: false, published: false, tagAnnotated: false,
};
assert.deepEqual(templateAuthorityIssues(candidate, { mode: 'pre-publication' }), []);
assert.deepEqual(templateAuthorityIssues(candidate).map(x => x.code).sort(), ['branch-publish', 'tag-annotated']);
for (const [field, value, code] of [
  ['manifestValid', false, 'manifest'], ['versionMatchesTool', false, 'tool-version'],
  ['versionMatchesChangelog', false, 'changelog-version'], ['remoteMatchesDeclaration', false, 'remote-declaration'],
  ['objectOverlayClean', false, 'object-overlay'], ['dirty', true, 'dirty'],
  ['upstreamIsOrigin', false, 'upstream-remote'], ['managedCommitMatches', false, 'managed-commit'],
]) assert(templateAuthorityIssues({ ...candidate, [field]: value }, { mode: 'pre-publication' }).some(x => x.code === code), field);
assert(templateAuthorityIssues(candidate, { mode: 'pre-publication', fetchFailed: true }).some(x => x.code === 'fetch'));

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-release-preflight-')));
try {
  const { repo, bare } = await createRepo(root, 'source');
  await createRepo(root, 'CustomerAlpha', { remote: false });
  await fs.mkdir(path.join(repo, 'scripts'), { recursive: true });
  await fs.mkdir(path.join(repo, 'workflows'), { recursive: true });
  const auditModule = pathToFileURL(path.resolve('scripts/devrules-lib/template-release-audit-command.mjs')).href;
  // This fixture entry executes the real audit collector, authority and genericity
  // owners in a child process; only later device convergence is substituted.
  const entry = `const VERSION = '1.1.0';\nimport {runTemplateReleaseAuditCommand} from ${JSON.stringify(auditModule)};\nconst repo=process.cwd();\nawait runTemplateReleaseAuditCommand({'source-root':repo,'pre-publication':process.argv.includes('--pre-publication')},{runtimeLocation:{sourceRoot:repo,templateRoot:repo},templateRoot:repo,templateId:'fixture/template',workspaceRoots:[${JSON.stringify(root)}],directoryNames:['workflows','scripts'],rootFiles:['template.json','CHANGELOG.md'],output:(value)=>console.log(JSON.stringify(value))});\n`;
  await fs.writeFile(path.join(repo, 'scripts/devrules.mjs'), entry);
  await fs.writeFile(path.join(repo, 'workflows/devrules-finalization.md'), '# Fixture finalization\n');
  await fs.writeFile(path.join(repo, 'workflows/acquisition.md'), '# Shared recipe\nCustomerAlpha consumes this result.\n');
  await fs.writeFile(path.join(repo, 'CHANGELOG.md'), '# Changelog\n\n## [1.1.0] - 2026-09-19\n');
  await fs.writeFile(path.join(repo, 'template.json'), JSON.stringify({schemaVersion:1,templateId:'fixture/template',version:'1.1.0',revision:2,sourceRepository:bare}));
  let state = await inspectFinalizationGitState(repo);
  const input = manifest(state, [{id:'candidate',paths:state.changedPaths}], {taskId:'preflight-native',release:{mode:'auto',version:'1.1.0',tagMessage:'fixture release'}});
  const {plan}=await planFinalization(repo,input);
  assert.equal(plan.status,'ready',plan.blockers.join('\n'));
  const originalRemote=git(bare,'rev-parse','refs/heads/main');
  let adapters=0;
  const dependencies={runDevrulesAdapter:async()=>{adapters++;return {status:'verified',receipts:[]};}};
  await assert.rejects(executeFinalization(repo,input,{apply:true,push:true,converge:true,expectedPlanDigest:plan.planDigest},dependencies),/project-specific-template-payload/);
  assert.equal(git(bare,'rev-parse','refs/heads/main'),originalRemote,'failed preflight must not push the branch');
  assert.throws(()=>git(repo,'rev-parse','--verify','refs/tags/v1.1.0'));
  assert.throws(()=>git(bare,'rev-parse','--verify','refs/tags/v1.1.0'));
  assert.equal(adapters,0,'failed candidate must not reach runtime activation');
  assert.equal((await readFinalizationRecord(repo,plan.transactionId)).status,'interrupted');
  for (const override of [
    {status:'fail'}, {phase:'published-release'}, {releaseVerified:true},
    {source:{commit:originalRemote}},
  ]) {
    await assert.rejects(resumeFinalization(repo,plan.transactionId,{apply:true,push:true,converge:true},{
      ...dependencies,
      runDevrulesPreflight:async()=>({status:'pass',phase:'pre-publication',releaseVerified:false,source:{commit:git(repo,'rev-parse','HEAD')},...override}),
    }),/did not verify the current committed candidate/);
    assert.equal(git(bare,'rev-parse','refs/heads/main'),originalRemote);
    assert.throws(()=>git(repo,'rev-parse','--verify','refs/tags/v1.1.0'));
    assert.equal(adapters,0);
  }

  // Repair the candidate with a normal follow-up commit and a fresh transaction.
  // The failed transaction must retain its original head and failed evidence.
  await fs.writeFile(path.join(repo,'workflows/acquisition.md'),'# Shared recipe\nProduct callers consume this result.\n');
  state=await inspectFinalizationGitState(repo);
  const repaired=manifest(state,[
    {id:'preserved-candidate',existingCommit:state.head},
    {id:'generic-recipe',impact:'fix',paths:['workflows/acquisition.md'],dependencies:['preserved-candidate']},
  ],{taskId:'preflight-repaired',release:{mode:'auto',version:'1.1.0',tagMessage:'fixture release'}});
  const repairedPlan=(await planFinalization(repo,repaired)).plan;
  assert.equal(repairedPlan.status,'ready',repairedPlan.blockers.join('\n'));
  const result=await executeFinalization(repo,repaired,{apply:true,push:true,converge:true,expectedPlanDigest:repairedPlan.planDigest},dependencies);
  assert.equal(result.status,'complete');
  assert.equal(result.publication.preflight.phase,'pre-publication');
  assert.equal(result.publication.preflight.releaseVerified,false);
  assert.equal(result.publication.preflight.source.commit,git(repo,'rev-parse','HEAD'));
  assert.equal(git(bare,'rev-parse','refs/tags/v1.1.0^{}'),git(repo,'rev-parse','HEAD'));
  assert.equal(adapters,1);
  assert.equal((await readFinalizationRecord(repo,plan.transactionId)).status,'interrupted');
  await resumeFinalization(repo,repairedPlan.transactionId,{apply:true,push:true,converge:true},dependencies);
  assert.equal(adapters,1,'completed resume must remain idempotent');
  console.log('finalization release preflight selftest: PASS (native Git and audit rejection, recovery, authority boundaries)');
} finally {
  await fs.rm(root,{recursive:true,force:true});
}
