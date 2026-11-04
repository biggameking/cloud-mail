import { canonicalJson, sha256 } from './apple-app-store-launch-format.mjs';
import { selectLaunchAssuranceFingerprintInput } from './apple-app-store-launch-assurance.mjs';
import { buildAppleLaunchExecutionResult } from './apple-app-store-launch-execution.mjs';
import { renderLaunchPreparationMarkdown } from './apple-app-store-launch-preparation.mjs';
import {
  isSubmissionPreflight,
  submissionClosureWorkItems,
  SUBMISSION_GATES,
} from './apple-app-store-launch-submission-closure.mjs';
import { characters, utf8Bytes } from './apple-app-store-launch-validation.mjs';

const LOCALE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function markdownTable(rows) {
  return rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
}

function markdownCell(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || 'Pending';
}

function fieldUsage(value, limit = {}) {
  const unit = limit.unit === 'utf8-bytes' ? 'utf8-bytes' : 'characters';
  const measured = unit === 'utf8-bytes' ? utf8Bytes(value) : characters(value);
  return limit.max == null ? `${measured} ${unit}; limit missing` : `${measured}/${limit.max} ${unit}`;
}

function descriptionOpening(value) {
  const normalized = String(value || '').trim().replace(/\s+/g, ' ');
  if (!normalized) return 'Pending';
  const sentence = normalized.match(/^.*?[.!?。！？](?:\s|$)/u)?.[0]?.trim() || normalized;
  const codePoints = Array.from(sentence);
  return codePoints.length > 180 ? `${codePoints.slice(0, 179).join('')}…` : sentence;
}

function renderReadinessMarkdown(audit) {
  const requiredIssues = audit.issues.filter((issue) => audit.stage.requiredGates.includes(issue.gate));
  const issueRows = requiredIssues.length
    ? requiredIssues.map((issue) => [issue.gate, issue.state, issue.code, issue.message.replace(/\|/g, '\\|')])
    : [['-', '-', '-', 'No issues']];
  return `# Apple App Store Launch Readiness

- Release candidate: \`${audit.release.candidateId}\`
- Version/build: \`${audit.release.marketingVersion} (${audit.release.buildNumber})\`
- Audit stage: \`${audit.stage.stage}\`
- Stage status: \`${audit.stage.status || (audit.stage.ready ? 'ready' : 'blocked')}\`
- Stage ready: **${audit.stage.ready ? 'yes' : 'no'}**
- Release fingerprint: \`${audit.releaseFingerprint}\`

## Gate status

${markdownTable([
    ['Gate', 'Domain', 'Status', 'Issues'],
    ['---', '---', '---', '---:'],
    ...audit.gates.map((gate) => [gate.id, gate.name, gate.status, String(gate.issueCount)]),
  ])}

## Blocking and decision items

${markdownTable([
    ['Gate', 'State', 'Code', 'Finding'],
    ['---', '---', '---', '---'],
    ...issueRows,
  ])}

## Evidence boundary

- This report is local preparation evidence only.
- \`ready\` means a stage's local prerequisites passed; it never authorizes an Apple write.
- Archive, upload acceptance, \`VALID\`, \`APP_STORE_ELIGIBLE\`, TestFlight distribution, review, approval, release, and live storefront are distinct states.
- Uploads, tester invitations, price/region saves, Add for Review, Submit for Review, and release remain separately approved external actions.
`;
}

function renderChineseSubmissionReview(audit) {
  const assuranceRows = Object.entries(audit.assurance?.tracks || {}).map(([track, item]) => [
    track,
    item.status || 'missing',
    item.path || '',
    (item.issues || []).join('; ') || '通过',
  ]);
  assuranceRows.push([
    'testflight-and-physical-device',
    audit.assurance?.testFlight?.status || 'missing',
    audit.assurance?.testFlight?.statePath || 'docs/testflight/state.json',
    (audit.assurance?.testFlight?.issues || []).join('; ') || '通过',
  ]);
  const blockingWorkItems = submissionClosureWorkItems(audit);
  const submissionReady = isSubmissionPreflight(audit) && blockingWorkItems.length === 0;
  return `# 提交审核前总复核

- 候选版本：\`${audit.release.candidateId}\`
- 版本 / Build：\`${audit.release.marketingVersion} (${audit.release.buildNumber})\`
- 当前审计阶段：\`${audit.stage.stage}\`
- 当前阶段结果：**${audit.stage.ready ? '通过' : '阻塞'}**
- 提交判定：**${submissionReady ? '可以提交' : '禁止提交'}**
- 发布指纹：\`${audit.releaseFingerprint}\`

## 必要专项收据

${markdownTable([
    ['专项', '状态', '证据路径', '说明'],
    ['---', '---', '---', '---'],
    ...assuranceRows.map((row) => row.map(markdownCell)),
  ])}

App Review 风险收据：**${audit.reviewRisk?.status || 'missing'}**

## G0-G9 状态

  ${markdownTable([
    ['Gate', '领域', '状态', '问题数'],
    ['---', '---', '---', '---:'],
    ...audit.gates.filter((gate) => SUBMISSION_GATES.includes(gate.id)).map((gate) => [
      gate.id,
      gate.name,
      gate.status,
      String(gate.issueCount),
    ]),
  ])}

## 缺项闭环

${blockingWorkItems.length
    ? markdownTable([
      ['Gate', '状态', '问题', '责任工作流', '执行边界', '下一步'],
      ['---', '---', '---', '---', '---', '---'],
      ...blockingWorkItems.map((item) => [
        item.gate,
        item.state,
        item.code,
        item.ownerWorkflow,
        item.action.canAutoRun
          ? `Agent 可执行 / ${item.action.authorityBoundary.kind}`
          : `需停下 / ${item.action.authorityBoundary.kind}`,
        item.resolution,
      ].map(markdownCell)),
    ])
    : '- 无；submission 阶段 G0-G9 已通过。'}

## 权限边界

这份复核只证明本地材料和候选版本证据是否齐全。上传 Build、保存价格或地区、
Add for Review、Submit for Review、公开发布仍是独立的外部写入，必须取得用户明确授权。
`;
}

function renderSubmissionReadinessReceipt(audit) {
  const requiredGates = SUBMISSION_GATES;
  const blockingGates = audit.gates
    .filter((gate) => requiredGates.includes(gate.id) && !['passed', 'not_applicable'].includes(gate.status))
    .map((gate) => gate.id);
  const blockingWorkItems = submissionClosureWorkItems(audit);
  const core = {
    schemaVersion: 1,
    recordType: 'apple-app-store-submission-readiness-receipt',
    candidate: audit.release,
    auditedStage: audit.stage.stage,
    preflightComplete: isSubmissionPreflight(audit),
    status: blockingWorkItems.length ? 'blocked' : 'ready',
    requiredGates,
    blockingGates,
    blockingWorkItems,
    releaseFingerprint: audit.releaseFingerprint,
    assurance: selectLaunchAssuranceFingerprintInput(audit.assurance),
    reviewRisk: audit.reviewRisk,
    externalWritesExecuted: false,
    execution: buildAppleLaunchExecutionResult({
      command: 'apple launch audit',
      status: blockingWorkItems.length ? 'blocked' : 'pass',
      candidateId: audit.release?.candidateId || '',
      audit,
    }),
  };
  return canonicalJson({ ...core, fingerprint: sha256(canonicalJson(core)) });
}

function renderFactMap(plan, audit) {
  const identity = plan.release?.identity || {};
  return `# Launch Fact Map

## Product and release

- Product: ${plan.project?.displayName || 'Unknown'}
- Candidate: \`${plan.release?.candidateId || 'unknown'}\`
- Version/build: \`${plan.release?.marketingVersion || '?'} (${plan.release?.buildNumber || '?'})\`
- Platforms: ${(plan.release?.platforms || []).join(', ') || 'Unknown'}
- Locales: ${(plan.release?.locales || []).join(', ') || 'Unknown'}
- Bundle ID: \`${identity.bundleId || 'unknown'}\`
- Team ID: \`${identity.teamId || 'unknown'}\`
- App Store Connect app ID: \`${identity.appStoreConnectAppId || 'unknown'}\`
- SKU: \`${identity.sku || 'unknown'}\`
- Apple binding: \`${identity.appleBindingRef || 'unknown'}\`

## Source snapshot

- Manifest commit: \`${plan.release?.source?.commit || 'unknown'}\`
- Current HEAD: \`${audit.sourceInspection.head || 'unknown'}\`
- Current source clean: ${audit.sourceInspection.clean ? 'yes' : 'no'}
- Target/scheme/configuration: \`${plan.release?.source?.target || '?'} / ${plan.release?.source?.scheme || '?'} / ${plan.release?.source?.configuration || '?'}\`
- Xcode/SDK: \`${plan.release?.source?.xcodeVersion || '?'} / ${plan.release?.source?.sdk || '?'}\`

Unknown or proposed values are not silently promoted to confirmed Apple form answers.
`;
}

function renderPositioning(plan) {
  const positioning = plan.product?.positioning || {};
  const limits = plan.policySnapshot?.fieldLimits || {};
  const localizations = plan.listing?.localizations || [];
  const localeSections = localizations.map((localization) => `### ${localization.locale || 'Unknown locale'}

- Status / native review: ${localization.status || 'unknown'} / ${localization.nativeReview || 'unknown'}
- Name: ${markdownCell(localization.name)} (${fieldUsage(localization.name, limits.name)})
- Subtitle: ${markdownCell(localization.subtitle)} (${fieldUsage(localization.subtitle, limits.subtitle)})
- Keywords: ${markdownCell(localization.keywords)} (${fieldUsage(localization.keywords, limits.keywords)})
- Description opening: ${markdownCell(descriptionOpening(localization.description))}
- Description usage: ${fieldUsage(localization.description, limits.description)}
- Promotional text: ${markdownCell(localization.promotionalText)} (${fieldUsage(localization.promotionalText, limits.promotionalText)})
`).join('\n');
  return `# Positioning and ASO

## Authority and field roles

- Approved release fields come only from \`launch-plan.json\`; this generated file is an audit view.
- Name, subtitle, locale keywords, and primary category form the release's search-relevance field set.
- Description is conversion copy and external web-result context; keyword stuffing is not accepted as App Store ranking evidence.
- Promotional text is conversion copy and is not an App Store search-ranking input.
- Apple does not publish a complete ranking-weight formula; do not infer one from this report.

## Canonical product sentence

${positioning.canonicalEntitySentence || 'Pending'}

## Promise

${positioning.promise || 'Pending'}

## Audiences

${(plan.product?.audiences || []).map((item) => `- ${item}`).join('\n') || '- Pending'}

## Differentiators

${(positioning.differentiators || []).map((item) => `- ${item}`).join('\n') || '- Pending'}

## Category strategy

- Primary category: ${plan.listing?.primaryCategory || 'Pending'}
- Secondary category: ${plan.listing?.secondaryCategory || 'None'}

Choose the primary category for the product's actual main job and comparison set, not for speculative ranking ease.

## Locale field budget

${markdownTable([
    ['Locale', 'Name', 'Subtitle', 'Keywords', 'Description', 'Promotional text', 'Native review'],
    ['---', '---:', '---:', '---:', '---:', '---:', '---'],
    ...localizations.map((localization) => [
      markdownCell(localization.locale),
      fieldUsage(localization.name, limits.name),
      fieldUsage(localization.subtitle, limits.subtitle),
      fieldUsage(localization.keywords, limits.keywords),
      fieldUsage(localization.description, limits.description),
      fieldUsage(localization.promotionalText, limits.promotionalText),
      markdownCell(localization.nativeReview),
    ]),
  ])}

## Localized listing review

${localeSections || 'No localizations recorded.'}

## Decision status

${(plan.decisions || []).map((item) => `- ${item.id}: ${item.status}${item.value ? ` — ${item.value}` : ''}`).join('\n') || '- Pending'}
`;
}

function renderClaimMatrix(plan) {
  const evidenceById = new Map((plan.evidence || []).map((item) => [item.id, item]));
  const rows = (plan.product?.claims || []).map((claim) => [
    claim.id,
    claim.status || 'unknown',
    claim.text || '',
    (claim.evidenceRefs || []).map((id) => evidenceById.get(id)?.label || id).join(', '),
    (claim.verificationRefs || []).join(', ') || 'Pending',
  ]);
  return `# Claim-to-Evidence Matrix

${markdownTable([
    ['Claim', 'Release status', 'Copy', 'Evidence', 'Runtime verification'],
    ['---', '---', '---', '---', '---'],
    ...rows,
  ])}
`;
}

function renderScreenshotStoryboard(plan) {
  const requirements = plan.policySnapshot?.requiredScreenshotSets || [];
  const sections = (plan.screenshots?.deviceSets || []).map((set) => {
    const policy = requirements.find((requirement) => (
      requirement.deviceClass === set.deviceClass && requirement.locale === set.locale
    ));
    return `## ${set.id}

- Device/locale: ${set.deviceClass || 'unknown'} / ${set.locale || 'unknown'}
- Story claims: ${(set.claimIds || []).join(', ') || 'Pending'}
- Allowed dimensions: ${(policy?.allowedDimensions || []).join(', ') || 'Policy snapshot missing'}
- Dimension policy source: ${policy?.sourceId || 'Policy snapshot missing'}

${(set.assets || []).map((asset, index) => `${index + 1}. \`${asset.path}\` — visual QA: ${asset.visualQa || 'pending'}, source: ${asset.capture?.kind || 'unknown'}`).join('\n') || 'No assets yet.'}
`;
  }).join('\n');
  return `# Screenshot Storyboard

Raw runtime captures are evidence. Marketing composition may add truthful copy around them but must not alter the demonstrated product state.

${sections || 'No screenshot sets yet.'}
`;
}

function renderReviewNotes(plan) {
  const review = plan.review || {};
  const information = review.informationPackage || {};
  return `# App Review Notes Draft

Status: **draft until explicitly approved**

${review.notes || 'Review notes pending.'}

## Review path

${(review.reviewPath || []).map((step, index) => `${index + 1}. ${step}`).join('\n') || 'Pending'}

## Constraints

- Hardware: ${(review.hardware || []).join(', ') || 'None recorded'}
- Offline/iCloud/paywall behavior: ${review.offlineICloudPaywallBehavior || 'Pending'}
- Demo credential reference: ${review.demoCredentialRef || 'Not required or pending'}
- Review contact status: ${review.contact?.status || 'unknown'}
- Review contact reference: ${review.contactRef || 'Pending'}

## New-app review information package

- New app submission: ${review.newAppSubmission === true ? 'yes' : 'no'}
- Prior Guideline 2.1 Information Needed request: ${review.priorInformationNeeded === true ? 'yes' : 'no'}
- Physical-device recording evidence: ${(information.screenRecordingEvidenceRefs || []).join(', ') || 'Pending'}
- Recording delivery/readback evidence: ${(information.screenRecordingDeliveryEvidenceRefs || []).join(', ') || 'Pending'}
- Required recording flows: ${(information.recordingRequiredFlows || []).join(', ') || 'Pending'}
- Required physical device families: ${(information.requiredDeviceFamilies || []).join(', ') || 'Pending'}
- Latest stable OS confirmed: ${information.latestStableOSConfirmed === true ? 'yes' : 'no'}
- Tested devices:
${(information.testedDevices || []).map((device) => `  - ${device.deviceFamily || 'unknown family'} / ${device.model} / ${device.osVersion} / build ${device.buildNumber} / physical: ${device.physical === true ? 'yes' : 'no'} — ${device.coverage}`).join('\n') || '  - Pending'}
- Product purpose/audience/value: ${information.productSummary || 'Pending'}
- Setup and access: ${information.setupAndAccess || 'Pending'}
- External services: ${information.externalServices || 'Pending'}
- Regional differences: ${information.regionalDifferences || 'Pending'}
- Regulated/protected material: ${information.regulatedOrProtectedMaterial || 'Pending'}
- IAP value and navigation: ${information.purchaseDetails || 'Pending'}

Never store reviewer passwords or tokens in this package.
`;
}

function renderCompliance(plan) {
  const rows = Object.entries(plan.compliance || {})
    .filter(([key]) => !key.endsWith('Ref') && key !== 'notes')
    .map(([key, value]) => [key, value?.status || 'unknown', value?.value || '', (value?.evidenceRefs || []).join(', ')]);
  return `# Privacy, Compliance, and Legal Draft

Privacy manifest reference: \`${plan.compliance?.privacyManifestRef || 'missing'}\`
Regional compliance matrix reference: \`${plan.compliance?.regionalComplianceRef || 'missing'}\`

${markdownTable([
    ['Topic', 'Status', 'Proposed/confirmed value', 'Evidence'],
    ['---', '---', '---', '---'],
    ...rows,
  ])}

These are evidence prompts, not automated legal declarations. Privacy answers must include third-party SDK practices.
`;
}

function renderReleaseCandidate(plan, audit) {
  const binary = plan.binary || {};
  const testFlight = plan.runtime?.testFlight || {};
  return `# Release Candidate Evidence

- Candidate: \`${plan.release?.candidateId || 'unknown'}\`
- Source boundary accepted: ${audit.sourceInspection.sourceCommitMatches === true ? 'yes' : 'no'}
- Source clean: ${audit.sourceInspection.clean ? 'yes' : 'no'}
- Binary status: ${binary.status || 'missing'}
- Binary SHA-256: \`${binary.sha256 || 'missing'}\`
- Binary identity: \`${binary.bundleId || '?'} / ${binary.marketingVersion || '?'} (${binary.buildNumber || '?'}) / ${binary.teamId || '?'}\`
- TestFlight state: ${testFlight.status || 'missing'}
- TestFlight build: ${testFlight.buildNumber || 'missing'}
- Exact-build device checks passed: ${(plan.runtime?.deviceChecks || []).filter((item) => item.status === 'passed').length}

\`VALID\` or \`APP_STORE_ELIGIBLE\` does not imply TestFlight distribution, review readiness, approval, or a live storefront.
`;
}

function renderSubmissionPlan(plan, audit) {
  const requiredGates = SUBMISSION_GATES;
  const blockingGates = audit.gates
    .filter((gate) => requiredGates.includes(gate.id) && gate.status !== 'passed')
    .map((gate) => gate.id);
  const blockingWorkItems = submissionClosureWorkItems(audit);
  return canonicalJson({
    schemaVersion: 1,
    recordType: 'apple-app-store-submission-dry-run',
    releaseCandidateId: plan.release?.candidateId || '',
    releaseFingerprint: audit.releaseFingerprint,
    auditedStage: audit.stage.stage,
    preflightComplete: isSubmissionPreflight(audit),
    status: blockingWorkItems.length ? 'not_ready' : 'ready',
    requiredGates,
    blockingGates,
    blockingWorkItems,
    declaredStatus: plan.submission?.status || 'not_ready',
    target: {
      teamId: plan.release?.identity?.teamId || '',
      appStoreConnectAppId: plan.release?.identity?.appStoreConnectAppId || '',
      bundleId: plan.release?.identity?.bundleId || '',
      marketingVersion: plan.release?.marketingVersion || '',
      buildNumber: plan.release?.buildNumber || '',
    },
    effectClasses: [
      'local-only',
      'remote-draft',
      'next-version-visible',
      'immediately-public',
      'financial-or-legal',
      'submission',
      'release',
    ],
    externalWritesExecuted: false,
    retainedApprovalGates: [
      'first build upload',
      'tester invitation or public TestFlight link',
      'metadata, privacy, price, or region save',
      'Add for Review',
      'Submit for Review',
      'manual release or availability change',
    ],
  });
}

export function buildLaunchArtifacts(plan, audit) {
  const files = new Map();
  files.set('fact-map.md', renderFactMap(plan, audit));
  files.set('parallel-preparation.md', renderLaunchPreparationMarkdown(audit.preparation));
  files.set('positioning-and-aso.md', renderPositioning(plan));
  files.set('claim-evidence-matrix.md', renderClaimMatrix(plan));
  files.set('screenshots/storyboard.md', renderScreenshotStoryboard(plan));
  files.set('screenshots/asset-manifest.json', canonicalJson({
    schemaVersion: 1,
    recordType: 'apple-app-store-screenshot-asset-manifest',
    releaseCandidateId: plan.release?.candidateId || '',
    releaseFingerprint: audit.releaseFingerprint,
    assets: audit.assetInspections,
  }));
  files.set('review-notes.md', renderReviewNotes(plan));
  files.set('privacy-compliance.md', renderCompliance(plan));
  files.set('release-candidate.md', renderReleaseCandidate(plan, audit));
  files.set('submission-dry-run.json', renderSubmissionPlan(plan, audit));
  files.set('submission-readiness-receipt.json', renderSubmissionReadinessReceipt(audit));
  files.set('submission-review.zh-CN.md', renderChineseSubmissionReview(audit));
  files.set('readiness-report.json', canonicalJson(audit));
  files.set('readiness-report.md', renderReadinessMarkdown(audit));
  files.set('metadata/app-level.json', canonicalJson({
    schemaVersion: 1,
    recordType: 'apple-app-store-app-level-metadata',
    releaseCandidateId: plan.release?.candidateId || '',
    primaryCategory: plan.listing?.primaryCategory || '',
    secondaryCategory: plan.listing?.secondaryCategory || '',
    copyright: plan.listing?.copyright || { status: 'unknown', value: '' },
  }));
  const metadataPaths = new Set(['metadata/app-level.json']);
  for (const localization of plan.listing?.localizations || []) {
    if (!LOCALE_PATTERN.test(localization.locale || '')) {
      throw new Error(`localization locale is not path-safe: ${localization.locale || '<missing>'}`);
    }
    const metadataPath = `metadata/${localization.locale}.json`;
    const collisionKey = metadataPath.toLowerCase();
    if (metadataPaths.has(collisionKey)) {
      throw new Error(`localization metadata path collides case-insensitively: ${metadataPath}`);
    }
    metadataPaths.add(collisionKey);
    files.set(metadataPath, canonicalJson(localization));
  }
  return files;
}
