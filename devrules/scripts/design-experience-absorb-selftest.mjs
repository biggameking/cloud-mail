#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { inspectExperienceSource, renderExperienceSynthesis } from './design-lib/experience-absorb.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'design-experience-six-repositories.json'), 'utf8'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-experience-absorb-'));

try {
  const firstReports = [];
  for (const repository of corpus.repositories) {
    const source = path.join(root, repository.id);
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'LICENSE'), `${repository.license}\n`, 'utf8');
    for (const [relative, content] of Object.entries(repository.files)) write(path.join(source, relative), `${content}\n`);
    write(path.join(source, 'ignored', 'node_modules', 'leak.ts'), 'approval renderer-registry');
    const before = snapshot(source);
    const report = inspectExperienceSource(source, {
      sourceLabel: repository.id,
      sourceUrl: `${repository.url}?credential=redacted`,
      revision: repository.revision,
      rightsMode: 'reference-only',
    });
    const actual = new Set(report.findings.map((finding) => finding.id));
    for (const expected of repository.expected) assert(actual.has(expected), `${repository.id} missed ${expected}`);
    assert(report.generatedBy === 'devrules-experience-absorb@4', 'v4 generator identity is required');
    assert(report.classification?.primary, 'report omitted source classification');
    assert(report.classification?.recommendedArtifact, 'report omitted recommended artifact boundary');
    assert(report.rights.reviewRequired && report.rights.sourceBytesReusable === false, 'rights must fail closed');
    assert(report.safety.sourceExecution === false && report.safety.sourceMutation === false, 'intake safety boundary failed');
    assert(report.decisions.every((decision) => decision.sourceBytesAllowed === false), 'candidate decisions must not authorize source-byte reuse');
    assert(!JSON.stringify(report).includes(root), 'report leaked an absolute path');
    assert(!JSON.stringify(report).includes('credential=redacted'), 'report leaked URL query data');
    assert(snapshot(source) === before, 'scanner mutated its source');
    assert(!report.findings.some((finding) => finding.files.some((file) => file.includes('node_modules'))), 'scanner traversed dependencies');
    firstReports.push(JSON.stringify(report));
    assert(renderExperienceSynthesis(report, `${repository.id}-original`).includes('clean-room original'), 'synthesis omitted authorship boundary');
    assert(renderExperienceSynthesis(report, `${repository.id}-original`).includes('ownership: shared'), 'synthesis omitted managed Markdown ownership');
  }
  const nativeDesignSource = path.join(root, 'native-design-system');
  write(path.join(nativeDesignSource, 'LICENSE'), 'MIT fixture\n');
  write(path.join(nativeDesignSource, 'Theme.swift'), 'import SwiftUI\n// design system theme tokens\npublic struct TactileButton: View { var body: some View { Text("Go") } }\n#Preview { TactileButton() }\n');
  const nativeDesignReport = inspectExperienceSource(nativeDesignSource, {
    sourceLabel: 'native-design-system', sourceUrl: 'https://example.test/native-design-system', revision: 'native1234', rightsMode: 'reference-only',
  });
  assert(nativeDesignReport.classification.primary === 'design-system', 'native component library should not be misclassified as an Experience Pack');
  assert(nativeDesignReport.classification.recommendedArtifact === 'design-pack-and-platform-adapter', 'native design system should route to Design Pack plus adapter');
  assert(nativeDesignReport.synthesis.requiredOutputs.includes('style.json'), 'design-system synthesis omitted Design Pack outputs');
  assert(!nativeDesignReport.synthesis.requiredOutputs.includes('experience.json'), 'design-system synthesis incorrectly required Experience Pack outputs');
  assert(renderExperienceSynthesis(nativeDesignReport, 'native-design-original').includes('Do not author an Experience Pack'), 'synthesis omitted the design-system routing boundary');

  // A design Skill may discuss user confirmation, before/after examples, runtime
  // rendering, or a demo replay without owning an Agent event runtime. Those
  // incidental words must not manufacture an Experience Pack recommendation.
  const designSkillSource = path.join(root, 'design-workflow-skill');
  write(path.join(designSkillSource, 'LICENSE'), 'MIT fixture\n');
  write(path.join(designSkillSource, 'skills', 'visual-craft', 'SKILL.md'), [
    '---',
    'name: visual-design',
    'description: Design a deliberate interface using tokens, themes, and rendered critique.',
    '---',
    'Ask for confirmation before a destructive redesign. Read the project design.md and tokens.',
    'Compare a before screenshot with an after screenshot, then revise the visual hierarchy.',
  ].join('\n'));
  write(path.join(designSkillSource, 'site', 'demo.js'), 'function replay() { document.body.classList.toggle("visible"); }\n');
  write(path.join(designSkillSource, 'site', 'example.html'), '<p>Product copy: ordering, dedup, and replay keep reports honest.</p>\n');
  const designSkillReport = inspectExperienceSource(designSkillSource, {
    sourceLabel: 'design-workflow-skill', sourceUrl: 'https://example.test/design-workflow-skill', revision: 'design1234', rightsMode: 'reference-only',
  });
  assert(designSkillReport.classification.primary === 'design-workflow-skill', 'Agent-facing design guidance should route to its owning workflow/Skill');
  assert(designSkillReport.classification.recommendedArtifact === 'ui-workflow-and-visual-evaluation-corpus', 'design Skill should recommend a UI workflow and evaluation corpus');
  assert(!designSkillReport.findings.some(({ id }) => id === 'hitl-approval'), 'generic confirmation must not count as HITL evidence');
  assert(!designSkillReport.findings.some(({ id }) => id === 'replay-trace'), 'demo or product-copy replay must not count as event-trace evidence');
  assert(!designSkillReport.synthesis.requiredOutputs.includes('experience.json'), 'design Skill synthesis incorrectly required Experience Pack outputs');
  assert(renderExperienceSynthesis(designSkillReport, 'design-skill-original').includes('domain workflow and evaluation source'), 'design Skill synthesis omitted its owning-artifact boundary');

  // Regression shape derived from the independently reviewed diagram-design capability cluster.
  // It records only generic signals plus the pinned evidence identity; no upstream source bytes are stored.
  const visualSource = path.join(root, 'visual-explanation-system');
  write(path.join(visualSource, 'LICENSE'), 'MIT fixture\n');
  write(path.join(visualSource, 'SKILL.md'), 'Choose a semantic diagram type before layout grammar. Export self-contained HTML with inline SVG. Import Mermaid and draw.io by redrawing facts, not source styling.\n');
  write(path.join(visualSource, 'scripts', 'verify-geometry.py'), 'verify_geometry = "label-fit area-fidelity fidelity-ledger screenshot-freshness render-manifest"\n');
  write(path.join(visualSource, 'fixtures', 'accessible.svg'), '<svg viewBox="0 0 100 100" role="img" aria-labelledby="title"><title id="title">Synthetic visual</title></svg>\n');
  const visualReport = inspectExperienceSource(visualSource, {
    sourceLabel: 'diagram-design-regression',
    sourceUrl: 'https://github.com/cathrynlavery/diagram-design',
    revision: '4b573616cbc0592c5d4d57ade0b22c3f72d36dcf',
    rightsMode: 'reference-only',
  });
  assert(visualReport.classification.primary === 'visual-explanation-system', 'diagram capability cluster should have an independent visual-explanation classification');
  assert(visualReport.classification.recommendedArtifact === 'visual-explanation-contract', 'diagram capability cluster should route to a visual explanation contract');
  assert(visualReport.synthesis.requiredOutputs.includes('visual-explanation-brief.md'), 'visual synthesis omitted its owning brief');
  assert(visualReport.synthesis.requiredOutputs.includes('project-native-visual-artifact'), 'visual synthesis should preserve the target project output format');
  assert(!visualReport.synthesis.requiredOutputs.includes('experience.json'), 'visual synthesis incorrectly required Experience Pack outputs');
  const visualSynthesis = renderExperienceSynthesis(visualReport, 'visual-explanation-original');
  assert(visualSynthesis.includes('Confirm that a visual materially outperforms prose or a table'), 'visual synthesis omitted the usefulness gate');
  assert(visualSynthesis.includes('fidelity ledger'), 'visual synthesis omitted source-fidelity proof');

  const weakSource = path.join(root, 'weak-reference');
  write(path.join(weakSource, 'README.md'), 'A small collection of unrelated notes.\n');
  const weakReport = inspectExperienceSource(weakSource, {
    sourceLabel: 'weak-reference', sourceUrl: 'https://example.test/weak-reference', revision: 'weak1234', rightsMode: 'reference-only',
  });
  assert(weakReport.classification.primary === 'undetermined', 'weak evidence should remain undetermined');
  assert(weakReport.synthesis.requiredOutputs.join(',') === 'reference-review.md,rights-review.md', 'undetermined evidence should stop at review outputs');
  const secondReports = corpus.repositories.map((repository) => JSON.stringify(inspectExperienceSource(path.join(root, repository.id), {
    sourceLabel: repository.id, sourceUrl: repository.url, revision: repository.revision, rightsMode: 'reference-only',
  })));
  assert(firstReports.map(stripUrl).join('\n') === secondReports.map(stripUrl).join('\n'), 'absorption reports are not deterministic');
  process.stdout.write('[design-experience-absorb-selftest] OK — repository shapes, artifact-specific routing, clean-room decisions, privacy, determinism, and read-only safety passed\n');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

function stripUrl(value) {
  const parsed = JSON.parse(value);
  parsed.source.url = null;
  return JSON.stringify(parsed);
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function snapshot(directory) {
  const rows = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else rows.push(`${path.relative(directory, full)}:${fs.readFileSync(full).toString('base64')}`);
    }
  };
  visit(directory);
  return rows.join('\n');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
