#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runUiCommand } from './devrules-lib/ui-command.mjs';

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-ui-swiftui-topology-'));
try {
  const files = {
    'DESIGN.md': '# Native, content-first design authority\n',
    'Apps/Demo/DemoApp.swift': [
      'import SwiftUI',
      '@main struct DemoApp: App {',
      '  var body: some Scene { WindowGroup { RootTabView() } }',
      '}',
      '',
    ].join('\n'),
    'Sources/Demo/Views/RootTabView.swift': [
      'import SwiftUI',
      'struct RootTabView: View {',
      '  var body: some View { TabView { HomeView(); SearchView() } }',
      '}',
      '',
    ].join('\n'),
    'Sources/Demo/Views/HomeView.swift': [
      'import SwiftUI',
      'struct HomeView: View {',
      '  var body: some View {',
      '    NavigationStack {',
      '      SampleSectionCard {',
      '        NavigationLink { FileDetailView() } label: { Text("Open") }',
      '      }',
      '    }',
      '  }',
      '}',
      '',
    ].join('\n'),
    'Sources/Demo/Views/SearchView.swift': 'import SwiftUI\nstruct SearchView: View { var body: some View { Text("Search") } }\n',
    'Sources/Demo/Views/FileDetailView.swift': 'import SwiftUI\nstruct FileDetailView: View { var body: some View { Text("Detail") } }\n',
    'Sources/Demo/Views/SampleVisualSystem.swift': [
      'import SwiftUI',
      'enum SampleVisualTokens { static let spacing = 16.0 }',
      'struct SampleSectionCard<Content: View>: View {',
      '  @ViewBuilder let content: Content',
      '  var body: some View { content.padding(SampleVisualTokens.spacing) }',
      '}',
      '',
    ].join('\n'),
    'Sources/Demo/Views/StructureInsightCapsule.swift': [
      'import SwiftUI',
      'struct StructureInsightCapsule: View { var body: some View { Text("Insight") } }',
      '',
    ].join('\n'),
    'Sources/Demo/Application/PreviewHelpers.swift': 'import SwiftUI\nfunc preview() -> some View { HomeView() }\n',
  };
  for (const [relPath, content] of Object.entries(files)) {
    await write(path.join(repo, relPath), content);
  }
  await write(path.join(repo, 'devrules/config.json'), `${JSON.stringify({
    schemaVersion: 1,
    ui: {
      enabled: true,
      mode: 'project_native',
      sourceGlobs: ['Apps/**/*.swift', 'Sources/**/*.swift'],
      authorityPaths: ['DESIGN.md'],
      blockingRules: [],
    },
  }, null, 2)}\n`);

  const result = await runUiCommand('surface', { repo, apply: true });
  assert.equal(result.exitCode, 0);
  const graph = JSON.parse(await fs.readFile(
    path.join(repo, 'devrules/reports/ui/product-surface-graph.json'),
    'utf8',
  ));
  const nodeFor = (relPath) => graph.nodes.find((node) => node.sourcePaths.includes(relPath));
  const app = nodeFor('Apps/Demo/DemoApp.swift');
  const root = nodeFor('Sources/Demo/Views/RootTabView.swift');
  const home = nodeFor('Sources/Demo/Views/HomeView.swift');
  const search = nodeFor('Sources/Demo/Views/SearchView.swift');
  const detail = nodeFor('Sources/Demo/Views/FileDetailView.swift');
  const visualSystem = nodeFor('Sources/Demo/Views/SampleVisualSystem.swift');
  const capsule = nodeFor('Sources/Demo/Views/StructureInsightCapsule.swift');

  assert.equal(app.kind, 'shell');
  assert.equal(root.kind, 'shell');
  assert.equal(root.parentId, app.id);
  assert.equal(root.parentBasis, 'surface_composition');
  assert.equal(home.kind, 'screen');
  assert.equal(search.kind, 'screen');
  assert.equal(home.parentId, root.id);
  assert.equal(search.parentId, root.id);
  assert.equal(detail.parentId, home.id);
  assert.equal(detail.parentBasis, 'navigation_reference');
  assert.equal(visualSystem.kind, 'component');
  assert.equal(capsule.kind, 'component');
  assert.equal(nodeFor('Sources/Demo/Application/PreviewHelpers.swift'), undefined);
  assert(graph.edges.some((edge) => (
    edge.from === home.id && edge.to === detail.id && edge.type === 'navigates_to'
  )));
  assert(graph.edges.some((edge) => (
    edge.from === home.id && edge.to === visualSystem.id && edge.type === 'uses_component'
  )));
  assert.equal(graph.summary.routes, 3);
  assert.equal(graph.summary.components, 2);
  process.stdout.write('ui surface graph selftest: PASS\n');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}
