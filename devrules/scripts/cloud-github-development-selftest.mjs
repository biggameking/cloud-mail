#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

async function read(relativePath) {
  return fs.readFile(path.join(ROOT, relativePath), 'utf8');
}

function matchProse(text, pattern, message) {
  // Markdown line wrapping does not change the delivery contract.
  assert.match(text.replace(/\s+/g, ' '), pattern, message);
}

async function main() {
  const [entry, rule, workflow, prTemplate, workflowIndex, systemMap, cloudFeature, devspace, chatgpt, multiDevice] = await Promise.all([
    read('always-readme.md'),
    read('rules/self-iteration-delivery.md'),
    read('workflows/cloud-github-development.md'),
    read('.github/PULL_REQUEST_TEMPLATE/devrules-feature.md'),
    read('workflows/README.md'),
    read('system-map.md'),
    read('workflows/cloud-feature-delivery.md'),
    read('workflows/devspace-chatgpt-mcp-setup.md'),
    read('workflows/chatgpt-web-pro-delegation.md'),
    read('workflows/multi-device-project-portfolio.md'),
  ]);

  matchProse(workflow, /PR-first by default/,
    'cloud GitHub workflow must make PR-first delivery the default');
  matchProse(workflow,
    /open a real Draft PR immediately[\s\S]*independently read back the PR/i,
    'cloud implementation must establish a real remotely verified PR');
  matchProse(workflow, /actual PR number and canonical URL/i,
    'final handoff must contain real PR identity');
  matchProse(workflow, /Invalid completion evidence[\s\S]*\/mnt\/data[\s\S]*\/tmp/i,
    'session sandbox files must be explicitly excluded from GitHub delivery evidence');
  matchProse(workflow, /Two-gate model[\s\S]*Cloud Development Continuation Gate[\s\S]*Acceptance \/ Merge \/ Release Gate/i,
    'cloud development and final acceptance must use separate gates');
  matchProse(workflow,
    /blocking: true[\s\S]*not[\s\S]*stop all cloud development/i,
    'deferred local validation must not become a universal cloud stop condition');
  matchProse(workflow,
    /local-validation backlog on a parent PR does not block cloud implementation of\s+a later phase/i,
    'a locally deferred parent must permit dependent cloud implementation');
  matchProse(workflow,
    /branch from the exact current parent PR head[\s\S]*keep the child Draft and merge-blocked/i,
    'dependent cloud work must use a correctly bound stacked Draft PR');
  matchProse(workflow,
    /local validation may later be batched across the stack/i,
    'local-only evidence must support later coordinated intake');
  matchProse(workflow,
    /Cloud implementation: complete for the stated source scope[\s\S]*Local validation: deferred[\s\S]*Cloud continuation: allowed/i,
    'workflow must define truthful cloud-complete/local-deferred wording');
  matchProse(workflow,
    /Do not say runtime-verified[\s\S]*locally accepted[\s\S]*merge-ready/i,
    'cloud continuation must not inflate final acceptance claims');
  matchProse(workflow,
    /Requirement and evidence continuity[\s\S]*initial user need and why now[\s\S]*DEC-\*[\s\S]*REQ-\*[\s\S]*final PR and lineage-first local intake/i,
    'cloud workflow must preserve the initial-need to final-PR lineage');
  matchProse(workflow,
    /origin kind, self-contained initial request, and why now[\s\S]*desired outcome, constraints, material assumptions, and non-goals/i,
    'initial packet must preserve a self-contained request and interpretation boundary');
  matchProse(workflow,
    /REQ-\*`? statements and dispositions mapped to decisions, intended changed\s+paths, acceptance criteria, and validation IDs/i,
    'cloud packet must map requirements to the final implementation and proof');
  matchProse(workflow,
    /read the manifest lineage and report before running commands[\s\S]*compare the actual diff and behavior with the original need/i,
    'local intake must understand and challenge the requirement before tests');
  matchProse(workflow,
    /Local project resolution and materialization[\s\S]*cloud-local-project resolve[\s\S]*registered workspace roots[\s\S]*never (?:copies or )?overwrites/i,
    'local intake must resolve or safely materialize the cloud project before deferred work');
  matchProse(workflow,
    /credential-bearing URLs[\s\S]*raw cloud transcript[\s\S]*cookie[\s\S]*token/i,
    'cloud-to-local handoff must keep credentials and private transcripts out of the packet');
  matchProse(workflow,
    /DevSpace and Cloudflare endpoint dependency[\s\S]*devspace-chatgpt-mcp-setup\.md[\s\S]*cloudflare-project-operations\.md[\s\S]*endpointStatus[\s\S]*ready[\s\S]*degraded[\s\S]*down[\s\S]*unverified/i,
    'cloud GitHub work must consume the DevSpace/Cloudflare endpoint readiness contract');
  matchProse(workflow,
    /local `\/healthz` 200[\s\S]*public `\/healthz` 200[\s\S]*`\/mcp` 401[\s\S]*OAuth metadata 200[\s\S]*DNS\/route[\s\S]*cloudflared/i,
    'endpoint-dependent cloud work must require the complete transport matrix');
  matchProse(cloudFeature,
    /DevSpace\/MCP[\s\S]*devspace-chatgpt-mcp-setup\.md[\s\S]*cloudflare-project-operations\.md[\s\S]*endpointStatus/i,
    'cloud feature acceptance must compose the endpoint workflow');
  matchProse(devspace,
    /Endpoint Readiness Contract For Composed Workflows[\s\S]*endpointStatus: ready\|degraded\|down\|unverified\|blocked[\s\S]*Dashboard `Down`/i,
    'the DevSpace workflow must publish a reusable Cloudflare status contract');
  matchProse(devspace,
    /Workspace Path Preflight[\s\S]*workspacePathStatus: allowed\|blocked_root\|unverified[\s\S]*requestedPath[\s\S]*`~`[\s\S]*test directory only[\s\S]*open_workspace/i,
    'the DevSpace workflow must separate filesystem path authorization from endpoint reachability');
  matchProse(workflow,
    /workspace path preflight[\s\S]*workspacePathStatus[\s\S]*blocked_root[\s\S]*independent of tunnel health/i,
    'cloud GitHub work must gate DevSpace paths independently from tunnel health');
  matchProse(chatgpt,
    /DevSpace And Cloudflare Transport Preflight[\s\S]*endpointStatus[\s\S]*public probes/i,
    'browser delegation must preflight the endpoint when local MCP is required');
  matchProse(multiDevice,
    /endpoint readiness contract[\s\S]*Cloudflare account\/zone[\s\S]*tunnel connection status/i,
    'multi-device project intake must consume endpoint readiness');
  matchProse(workflow,
    /passing command chain cannot override requirement drift/i,
    'passing tests must not accept a solution that drifted from the request');
  matchProse(workflow,
    /must not require or expose[\s\S]*raw private transcript[\s\S]*hidden chain of thought/i,
    'cloud lineage must retain reviewable rationale without private deliberation export');
  assert.doesNotMatch(workflow, /GitHub Actions[^\n]*required/i,
    'cloud delivery must not depend on GitHub Actions');

  matchProse(rule,
    /Cloud development and final acceptance are separate gates/i,
    'hard delivery authority must define the two-gate model');
  matchProse(rule,
    /blocking = true[\s\S]*does \*\*not\*\* mean[\s\S]*stop unrelated cloud implementation/i,
    'hard authority must scope blocking to the protected action');
  matchProse(rule,
    /local-validation-required[\s\S]*acceptance state[\s\S]*not a universal stop-work state/i,
    'local-validation-required must not halt cloud development by status alone');
  matchProse(rule,
    /dependent stacked Draft PR[\s\S]*branch from the exact current parent PR head/i,
    'hard authority must govern dependent cloud phases');
  matchProse(rule,
    /merge and locally accept the stack in dependency order/i,
    'stacked cloud development must preserve final merge ordering');
  matchProse(rule,
    /local-only evidence blocks cloud development only when its result is itself a\s+required input/i,
    'only a genuinely source-dependent local result may block the dependent work item');
  matchProse(rule, /Sandbox files under `\/mnt\/data`, `\/tmp`/i,
    'hard authority must reject sandbox-only work');
  matchProse(rule, /actual numeric PR number and canonical PR URL/i,
    'hard authority must require real PR identity');
  matchProse(rule,
    /Requirement continuity and evidence continuity are both required[\s\S]*initial user need and why now[\s\S]*final PR/i,
    'hard authority must preserve requirement continuity through delivery');
  matchProse(rule,
    /Each material decision receives one unique `DEC-\*` identity[\s\S]*reviewable rationale[\s\S]*material rejected alternatives/i,
    'hard authority must require inspectable material decisions');
  matchProse(rule,
    /Each retained requirement receives one unique `REQ-\*` identity[\s\S]*changed paths[\s\S]*acceptance criteria[\s\S]*validations/i,
    'hard authority must bind requirements to implementation and evidence');
  matchProse(rule,
    /read `requirementLineage` and `report\.md` before running commands[\s\S]*compare the final diff with the initial request/i,
    'hard authority must make lineage review the first local acceptance step');
  matchProse(rule,
    /Do not require or persist a[\s\S]*raw private transcript[\s\S]*hidden chain of thought/i,
    'hard authority must exclude raw transcripts and hidden reasoning');

  matchProse(entry, /workflows\/cloud-github-development\.md/,
    'always-on entry must route cloud GitHub writes');
  matchProse(entry,
    /Continuation versus acceptance: `rules\/delivery-validation-lanes\.md`/i,
    'compact entry must name the authoritative two-gate owner');
  matchProse(workflow,
    /Cloud Development Continuation Gate[\s\S]*Acceptance \/ Merge \/ Release Gate[\s\S]*local-only validation can block the second gate without blocking the first/i,
    'cloud owner must separate continuation from final acceptance');
  matchProse(rule,
    /keep the child Draft and merge-blocked[\s\S]*merge and locally accept the stack in dependency order/i,
    'delivery owner must retain parent-before-child acceptance');
  matchProse(workflow,
    /Draft PR open, cloud implementation complete, local validation deferred/i,
    'cloud owner must allow a bounded cloud-complete state');
  matchProse(entry,
    /Before deferring local assistance, discover DevSpace tools; run the allowed device\/path read-only preflight/i,
    'the shared entry must require fresh local assistance preflight');
  matchProse(workflow,
    /depends on DevSpace\/MCP, consume a fresh endpoint readiness receipt/i,
    'the cloud owner must retain the transport readiness gate');

  matchProse(prTemplate, /## Requirement and decision lineage/i,
    'PR template must project the source-controlled lineage');
  matchProse(prTemplate,
    /Initial user need:[\s\S]*Why this PR is needed now:[\s\S]*Desired observable outcome:/i,
    'PR template must expose the origin and requested outcome');
  matchProse(prTemplate,
    /Decision[\s\S]*`DEC-\*`/i,
    'PR template must expose material decision identities');
  matchProse(prTemplate,
    /Requirement[\s\S]*Changed paths[\s\S]*Validation IDs[\s\S]*`REQ-\*`/i,
    'PR template must expose requirement-to-change and validation mappings');
  matchProse(prTemplate,
    /local accepting Agent must read this lineage before executing commands[\s\S]*reject a test-passing PR/i,
    'PR template must require lineage-first local intake');
  matchProse(prTemplate,
    /Do not export a raw private transcript, hidden chain of thought/i,
    'PR template must preserve the privacy boundary');
  matchProse(prTemplate, /## Deferred local validation backlog/);
  matchProse(prTemplate, /## Cloud Development Continuation Gate/);
  matchProse(prTemplate, /## Dependency \/ stacked PR/);
  matchProse(prTemplate,
    /blocking = yes[\s\S]*does not automatically block unrelated cloud implementation/i,
    'PR template must explain protected-action blocking semantics');
  matchProse(prTemplate,
    /cloud implementation complete[\s\S]*local validation deferred[\s\S]*cloud continuation allowed/i,
    'PR template must expose the valid bounded continuation state');
  matchProse(prTemplate, /Parent PR: `#<number>`/);
  matchProse(prTemplate, /Exact parent head used: `<sha>`/);
  matchProse(prTemplate, /Child merge state: `blocked until parent locally accepted and merged`/);

  matchProse(workflowIndex, /PR-first cloud GitHub development/,
    'workflow index must expose the cloud procedure');
  matchProse(workflowIndex, /does not replace `rules\/self-iteration-delivery\.md`/,
    'workflow index must preserve the single delivery owner');

  matchProse(systemMap, /Cloud connector, hosted-Agent, API-only, or remote-workspace lane/,
    'canonical map must describe the cloud transition');
  matchProse(systemMap,
    /real Draft PR creation[\s\S]*independent PR number\/URL\/base\/head\/head-SHA readback/,
    'canonical map must bind transition to remote PR identity');

  process.stdout.write('cloud github development selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message || error}\n`);
  process.exitCode = 1;
});
