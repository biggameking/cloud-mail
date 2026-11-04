import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { observeWebsiteRegion } from './design-lib/website-observation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log(`PASS ${name}`); }
const route = prompt => routeFractalContext(root, { prompt, prefix: '.', maxRoutes: 12 });
for (const prompt of [
  '克隆 https://example.com',
  '克隆这个网站 https://example.com',
  'https://example.com 克隆一下',
  '请帮我克隆：https://example.com',
  'clone https://example.com',
  '克隆网站 https://example.com/，还原布局和交互',
  '请复刻 https://example.com/pricing 到当前Vue项目，不改变已有路由',
  'Clone https://example.com/ into the existing app with faithful interactions',
  'Rebuild this website with our approved branding and real local functions',
]) check(`website route: ${prompt}`, () => {
  const result = route(prompt);
  assert.ok(result.routes.some(item => item.id === 'website-reconstruction'));
  // Design-direction is module-owned, not a central routing-corpus node.
  // Keep the negative guarantee here where the complete router is exercised.
  assert.ok(!result.routes.some(item => item.id === 'design-direction-exploration'));
  assert.equal(result.receipt.unresolvedDependencies.length, 0);
});
for (const prompt of [
  'https://example.com',
  '只研究 https://example.com/ 的网站克隆能力，不要实现',
  'Only analyze this website; do not clone or implement it',
  'git clone https://github.com/example/site.git',
  'Reproduce this screenshot pixel-perfect at its viewport',
  'Reproduce this image https://example.com/mockup.png as native iOS UI',
  '还原 https://example.com/reference.jpg 这张参考图',
  'Fix the existing checkout API response parsing bug',
  '深度研究这个网站克隆仓库 https://github.com/example/cloner 并对比现有工作系统',
  'Explain how to clone this website https://example.com/',
  '麻烦看下，深度研究这个网站克隆仓库 https://github.com/example/cloner 并对比现有工作系统',
  '请帮我深度研究这个网站克隆仓库 https://github.com/example/cloner 并对比现有工作系统',
  'Could you help: 深度研究这个网站克隆仓库 https://github.com/example/cloner 并对比现有工作系统',
]) check(`preserved non-website task: ${prompt}`, () => {
  assert.ok(!route(prompt).routes.some(item => item.id === 'website-reconstruction'));
});

const module = JSON.parse(fs.readFileSync(path.join(root, 'modules/design-intelligence-hub/module.json')));
check('existing hub owns the composition without a new Skill', () => {
  assert.ok(module.activation.routes.includes('website-reconstruction'));
  for (const source of ['workflows/website-reconstruction.md', 'scripts/design-lib/website-observation.mjs']) {
    assert.ok(module.resources.some(item => item.source === source));
  }
  assert.ok(module.resources.some(item => item.id === 'website-component-brief'
    && item.source === 'templates/design-hub/website-component-brief.template.md'));
  assert.deepEqual(module.provides.capabilities, ['design.hub-contract@1']);
});

// Small independent DOM contract double; the separate browser smoke verifies
// actual layout/style behavior, not this mock. No model output is being scored.
const originalDocument = globalThis.document;
const box = { toJSON: () => ({ x: 0, y: 0, width: 100, height: 30 }) };
const style = new Proxy({ padding: '0px', boxShadow: 'none', transform: 'none',
  content: 'none', color: 'rgb(0, 0, 0)', scrollPaddingTop: '100px', scrollMarginTop: '110px' }, { get: (value, key) => value[key] ?? '' });
const view = { innerWidth: 1440, innerHeight: 900, devicePixelRatio: 1, scrollX: 0, scrollY: 0,
  getComputedStyle: () => style };
const doc = { URL: 'https://example.com/catalog?token=not-a-real-secret', baseURI: 'https://example.com/',
  defaultView: view, fonts: { status: 'loaded' }, querySelector: () => selected };
const text = content => ({ nodeType: 3, textContent: content });
const element = (tag, children = []) => ({ nodeType: 1, tagName: tag.toUpperCase(), id: '',
  childNodes: children, ownerDocument: doc, getAttribute: () => null,
  hasAttribute: () => false,
  getBoundingClientRect: () => box, isContentEditable: false, shadowRoot: null });
let selected = element('div', [text('before '), element('strong', [text('middle')]), text(' after')]);
globalThis.document = doc;
try {
  check('ordered mixed text and explicit resets survive', () => {
    const result = observeWebsiteRegion('#mixed');
    assert.deepEqual(result.tree.content.map(item => item.kind), ['text', 'element', 'text']);
    assert.equal(result.tree.content[0].text, 'before ');
    assert.equal(result.tree.content[2].text, ' after');
    assert.equal(result.tree.styles.padding, '0px');
    assert.equal(result.tree.styles.boxShadow, 'none');
    assert.equal(result.tree.styles.transform, 'none');
    assert.equal(result.tree.styles.scrollPaddingTop, '100px');
    assert.equal(result.tree.styles.scrollMarginTop, '110px');
    assert.equal(result.source.url, 'https://example.com/catalog');
    assert.equal(result.source.queryOmitted, true);
  });
  check('25 siblings are not silently reduced to 20', () => {
    selected = element('div', Array.from({ length: 25 }, (_, index) => element('p', [text(String(index))])));
    const result = observeWebsiteRegion('#siblings');
    assert.equal(result.tree.content.length, 25);
    assert.equal(result.coverage.selectedTraversalComplete, true);
  });
  check('small budget marks remaining work and never claims completeness', () => {
    const result = observeWebsiteRegion('#siblings', { maxNodes: 3 });
    assert.equal(result.coverage.selectedTraversalComplete, false);
    assert.ok(result.coverage.gaps.some(item => item.kind === 'traversal-limit'));
    assert.ok(result.coverage.nodes <= 3);
  });
  check('long text remainder is explicit', () => {
    selected = element('div', [text('A'.repeat(200) + 'END')]);
    const result = observeWebsiteRegion('#long', { maxText: 32 });
    assert.ok(result.coverage.gaps.some(item => item.kind === 'text-limit'));
    assert.equal(result.coverage.selectedTraversalComplete, false);
  });
  check('form values and editable content are not serialized', () => {
    selected = element('div', [element('input'), element('textarea', [text('DO_NOT_CAPTURE')])]);
    selected.childNodes[0].value = 'DO_NOT_CAPTURE';
    const result = observeWebsiteRegion('#form');
    assert.ok(!JSON.stringify(result).includes('DO_NOT_CAPTURE'));
    assert.equal(result.coverage.selectedTraversalComplete, false);
  });
  check('Canvas and inaccessible internals require another channel', () => {
    selected = element('div', [element('canvas'), element('iframe'), element('custom-control')]);
    const result = observeWebsiteRegion('#mixed-renderer');
    for (const kind of ['canvas-internals', 'frame-not-traversed', 'custom-element-unexposed']) {
      assert.ok(result.coverage.gaps.some(item => item.kind === kind));
    }
    assert.equal(result.coverage.renderedSemanticsComplete, false);
  });
  check('invalid budgets and options fail visibly', () => {
    for (const options of [{ maxNodes: 0 }, { maxDepth: Infinity }, { maxText: -1 }, { unsafe: true }]) {
      assert.throws(() => observeWebsiteRegion('#x', options));
    }
  });
  check('navigation destination and real control state are observable', () => {
    const link = element('a', [text('Guide')]);
    link.href = 'https://example.com/guide?token=DO_NOT_CAPTURE#make';
    link.hasAttribute = name => name === 'href';
    link.getAttribute = name => name === 'aria-current' ? 'page' : null;
    const button = element('button', [text('Undo')]);
    button.hasAttribute = name => name === 'disabled';
    button.getAttribute = name => name === 'aria-pressed' ? 'true' : null;
    selected = element('nav', [link, button]);
    const result = observeWebsiteRegion('nav');
    assert.equal(result.tree.content[0].link.url, 'https://example.com/guide');
    assert.equal(result.tree.content[0].link.queryOmitted, true);
    assert.equal(result.tree.content[0].current, 'page');
    assert.equal(result.tree.content[1].disabled, true);
    assert.equal(result.tree.content[1].pressed, 'true');
    assert.ok(!JSON.stringify(result).includes('DO_NOT_CAPTURE'));
  });
} finally {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
}
console.log(JSON.stringify({ status: 'pass', checks, scope: 'routing, composition and observation contract; not whole-site fidelity' }));
