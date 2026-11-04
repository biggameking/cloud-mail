// Pure renderer for a project showcase page (docs/showcase/index.html). It only arranges the
// validated authored content and the derived repository facts it is given;
// every sentence on the page comes from one of those two inputs. The page is
// a visual overview: identifiers, file paths and event names stay out of the
// reading surface and appear only in the folded maintainer appendix.

const STATUS_LABELS = Object.freeze({
  implemented: '已实现 · 可验证',
  'in-development': '正在开发',
  planned: '计划中',
  'no-evidence': '尚无证据',
});

const BENCHMARK_NAMES = Object.freeze({
  'codex-native-goal': 'Codex 原生目标',
  'devrules-goal-v1': '旧判定规则',
  'devrules-goal-v2': '新判定规则',
});

const PALETTE = Object.freeze(['violet', 'teal', 'coral', 'amber', 'sky', 'pink', 'green', 'indigo', 'orange', 'lime']);

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Authored strings may reference derived numbers as {{key}} so no count or
// version is typed by hand. The renderer is synchronous and sets these once
// per render.
let placeholderValues = {};

export function showcasePlaceholders(facts) {
  const hosts = facts.hosts || [];
  const values = {
    name: facts.release.name,
    version: facts.release.version,
    releaseCount: facts.release.releaseCount,
    firstReleaseDate: facts.release.firstReleaseDate,
    moduleCount: facts.modules.length,
    domainCount: facts.domains.length,
  };
  if (facts.release.revision != null) values.revision = facts.release.revision;
  if (facts.inventory) Object.assign(values, { sourceFiles: facts.inventory.sourceFiles, testFiles: facts.inventory.testFiles });
  if (hosts.length) Object.assign(values, { hostCount: hosts.length, integratedHostCount: hosts.filter((host) => host.adapterStatus === 'integrated').length });
  if (facts.selftestCount != null) values.selftestCount = facts.selftestCount;
  if (facts.enforcement) Object.assign(values, { enforceCount: facts.enforcement.byCompiled['compiled-enforce'], machineClaiming: facts.enforcement.machineClaiming, gaps: facts.enforcement.gaps });
  return values;
}

function fill(value) {
  return String(value ?? '').replace(/\{\{(\w+)\}\}/g, (match, key) => (key in placeholderValues ? String(placeholderValues[key]) : match));
}

// Minimal inline markup for authored strings: `code` and **strong**.
function md(value) {
  return esc(fill(value))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function paths(list) {
  return (list || []).map((item) => `<code class="path">${esc(item)}</code>`).join(' ');
}

function percent(value) {
  if (value === null || value === undefined) return '—';
  return `${Math.round(value * 1000) / 10}%`;
}

// ---------------------------------------------------------------------------
// Flow diagram layout (task → release)

const NODE_W = 176;
const NODE_H = 66;
const GAP_X = 58;
const GAP_Y = 54;
const PAD = 24;

function centerOf(box) {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

function anchor(box, toward) {
  const c = centerOf(box);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (Math.abs(dx) * box.h > Math.abs(dy) * box.w) {
    return { x: dx > 0 ? box.x + box.w : box.x, y: c.y };
  }
  return { x: c.x, y: dy > 0 ? box.y + box.h : box.y };
}

// Returns an SVG path and a label position. Forward edges are straight; loop
// edges are routed so they never cross a node: an arc above the row for
// same-row loops, a straight offset line for adjacent rows in one column, and
// otherwise a route around the whole diagram through the top margin.
function wideEdge(from, to, loop) {
  if (!loop) {
    const a = anchor(from, centerOf(to));
    const b = anchor(to, centerOf(from));
    return { d: `M${a.x},${a.y} L${b.x},${b.y}`, label: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 7, anchor: 'middle' } };
  }
  if (from.y === to.y) {
    const a = { x: from.x + from.w / 2, y: from.y };
    const b = { x: to.x + to.w / 2, y: to.y };
    const top = from.y - 44;
    return { d: `M${a.x},${a.y} C${a.x},${top} ${b.x},${top} ${b.x},${b.y}`, label: { x: (a.x + b.x) / 2, y: top + 4, anchor: 'middle' } };
  }
  const colStep = from.w + GAP_X;
  const rowStep = from.h + GAP_Y;
  if (from.x !== to.x && from.y !== to.y && Math.abs(from.x - to.x) <= colStep && Math.abs(from.y - to.y) <= rowStep) {
    const right = to.x > from.x;
    const up = to.y < from.y;
    const a = { x: from.x + (right ? from.w - 24 : 24), y: up ? from.y : from.y + from.h };
    const b = { x: to.x + (right ? 24 : to.w - 24), y: up ? to.y + to.h : to.y };
    return { d: `M${a.x},${a.y} L${b.x},${b.y}`, label: { x: (a.x + b.x) / 2 + 8, y: (a.y + b.y) / 2 + 4, anchor: 'start' } };
  }
  if (from.x === to.x && Math.abs(from.y - to.y) <= rowStep) {
    const x = from.x + from.w - 28;
    const [a, b] = from.y > to.y ? [from.y, to.y + to.h] : [from.y + from.h, to.y];
    return { d: `M${x},${a} L${x},${b}`, label: { x: x + 8, y: (a + b) / 2 + 4, anchor: 'start' } };
  }
  const start = { x: from.x, y: from.y + from.h / 2 };
  const end = { x: to.x + to.w / 2, y: to.y };
  const left = 10;
  const top = 12;
  return {
    d: `M${start.x},${start.y} L${left},${start.y} L${left},${top} L${end.x},${top} L${end.x},${end.y}`,
    label: { x: (left + end.x) / 2, y: top + 14, anchor: 'middle' },
  };
}

function wrapLabel(text, max) {
  const chars = [...String(text || '')];
  if (chars.length <= max) return [chars.join('')];
  return [chars.slice(0, max).join(''), chars.slice(max, max * 2).join('')];
}

// Side labels in the single-column layout have little room: break after the
// first full-width colon, or in the middle of a long label.
function edgeLabelLines(label, compact) {
  const text = String(label);
  if (!compact || [...text].length <= 6) return [text];
  const colon = text.indexOf('：');
  if (colon > 0) return [text.slice(0, colon + 1), text.slice(colon + 1)];
  const chars = [...text];
  const half = Math.ceil(chars.length / 2);
  return [chars.slice(0, half).join(''), chars.slice(half).join('')];
}

function diagramSvg(id, diagram, layout) {
  const nodes = diagram.nodes;
  const boxes = new Map();
  let width = 0;
  let height = 0;
  // Reserve the top/left margin only when a loop edge is routed through it.
  const rowOf = new Map(nodes.map((node) => [node.id, node.pos[1]]));
  const colOf = new Map(nodes.map((node) => [node.id, node.pos[0]]));
  const loops = diagram.edges.filter((edge) => edge[3] === 'loop');
  const around = loops.some(([from, to]) => Math.abs(colOf.get(from) - colOf.get(to)) > 1 || Math.abs(rowOf.get(from) - rowOf.get(to)) > 1);
  const arcTop = loops.some(([from, to]) => rowOf.get(from) === 0 && rowOf.get(to) === 0);
  const left = layout === 'wide' && around ? PAD + 20 : PAD;
  const top = layout === 'wide' && (around || arcTop) ? PAD + 40 : PAD;
  nodes.forEach((node, index) => {
    const [col, row] = layout === 'wide' ? node.pos : [0, index];
    const box = { x: left + col * (NODE_W + GAP_X), y: top + row * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H };
    boxes.set(node.id, box);
    width = Math.max(width, box.x + box.w + PAD);
    height = Math.max(height, box.y + box.h + PAD);
  });
  if (layout === 'narrow') width += 150;
  const order = new Map(nodes.map((node, index) => [node.id, index]));
  const edges = diagram.edges.map(([from, to, label, style]) => {
    const a = boxes.get(from);
    const b = boxes.get(to);
    let d;
    let labelPos;
    if (layout === 'narrow' && order.get(to) !== order.get(from) + 1) {
      const start = { x: a.x + a.w, y: a.y + a.h / 2 };
      const end = { x: b.x + b.w, y: b.y + b.h / 2 };
      const reach = 30 + Math.abs(order.get(to) - order.get(from)) * 12;
      d = `M${start.x},${start.y} C${start.x + reach},${start.y} ${end.x + reach},${end.y} ${end.x},${end.y}`;
      labelPos = { x: a.x + a.w + 10 + reach * 0.75, y: (start.y + end.y) / 2, anchor: 'start' };
    } else if (layout === 'narrow') {
      d = `M${a.x + a.w / 2},${a.y + a.h} L${b.x + b.w / 2},${b.y}`;
      labelPos = { x: a.x + a.w / 2 + 8, y: (a.y + a.h + b.y) / 2 + 4, anchor: 'start' };
    } else {
      ({ d, label: labelPos } = wideEdge(a, b, style === 'loop'));
    }
    return `<g class="edge${style === 'loop' ? ' edge-loop' : ''}" data-from="${esc(from)}" data-to="${esc(to)}">`
      + `<path d="${d}" marker-end="url(#${id}-arrow-${layout})"/>`
      + (label ? `<text x="${labelPos.x}" y="${labelPos.y}" text-anchor="${labelPos.anchor}" class="edge-label">${edgeLabelLines(label, layout === 'narrow' && labelPos.anchor === 'start' && order.get(to) !== order.get(from) + 1)
        .map((line, index) => `<tspan x="${labelPos.x}" dy="${index ? 14 : 0}">${esc(line)}</tspan>`).join('')}</text>` : '')
      + '</g>';
  }).join('');
  const nodeSvg = nodes.map((node, index) => {
    const box = boxes.get(node.id);
    const lines = wrapLabel(node.label, 9);
    const title = lines.map((line, index) => `<tspan x="${box.x + 14}" dy="${index === 0 ? 0 : 18}">${esc(line)}</tspan>`).join('');
    return `<g class="node" data-node="${esc(node.id)}" data-order="${index}" data-diagram="${esc(id)}" role="button" tabindex="0" aria-label="${esc(`${node.label}：${node.plain}`)}">`
      + `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10"/>`
      + `<text x="${box.x + 14}" y="${box.y + (lines.length > 1 ? 24 : 28)}" class="node-title">${title}</text>`
      + `<text x="${box.x + 14}" y="${box.y + box.h - 12}" class="node-sub">${esc(node.sub || `第 ${index + 1} 步`)}</text>`
      + '</g>';
  }).join('');
  return `<svg class="diagram diagram-${layout}" viewBox="0 0 ${width} ${height}" style="max-width:${width}px" role="group" aria-labelledby="${id}-title ${id}-desc" preserveAspectRatio="xMidYMin meet">`
    + `<defs><marker id="${id}-arrow-${layout}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrow"/></marker></defs>`
    + edges + nodeSvg + '</svg>';
}


function flowBlock(id, diagram) {
  const items = diagram.nodes.map((node, index) => `<li id="${esc(id)}-item-${esc(node.id)}" data-item="${esc(node.id)}"><strong>${index + 1}. ${esc(node.label)}</strong> <span>${md(node.plain)}</span></li>`).join('');
  return `<figure class="figure flow-figure" id="${esc(id)}">
    <figcaption><span id="${esc(id)}-title" class="figure-title">${esc(diagram.title)}</span><span id="${esc(id)}-desc" class="figure-desc">${md(diagram.description)}</span></figcaption>
    <div class="diagram-frame">${diagramSvg(id, diagram, 'wide')}${diagramSvg(id, diagram, 'narrow')}</div>
    <div class="player" data-player="flow" data-target="${esc(id)}">
      <button type="button" data-action="prev" aria-label="上一步">◀</button>
      <button type="button" class="play" data-action="play">▶ 按顺序推进</button>
      <button type="button" data-action="next" aria-label="下一步">▶|</button>
      <span class="progress" aria-hidden="true"></span>
    </div>
    <div class="detail" id="${esc(id)}-detail" aria-live="polite"><p class="muted">点 ▶ 或点选任一节点。</p></div>
    <ol hidden>${items}</ol>
  </figure>`;
}

// ---------------------------------------------------------------------------
// Architecture scene: authored nodes and connections, played as a story.

function hostShortNames(content, facts) {
  const integrated = facts.hosts.filter((host) => host.adapterStatus === 'integrated').map((host) => content.hosts[host.id]);
  const entry = facts.hosts.filter((host) => host.adapterStatus === 'entry-only' && host.id !== 'future-agent').map((host) => content.hosts[host.id]);
  return { integrated, entry };
}

function polyline(points) {
  return `M${points.map((point) => point.join(',')).join(' L')}`;
}

function longestSegmentMid(points) {
  let best = { length: -1, x: 0, y: 0, vertical: false };
  for (let index = 1; index < points.length; index += 1) {
    const [x1, y1] = points[index - 1];
    const [x2, y2] = points[index];
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length > best.length) best = { length, x: (x1 + x2) / 2, y: (y1 + y2) / 2, vertical: Math.abs(x2 - x1) < Math.abs(y2 - y1) };
  }
  return best;
}

function sceneSvg(content, facts) {
  const scene = content.architecture.scene;
  const hosts = hostShortNames(content, facts);
  const groups = scene.groups.map((group) => `<g class="sgroup"><rect x="${group.x}" y="${group.y}" width="${group.w}" height="${group.h}" rx="22"/><text x="${group.x + 18}" y="${group.y + group.h - 16}">${esc(group.label)}</text></g>`).join('');
  const edges = scene.edges.map((edge) => {
    const d = polyline(edge.points);
    const mid = longestSegmentMid(edge.points);
    const label = mid.vertical
      ? `<text x="${mid.x + 8}" y="${mid.y + 4}" class="slabel">${esc(edge.label)}</text>`
      : `<text x="${mid.x}" y="${mid.y - 8}" text-anchor="middle" class="slabel">${esc(edge.label)}</text>`;
    return `<g class="sedge" data-sedge="${esc(edge.id)}"><path d="${d}"/>${label}<circle class="sdot" r="6"><animateMotion dur="1.3s" repeatCount="indefinite" begin="indefinite" path="${d}"/></circle></g>`;
  }).join('');
  const nodes = scene.nodes.map((node) => {
    const lines = node.kind === 'hosts' && facts.hosts.length
      ? [hosts.integrated.slice(0, 2).join(' · '), hosts.integrated.slice(2, 4).join(' · '), hosts.integrated.slice(4).join(' · '), hosts.entry.length ? `+${hosts.entry.length} 个仅入口` : ''].filter(Boolean)
      : [node.sub];
    const sub = lines.map((line, index) => `<text x="${node.x + 16}" y="${node.y + 50 + index * 17}" class="ssub">${esc(line)}</text>`).join('');
    return `<g class="snode tone-${esc(node.tone)}" data-snode="${esc(node.id)}" role="button" tabindex="0" aria-label="${esc(`${node.label}：${node.note}`)}">`
      + `<rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="16"/>`
      + `<text x="${node.x + 16}" y="${node.y + 29}" class="stitle">${esc(node.label)}</text>${sub}</g>`;
  }).join('');
  return `<svg class="scene-svg" viewBox="0 0 ${scene.width} ${scene.height}" style="max-width:${scene.width}px;min-width:${Math.min(680, scene.width)}px" role="group" aria-labelledby="scene-title">
    <defs>
      <marker id="scene-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="sarrow"/></marker>
      <marker id="scene-arrow-on" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="sarrow-on"/></marker>
    </defs>${groups}${edges}${nodes}</svg>`;
}

function architectureSection(content, facts) {
  const arch = content.architecture;
  const scene = arch.scene;
  const hosts = hostShortNames(content, facts);
  const names = content.moduleNames;
  const details = scene.nodes.map((node) => {
    const extra = node.kind === 'hosts' && facts.hosts.length
      ? `<p class="chips">${hosts.integrated.map((name) => `<span class="chip chip-on">${esc(name)}</span>`).join('')}${hosts.entry.map((name) => `<span class="chip chip-dash">${esc(name)}</span>`).join('')}</p><p class="small muted">实线：有钩子深度接入；虚线：只读入口说明。</p>`
      : node.modules?.length ? `<p class="chips">${node.modules.map((id) => `<button type="button" class="chip chip-btn" data-module-open="${esc(id)}">${esc(names[id])}</button>`).join('')}</p><div class="inline-note" aria-live="polite"><p class="muted small">点上面的模块，看它负责什么、举个例子。</p></div>` : '';
    return `<div hidden data-snode-detail="${esc(node.id)}"><p><strong>${esc(node.label)}</strong> ${md(node.note)}</p>${extra}</div>`;
  }).join('');
  const steps = scene.steps.map((step, index) => `<li data-scene-step="${index}" data-nodes="${esc(step.nodes.join(' '))}" data-edges="${esc(step.edges.join(' '))}" tabindex="0" role="button"><span class="n">${index + 1}</span><span class="t"><b>${esc(step.title)}</b><small>${md(step.text)}</small></span></li>`).join('');
  return `<section id="architecture" class="section sec-violet">
  <p class="kicker">整体架构</p>
  <h2 id="scene-title">${md(arch.title)}</h2>
  <div class="scene">
    <div class="scene-frame"><div class="scene-scroll">${sceneSvg(content, facts)}</div><p class="swipe">← 左右滑动查看全图 →</p></div>
    <ol class="story">${steps}</ol>
  </div>
  <div class="player" data-player="scene">
    <button type="button" data-action="prev" aria-label="上一步">◀</button>
    <button type="button" class="play" data-action="play">▶ 播放全过程</button>
    <button type="button" data-action="next" aria-label="下一步">▶|</button>
    <span class="progress" aria-hidden="true"></span>
  </div>
  <div class="detail" id="scene-detail" aria-live="polite"><p class="muted">点 ▶ 看完整过程，或点选图中任一方块。</p></div>
  ${details}
</section>`;
}

// ---------------------------------------------------------------------------
// Module collaboration: capability groups layered by cross-group dependency,
// plus the longest dependency chains read from the foundation upwards.

function groupStructure(content, facts) {
  const groups = content.groups.filter((group) => group.modules.length);
  const groupOf = new Map();
  for (const group of groups) for (const id of group.modules) groupOf.set(id, group.id);
  const deps = new Map(groups.map((group) => [group.id, new Set()]));
  const links = new Map();
  for (const module of facts.modules) {
    const from = groupOf.get(module.id);
    for (const dep of module.requires) {
      const to = groupOf.get(dep);
      if (!from || !to || from === to) continue;
      deps.get(from).add(to);
      links.set(`${from}>${to}`, (links.get(`${from}>${to}`) || 0) + 1);
    }
  }
  const dependents = new Map(groups.map((group) => [group.id, new Set()]));
  for (const [from, set] of deps) for (const to of set) dependents.get(to).add(from);
  const standalone = groups.filter((group) => !deps.get(group.id).size && !dependents.get(group.id).size);
  const layered = groups.filter((group) => !standalone.includes(group));
  const depth = new Map();
  const depthOf = (id, seen = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const value = deps.get(id).size ? 1 + Math.max(...[...deps.get(id)].map((dep) => depthOf(dep, seen))) : 0;
    depth.set(id, value);
    return value;
  };
  layered.forEach((group) => depthOf(group.id));
  const maxDepth = Math.max(0, ...layered.map((group) => depth.get(group.id)));
  const rows = Array.from({ length: maxDepth + 1 }, (_, level) => layered.filter((group) => depth.get(group.id) === level));
  // Without any cross-group dependency every group is independent: lay them
  // out side by side as one layer instead of an empty stack.
  if (!layered.length) return { groups, groupOf, deps, links, standalone: [], rows: [standalone], maxDepth: 0, independent: true };
  return { groups, groupOf, deps, links, standalone, rows, maxDepth, independent: false };
}

function groupGraphSvg(content, structure) {
  const W = 216;
  const H = 108;
  const GX = 26;
  const GY = 64;
  const mainWidth = Math.max(...structure.rows.map((row) => row.length), 1) * (W + GX) - GX + 60;
  const sideX = mainWidth + 40;
  const width = structure.standalone.length ? sideX + W + 30 : mainWidth;
  const height = Math.max(structure.rows.length * (H + GY) - GY + 90, structure.standalone.length * (H + 18) + 70);
  const colorIndex = new Map(content.groups.map((group, index) => [group.id, PALETTE[index % PALETTE.length]]));
  const boxes = new Map();
  structure.rows.forEach((row, level) => {
    const rowWidth = row.length * (W + GX) - GX;
    row.forEach((group, index) => boxes.set(group.id, {
      x: 30 + (mainWidth - 60 - rowWidth) / 2 + index * (W + GX),
      y: 50 + (structure.maxDepth - level) * (H + GY),
    }));
  });
  structure.standalone.forEach((group, index) => boxes.set(group.id, { x: sideX, y: 50 + index * (H + 18) }));
  const names = content.moduleNames;
  const levelOf = new Map();
  structure.rows.forEach((row, level) => row.forEach((group) => levelOf.set(group.id, level)));
  const edges = [];
  for (const [from, set] of structure.deps) {
    const targets = [...set];
    targets.forEach((to, index) => {
      const a = boxes.get(from);
      const b = boxes.get(to);
      const x1 = a.x + W / 2 + (index - (targets.length - 1) / 2) * 34;
      const y1 = a.y + H;
      const x2 = b.x + W / 2 + ((a.x - b.x) / W) * 18;
      const y2 = b.y;
      const mid = (y1 + y2) / 2;
      let d = `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
      // An edge that skips a layer passes through the nearest gap of the
      // layer in between instead of crossing its boxes.
      const between = structure.rows.filter((row, level) => level < levelOf.get(from) && level > levelOf.get(to));
      if (between.length) {
        const row = between[0].map((group) => boxes.get(group.id).x).sort((a, b) => a - b);
        const gaps = [row[0] - GX / 2, ...row.map((x) => x + W + GX / 2)];
        const xg = gaps.reduce((best, x) => (Math.abs(x - x1) < Math.abs(best - x1) ? x : best), gaps[0]);
        const top = y1 + GY / 2;
        const bottom = y2 - GY / 2;
        d = `M${x1},${y1} C${x1},${top} ${xg},${y1} ${xg},${top} L${xg},${bottom} C${xg},${y2} ${x2},${bottom} ${x2},${y2}`;
      }
      edges.push(`<path class="gedge" data-from="${esc(from)}" data-to="${esc(to)}" d="${d}" marker-end="url(#g-arrow)"/>`);
    });
  }
  const nodes = structure.groups.map((group) => {
    const box = boxes.get(group.id);
    const list = group.modules.slice(0, 3).map((id, index) => `<text x="${box.x + 16}" y="${box.y + 54 + index * 16}" class="gitem">· ${esc(names[id])}</text>`).join('');
    const more = group.modules.length > 3 ? `<text x="${box.x + W - 16}" y="${box.y + H - 12}" text-anchor="end" class="gmore">+${group.modules.length - 3}</text>` : '';
    return `<g class="gnode c-${colorIndex.get(group.id)}" data-group="${esc(group.id)}" role="button" tabindex="0" aria-label="${esc(`${group.title}：${group.modules.length} 个模块`)}">`
      + `<rect x="${box.x}" y="${box.y}" width="${W}" height="${H}" rx="16"/>`
      + `<text x="${box.x + 16}" y="${box.y + 28}" class="gtitle">${esc(group.title)}</text>`
      + `<text x="${box.x + W - 16}" y="${box.y + 28}" text-anchor="end" class="gcount">${group.modules.length}</text>${list}${more}</g>`;
  }).join('');
  const sideLabel = structure.standalone.length ? `<text x="${sideX}" y="34" class="glane">按需挂载 · 彼此独立</text><line x1="${sideX - 20}" y1="20" x2="${sideX - 20}" y2="${height - 10}" class="gdivider"/>` : '';
  return `<svg class="group-svg" viewBox="0 0 ${width} ${height}" style="max-width:${width}px;min-width:${Math.min(720, width)}px" role="group" aria-labelledby="modules-title">
    <defs><marker id="g-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="garrow"/></marker></defs>
    <text x="30" y="34" class="glane">${structure.independent ? '能力组 · 组内模块见方块' : '越往下越基础 · 箭头：谁依赖谁'}</text>${sideLabel}${edges.join('')}${nodes}</svg>`;
}

function modulesSection(content, facts) {
  if (!facts.modules.length) return '';
  const structure = groupStructure(content, facts);
  const titleOf = new Map(content.groups.map((group) => [group.id, group.title]));
  const names = content.moduleNames;
  const buildSteps = structure.independent ? [{ groups: structure.rows[0].map((group) => group.id), text: `各能力组之间没有声明依赖：${structure.rows[0].map((group) => group.title).join('、')}` }] : structure.rows.map((row, level) => {
    const list = row.map((group) => group.title).join('、');
    const below = [...new Set(row.flatMap((group) => [...structure.deps.get(group.id)]))].map((id) => titleOf.get(id)).join('、');
    return { groups: row.map((group) => group.id), text: level === 0 ? `地基：${list}` : `第 ${level + 1} 层：${list}，建立在「${below}」之上` };
  });
  if (structure.standalone.length) {
    buildSteps.push({ groups: structure.standalone.map((group) => group.id), text: `按需挂载：${structure.standalone.map((group) => group.title).join('、')}——彼此独立，路由在需要时激活` });
  }
  const groupDetails = structure.groups.map((group) => `<div hidden data-group-detail="${esc(group.id)}"><p><strong>${esc(group.title)}</strong> ${md(group.plain)}</p><p class="chips">${group.modules.map((id) => `<button type="button" class="chip chip-btn" data-module-open="${esc(id)}">${esc(names[id])}</button>`).join('')}</p><div class="inline-note" aria-live="polite"><p class="muted small">点上面任一模块，看它负责什么、举个例子。</p></div></div>`).join('');
  // Collaboration chains: longest declared dependency paths, read bottom-up.
  const byId = new Map(facts.modules.map((module) => [module.id, module]));
  const memo = new Map();
  const chainOf = (id) => {
    if (memo.has(id)) return memo.get(id);
    let best = [];
    for (const dep of byId.get(id).requires.filter((item) => byId.has(item))) {
      const candidate = chainOf(dep);
      if (candidate.length > best.length) best = candidate;
    }
    const chain = [id, ...best];
    memo.set(id, chain);
    return chain;
  };
  const used = new Set(facts.modules.flatMap((module) => module.requires));
  const isolatedCount = facts.modules.filter((module) => !module.requires.length && !used.has(module.id)).length;
  const chains = facts.modules.filter((module) => module.requires.length && !used.has(module.id)).map((module) => chainOf(module.id).slice().reverse())
    .filter((chain) => chain.length >= 3).sort((a, b) => b.length - a.length || a.at(-1).localeCompare(b.at(-1)));
  const chainRows = chains.map((chain, index) => `<li class="chain-row" data-chain-row="${index}">
    <button type="button" class="chain-play" data-chain-play="${index}" aria-label="播放这条协作链">▶</button>
    <span class="chain-name">${esc(titleOf.get(structure.groupOf.get(chain.at(-1))) || '')}</span>
    <ol class="chain-steps">${chain.map((id, k) => `<li data-chain-step="${k}" data-module-key="${esc(id)}" tabindex="0" role="button">${esc(names[id])}</li>`).join('')}</ol>
    <div class="inline-note chain-note" aria-live="polite" hidden></div>
  </li>`).join('');
  const moduleNotes = facts.modules.map((module) => `<div hidden data-module-note="${esc(module.id)}"><p class="note-head"><strong>${esc(names[module.id])}</strong><span class="note-group">${esc(titleOf.get(structure.groupOf.get(module.id)) || '')}</span></p><p>${md(String(content.modules[module.id]).replace(/^[^：]{1,14}：/, ''))}</p><p class="example"><span class="ex-tag">示例</span>${md(content.moduleExamples[module.id])}</p>${module.requires.length ? `<p class="small muted">依赖：${module.requires.map((dep) => esc(names[dep] || dep)).join('、')}</p>` : ''}</div>`).join('');
  return `<section id="modules" class="section sec-coral">
  <p class="kicker">模块如何配合</p>
  <h2 id="modules-title">${facts.modules.length} 个模块：${structure.independent ? '如何分组' : '从地基向上搭建'}</h2>
  <figure class="figure">
    <div class="diagram-frame scroll">${groupGraphSvg(content, structure)}</div>
    <div class="player" data-player="groups">
      <button type="button" class="play" data-action="play">▶ 逐层搭建</button>
      <p class="caption" aria-live="polite">按依赖关系从下往上点亮各能力组。</p>
    </div>
    <ol hidden class="build-steps">${buildSteps.map((step) => `<li data-groups="${esc(step.groups.join(' '))}">${esc(step.text)}</li>`).join('')}</ol>
    <div class="detail" id="group-detail" aria-live="polite"><p class="muted">点选任一能力组查看其中的模块。</p></div>
  </figure>
  ${groupDetails}
  ${chainRows ? `<h3>协作链：一项能力由哪些模块逐级支撑</h3>
  <p class="small muted">点 ▶ 看一条链从地基逐级点亮；点任一环节，说明直接出现在这张卡片里。</p>
  <ol class="chains">${chainRows}</ol>` : ''}
  ${moduleNotes}
  <p class="small muted">${esc(facts.componentSource || '')}${isolatedCount ? `；另有 ${isolatedCount} 个模块不依赖其他模块，独立工作` : ''}。</p>
</section>`;
}

// ---------------------------------------------------------------------------
// Coding-session walkthrough.

function receiptHtml(receipt, scenario, content) {
  const labels = scenario.routeLabels;
  return `<div class="receipt">
    <p class="receipt-head">路由回执 · 生成页面时实时计算</p>
    ${receipt.routes.map((route) => `<p><b>${esc(labels[route.id])}</b>${route.protectedAction?.requiresExplicitAuthority ? ' <span class="pill pill-warn">需明确授权</span>' : ''}</p>
      <p class="chips">${route.actions.map((item) => `<span class="chip chip-do">必做 · ${esc(labels[item])}</span>`).join('')}${route.evidence.map((item) => `<span class="chip chip-proof">必交证据 · ${esc(labels[item])}</span>`).join('')}</p>`).join('')}
    <p class="meta">命中领域：${receipt.matchedDomains.map((domain) => esc(content.domainNames[domain] || domain)).join('、')}</p>
  </div>`;
}

function lifecycleSection(content, facts) {
  const { scenario } = content;
  const laneIndex = new Map(scenario.lanes.map((lane, index) => [lane.id, index]));
  const rows = scenario.steps.map((step, index) => {
    const a = laneIndex.get(step.from);
    const b = laneIndex.get(step.to);
    const span = Math.abs(a - b) + 1;
    return `<li class="seq-row" data-step="${index}">
      <span class="seq-num" aria-hidden="true">${index + 1}</span>
      <div class="seq-arrow ${b >= a ? 'to-right' : 'to-left'} from-${esc(step.from)}${step.event ? ' is-hook' : ''}" style="grid-column:${Math.min(a, b) + 1} / span ${span};--span:${span}">
        <span class="seq-label">${md(step.label)}</span><i class="seq-dot" aria-hidden="true"></i>
      </div>
    </li>`;
  }).join('');
  const captions = scenario.steps.map((step, index) => {
    const receipt = facts.demoRoutes[step.id];
    return `<div hidden data-seq-detail="${index}"><p><strong>${index + 1}. ${md(step.label)}</strong> ${md(step.note)}</p>${receipt ? receiptHtml(receipt, scenario, content) : ''}</div>`;
  }).join('');
  const safeguardHosts = new Set(facts.guardHosts || []);
  const stages = [['onSessionStart', '会话开始'], ['onPrompt', '收到请求'], ['pretool', '执行命令前'], ['onAfterTool', '工具返回后'], ['onTurnEnd', '回合结束']];
  const matrixHosts = facts.hosts.filter((host) => host.adapterStatus === 'integrated');
  const cell = (host, key) => (key === 'pretool' ? safeguardHosts.has(host.id) : host.events.includes(key));
  const { entry } = hostShortNames(content, facts);
  return `<section id="lifecycle" class="section sec-teal">
  <p class="kicker">如何生效</p>
  <h2>${md(scenario.title)}</h2>
  <p class="label-line"><span class="pill pill-demo">${esc(scenario.label)}</span><span class="small muted">${md(scenario.labelNote)}</span></p>
  <div class="seq" data-seq style="--lanes:${scenario.lanes.length}">
    <div class="seq-head">${scenario.lanes.map((lane) => `<span class="lane-${esc(lane.id)}">${esc(lane.label)}</span>`).join('')}</div>
    <ol class="seq-rows">${rows}</ol>
  </div>
  <div class="player" data-player="seq">
    <button type="button" data-action="prev" aria-label="上一步">◀</button>
    <button type="button" class="play" data-action="play">▶ 播放</button>
    <button type="button" data-action="next" aria-label="下一步">▶|</button>
    <span class="progress" aria-hidden="true"></span>
  </div>
  <div class="detail seq-detail" aria-live="polite"><p class="muted">点 ▶ 逐步播放，或点选任一步。</p></div>
  ${captions}
  ${matrixHosts.length ? `<h3>各工具在哪些时刻让 devrules 介入</h3>
  <div class="table-wrap"><table class="matrix">
    <thead><tr><th scope="col">工具</th>${stages.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${matrixHosts.map((host) => `<tr><th scope="row">${esc(content.hosts[host.id])}</th>${stages.map(([key]) => `<td>${cell(host, key) ? '<span class="dot on" aria-label="接入">●</span>' : '<span class="dot" aria-label="未接入">○</span>'}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>
  <p class="small muted">只读入口说明、没有钩子：${entry.map(esc).join('、')}</p>` : ''}
</section>`;
}

// ---------------------------------------------------------------------------

function heroSection(content, facts, generatedAt) {
  const { release } = facts;
  const stats = facts.stats || [];
  const badge = release.mode === 'versioned'
    ? `v${esc(release.version)}${release.date ? ` · ${esc(release.date)} 发布` : ''}`
    : '未发版仓库 · 按需生成';
  return `<header class="hero" id="top">
  <div class="hero-meta">
    <span class="badge">${badge}</span>
    <span class="badge badge-quiet">页面生成于 ${esc(generatedAt)}</span>
  </div>
  <h1>${md(content.hero.tagline)}</h1>
  <p class="lede">${md(content.hero.lede)}</p>
  <ol class="minute" aria-label="一分钟读懂">
    ${content.hero.minute.map((item, index) => `<li class="c-${PALETTE[[3, 0, 6, 2][index] ?? index]}"><span class="minute-k">${esc(item.title)}</span><span>${md(item.body)}</span></li>`).join('')}
  </ol>
  <dl class="stats" aria-label="规模数据（生成时统计，不代表效果）">
    ${stats.map(([value, label, hint, tone]) => `<div class="c-${tone}"><dd>${esc(value)}</dd><dt>${esc(label)}<small>${esc(hint)}</small></dt></div>`).join('')}
  </dl>
</header>`;
}

function flowsSection(content) {
  return `<section id="flows" class="section sec-green">
  <p class="kicker">从一次任务到一次发布</p>
  <h2>改动如何被验证、累积、发布</h2>
  ${flowBlock('workflow-diagram', content.workflow)}
</section>`;
}

function capabilitySection(content) {
  const groups = new Map(content.groups.map((group) => [group.id, group]));
  const counts = Object.fromEntries(Object.keys(STATUS_LABELS).map((key) => [key, content.capabilities.filter((item) => item.status === key).length]));
  const bar = Object.keys(STATUS_LABELS).filter((key) => counts[key]).map((key) => `<span class="bar-${esc(key)}" style="flex:${counts[key]}"><b>${counts[key]}</b></span>`).join('');
  const filters = [['all', `全部 ${content.capabilities.length}`], ...Object.entries(STATUS_LABELS).map(([key, label]) => [key, `${label} ${counts[key]}`])]
    .map(([key, label], index) => `<button type="button" class="filter filter-${key}" data-filter="${key}" aria-pressed="${index === 0}">${esc(label)}</button>`).join('');
  const cards = content.capabilities.map((item) => `<details class="cap" data-status="${esc(item.status)}" id="cap-${esc(item.id)}">
    <summary><span class="cap-dot" aria-hidden="true"></span><span class="cap-title">${md(item.title)}</span><span class="cap-group">${esc(groups.get(item.group)?.title || '')}</span></summary>
    <div class="cap-body"><p>${md(item.plain)}</p>
    ${item.limits ? `<p class="limits"><strong>边界：</strong>${md(item.limits)}</p>` : ''}
    <details class="tech"><summary>技术依据</summary><p>${paths(item.evidence)}</p>${item.verify ? `<p>复核：<code>${esc(item.verify)}</code></p>` : ''}</details></div>
  </details>`).join('');
  return `<section id="capabilities" class="section sec-sky">
  <p class="kicker">能力与证据</p>
  <h2>${md(content.capabilityIntro.title)}</h2>
  <div class="status-bar" aria-hidden="true">${bar}</div>
  <div class="filters" role="group" aria-label="按状态筛选">${filters}</div>
  <p class="muted small" id="cap-count" aria-live="polite">${md(content.capabilityIntro.body)}</p>
  <div class="cap-grid">${cards}</div>
</section>`;
}

function foldList(items) {
  return items.map((item) => `<details class="fact"><summary>${md(item.title.replace(/[：:]\s*$/, ''))}</summary><p>${md(item.body)}</p></details>`).join('');
}

function investorSection(content, facts) {
  const inv = content.investor;
  const snapshot = (content.snapshots || [])[0];
  // Adapter-derived tiles, then dated snapshots, then authored metrics; every
  // number on a tile is either computed or bound to a source path.
  const tiles = [
    ...(facts.tiles || []),
    ...(snapshot ? snapshot.items.slice(1, 4).map((item, index) => [item.value.split('（')[0], item.label, `${snapshot.date} 快照`, ['amber', 'violet', 'sky'][index]]) : []),
    ...(inv.metrics || []).map((metric, index) => [String(metric.value), metric.label, metric.hint || '', PALETTE[(index + 4) % PALETTE.length]]),
  ];
  const benchmark = (facts.goalBenchmark || []).map((system) => `<tr><th scope="row">${esc(BENCHMARK_NAMES[system.name] || system.name)}</th><td>${system.measurement === 'deterministic-policy-replay' ? '确定性回放' : '无法观测'}</td><td>${system.taskSuccessRate === null ? '—' : `${Math.round(system.taskSuccessRate * system.decisions)}/${system.decisions}`}</td><td>${percent(system.falseCompleteRate)}</td><td>${percent(system.falseRejectRate)}</td></tr>`).join('');
  return `<section id="investors" class="section sec-amber">
  <p class="kicker">投资视角</p>
  <h2>${md(inv.title)}</h2>
  <p class="small muted">${md(inv.intro)}</p>
  <div class="tiles">${tiles.map(([value, label, hint, tone]) => `<div class="tile c-${tone}"><b${[...value].length > 7 ? ' class="long"' : ''}>${md(value)}</b><span>${md(label)}</span><small>${esc(hint)}</small></div>`).join('')}</div>
  <div class="three-col">
    <div class="col c-green"><h3>改变了什么</h3>${foldList(inv.changes)}</div>
    <div class="col c-sky"><h3>如何扩展</h3>${foldList(inv.scalability)}</div>
    <div class="col c-coral"><h3>风险</h3>${foldList(inv.risks)}</div>
  </div>
  <h3>目前没有数据</h3>
  <p class="chips nodata">${['效率提升', '上线速度', '用户数', '客户', '收入', '市场规模'].map((label) => `<span class="chip chip-dash">${label}</span>`).join('')}</p>
  <details class="fold"><summary>数据明细</summary>
    ${benchmark ? `<div class="table-wrap"><table class="dense"><caption>长目标完成判定：15 个对照与对抗用例的确定性回放（检验判定规则，不衡量模型能力）</caption><thead><tr><th scope="col">判定方式</th><th scope="col">方法</th><th scope="col">判对</th><th scope="col">误判完成</th><th scope="col">误判未完成</th></tr></thead><tbody>${benchmark}</tbody></table></div>` : ''}
    ${snapshot ? `<p class="small"><strong>${md(snapshot.title)}</strong>（${esc(snapshot.date)}）${md(snapshot.note)}</p><dl class="snapshot-grid">${snapshot.items.map((item) => `<div><dt>${md(item.label)}</dt><dd>${md(item.value)}</dd></div>`).join('')}</dl>` : ''}
    ${foldList(inv.unknowns)}
    ${facts.northStars?.length ? `<p class="small muted">代码中明确标为“无法测量”的核心结果指标：${facts.northStars.length} 项。</p>` : ''}
  </details>
</section>`;
}

function domainsSection(content, facts) {
  const unit = facts.domainUnit || '';
  const max = Math.max(...facts.domains.map((domain) => domain.nodeCount), 1);
  const sorted = facts.domains.slice().sort((a, b) => b.nodeCount - a.nodeCount);
  const bubbles = sorted.map((domain, index) => {
    const size = 0.82 + (domain.nodeCount / max) * 0.7;
    return `<li><button type="button" class="domain c-${PALETTE[index % PALETTE.length]}" style="--s:${size.toFixed(2)}" data-domain="${esc(domain.id)}" aria-expanded="false"><b>${esc(content.domainNames[domain.id])}</b>${unit ? `<small>${domain.nodeCount} ${esc(unit)}</small>` : ''}</button></li>`;
  }).join('');
  const domainDetails = sorted.map((domain) => `<div hidden data-domain-detail="${esc(domain.id)}"><p class="note-head"><strong>${esc(content.domainNames[domain.id])}</strong>${unit ? `<span class="note-group">${domain.nodeCount} ${esc(unit)}</span>` : ''}</p><p>${md(String(content.domains[domain.id]).replace(/^[^：]{1,14}：/, ''))}</p><p class="example"><span class="ex-tag">${facts.adapter === 'devrules-source' ? '典型请求' : '示例'}</span>${md(content.domainExamples[domain.id])}</p></div>`).join('');
  const list = (items) => items.map((item) => `<li><strong>${md(item.title.replace(/[：:]\s*$/, ''))}</strong><span>${md(item.body)}</span></li>`).join('');
  return `<section id="domains" class="section sec-indigo">
  <p class="kicker">领域与边界</p>
  <h2>${md(content.tech.title)}</h2>
  ${facts.domains.length ? `<div class="domain-box">
    <ul class="domain-cloud" aria-label="任务领域，点选查看详情">${bubbles}</ul>
    <div class="inline-note domain-note" aria-live="polite"><p class="muted small">点任一领域查看详情${unit ? `；气泡越大，${esc(unit.replace(/^条/, ''))}越多` : ''}。</p></div>
  </div>
  ${domainDetails}` : ''}
  <div class="three-col">
    <div class="col c-coral"><h3>已知限制</h3><ul class="plain">${list(content.technicalLimits)}</ul></div>
    <div class="col c-green"><h3>质量保障</h3><ul class="plain">${list(content.quality)}</ul></div>
    <div class="col c-violet"><h3>如何扩展</h3><ul class="plain">${list(content.extension)}</ul></div>
  </div>
</section>`;
}

function versionSection(content, facts, digest, generatedAt) {
  const recent = facts.release.recent.slice().reverse().map((release) => `<li${release.version === facts.release.version ? ' class="current"' : ''}>
    <details><summary><b>v${esc(release.version)}</b><small>${esc(release.date)}</small></summary><ul lang="en">${release.points.map((point) => `<li>${md(point)}</li>`).join('')}</ul></details>
  </li>`).join('');
  const reviews = content.reviews.map((review) => `<tr><th scope="row" class="nowrap">v${esc(review.version)}</th><td class="nowrap">${esc(review.date)}</td><td>${md(review.summary)}</td></tr>`).join('');
  const derived = (facts.sources || []).map(([section, source]) => `<tr><th scope="row">${esc(section)}</th><td>自动</td><td><code class="path">${esc(source)}</code></td><td>每次生成重新读取</td></tr>`).join('');
  const authored = content.sources.map((item) => `<tr><th scope="row">${esc(item.section)}</th><td>人工</td><td>${paths([].concat(item.source))}</td><td>${md(item.owner)}</td></tr>`).join('');
  const gate = ['版本或模块变化', '页面判定过期', '发布检查阻止', '复核叙述并重新生成', '放行发布'];
  const versioned = facts.release.mode === 'versioned';
  return `<section id="versions" class="section sec-pink">
  <p class="kicker">版本</p>
  <h2>${versioned ? `依据 v${esc(facts.release.version)}，每次发版自动校验` : `未发版仓库 · 按需生成于 ${esc(generatedAt)}`}</h2>
  ${recent ? `<ol class="timeline" aria-label="近期发布">${recent}</ol>` : ''}
  ${versioned ? `<ol class="gate">${gate.map((label, index) => `<li class="c-${PALETTE[[2, 3, 0, 1, 6][index]]}"><span>${index + 1}</span>${esc(label)}</li>`).join('')}</ol>` : ''}
  <details class="fold appendix"><summary>维护者附录：事实来源、审阅记录、更新方式、术语</summary>
    <div class="table-wrap"><table class="dense"><thead><tr><th scope="col">内容</th><th scope="col">类型</th><th scope="col">来源</th><th scope="col">更新与责任</th></tr></thead><tbody>${derived}${authored}</tbody></table></div>
    <div class="table-wrap"><table class="dense"><caption>页面审阅记录</caption><thead><tr><th scope="col">版本</th><th scope="col">日期</th><th scope="col">结论</th></tr></thead><tbody>${reviews}</tbody></table></div>
    <p class="small">${md(content.maintenance.summary)}</p>
    <ol class="small">${content.maintenance.steps.map((step) => `<li>${md(step)}</li>`).join('')}</ol>
    <dl class="glossary">${content.glossary.map((item) => `<div><dt>${esc(item.term)}</dt><dd>${md(item.plain)}</dd></div>`).join('')}</dl>
    <p class="meta">共 ${facts.release.releaseCount} 个发布版本 · 输入摘要 <code>${esc(digest)}</code> · 生成器 <code>${esc(facts.generator)}</code> · 生成日期 ${esc(generatedAt)}</p>
  </details>
</section>`;
}

// ---------------------------------------------------------------------------

const STYLE = `
:root{--bg:#e9eff7;--panel:rgba(255,255,255,.56);--solid:#f2f6fb;--glass-edge:rgba(255,255,255,.75);--ink:#1d2433;--ink-2:#465063;--muted:#7b8699;--line:rgba(120,140,170,.25);--line-2:rgba(120,140,170,.14);--focus:#ff6f61;
--violet:#7c5cff;--teal:#10b3a3;--coral:#ff6f61;--amber:#f2a516;--sky:#2f9bff;--pink:#ec4c9a;--green:#27b067;--indigo:#5a5bd8;--orange:#ff8a3d;--lime:#7cc41a;
--shadow:0 12px 36px -20px rgba(28,45,90,.35),inset 0 1px 0 rgba(255,255,255,.7);--radius:18px;
--font:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC","Segoe UI",system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#0e1220;--panel:rgba(30,36,52,.55);--solid:#1a2030;--glass-edge:rgba(255,255,255,.09);--ink:#eef2fa;--ink-2:#c3cbda;--muted:#8d97aa;--line:rgba(160,180,210,.2);--line-2:rgba(160,180,210,.1);--shadow:0 12px 36px -20px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.06)}}
.c-violet{--c:var(--violet)}.c-teal{--c:var(--teal)}.c-coral{--c:var(--coral)}.c-amber{--c:var(--amber)}.c-sky{--c:var(--sky)}.c-pink{--c:var(--pink)}.c-green{--c:var(--green)}.c-indigo{--c:var(--indigo)}.c-orange{--c:var(--orange)}.c-lime{--c:var(--lime)}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background-color:var(--bg);color:var(--ink);font-family:var(--font);font-size:16px;line-height:1.65;font-feature-settings:"tnum" 1;
background-image:radial-gradient(1100px 700px at 0% 0%,color-mix(in srgb,#8fb4ff 38%,transparent),transparent 65%),radial-gradient(900px 650px at 100% 12%,color-mix(in srgb,#b9a6ff 30%,transparent),transparent 65%),radial-gradient(1000px 700px at 70% 100%,color-mix(in srgb,#8fe0d0 30%,transparent),transparent 65%),radial-gradient(800px 600px at 10% 90%,color-mix(in srgb,#9fd4ff 26%,transparent),transparent 65%);background-attachment:fixed;background-repeat:no-repeat}
@media (prefers-color-scheme:dark){body{background-image:radial-gradient(1100px 700px at 0% 0%,rgba(70,100,200,.35),transparent 65%),radial-gradient(900px 650px at 100% 12%,rgba(120,90,220,.28),transparent 65%),radial-gradient(1000px 700px at 70% 100%,rgba(40,150,140,.25),transparent 65%)}}
.minute li,.stats div,.detail,.figure,.scene-frame,.story li,.seq,.table-wrap,.chain-row,.cap,.tile,.col,.fold,.timeline>li,.domain-box,.player button,.filter{-webkit-backdrop-filter:blur(22px) saturate(170%);backdrop-filter:blur(22px) saturate(170%);border:1px solid var(--glass-edge)}
a{color:var(--violet)}
code{font-family:var(--mono);font-size:.84em;background:var(--line-2);border-radius:6px;padding:.05em .35em;overflow-wrap:anywhere}
.skip{position:absolute;left:-999px;top:0;background:var(--ink);color:var(--bg);padding:.5rem 1rem;z-index:10}
.skip:focus{left:1rem;top:1rem}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
[id]{scroll-margin-top:76px}
.topbar{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.topbar-inner{max-width:1200px;margin:0 auto;padding:.5rem 1.25rem;display:flex;gap:1rem;align-items:center;justify-content:space-between}
.brand{font-weight:800;text-decoration:none;color:var(--ink);white-space:nowrap;display:flex;align-items:center;gap:.5rem}
.brand i{width:14px;height:14px;border-radius:5px;background:conic-gradient(var(--violet),var(--teal),var(--amber),var(--coral),var(--violet))}
.brand span{color:var(--muted);font-weight:500;font-size:.85em}
nav ul{display:flex;gap:.15rem;list-style:none;margin:0;padding:0;overflow-x:auto;scrollbar-width:none}
nav a{display:block;padding:.3rem .7rem;border-radius:999px;color:var(--ink-2);text-decoration:none;font-size:.9rem;white-space:nowrap;transition:background .2s,color .2s}
nav a:hover,nav a[aria-current="true"]{background:color-mix(in srgb,var(--violet) 14%,transparent);color:var(--violet)}
main{max-width:1200px;margin:0 auto;padding:0 1.25rem 4rem}
.hero{padding:3rem 0 1.6rem}
.hero-meta{display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:1.1rem}
.badge{font-size:.78rem;border-radius:999px;padding:.15rem .75rem;font-weight:700;color:#fff;background:linear-gradient(90deg,var(--violet),var(--pink))}
.badge-quiet{background:var(--panel);color:var(--muted);border:1px solid var(--line);font-weight:500}
h1{font-size:clamp(1.8rem,4.4vw,3rem);line-height:1.2;margin:0 0 .8rem;max-width:21em;letter-spacing:-.015em;background:linear-gradient(95deg,var(--ink) 30%,var(--violet) 75%,var(--pink));-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{font-size:1.1rem;color:var(--ink-2);max-width:44em;margin:0 0 1.6rem}
.minute{list-style:none;padding:0;margin:0 0 1.3rem;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.8rem}
.minute li{background:var(--panel);border-radius:16px;padding:.9rem 1rem;display:flex;flex-direction:column;gap:.3rem;font-size:.93rem;color:var(--ink-2);box-shadow:var(--shadow)}
.minute-k{font-weight:800;color:var(--c);font-size:.8rem;letter-spacing:.14em}
.stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:.8rem;margin:0}
.stats div{background:color-mix(in srgb,var(--c) 10%,var(--panel));border-radius:16px;padding:.8rem 1rem}
.stats dd{margin:0;font-size:2rem;font-weight:800;color:var(--c);line-height:1.15;font-family:var(--mono)}
.stats dt{font-size:.85rem;color:var(--ink);font-weight:700}
.stats small{display:block;color:var(--muted);font-size:.74rem;font-weight:500}
.muted{color:var(--muted)}.small{font-size:.88rem}.nowrap{white-space:nowrap}
.meta{display:block;font-size:.78rem;color:var(--muted);margin-top:.3rem}
.section{padding:2.8rem 0 .8rem;--c:var(--violet)}
.sec-violet{--c:var(--violet)}.sec-teal{--c:var(--teal)}.sec-coral{--c:var(--coral)}.sec-green{--c:var(--green)}.sec-sky{--c:var(--sky)}.sec-amber{--c:var(--amber)}.sec-indigo{--c:var(--indigo)}.sec-pink{--c:var(--pink)}
.kicker{display:inline-block;font-size:.78rem;letter-spacing:.14em;font-weight:800;margin:0 0 .5rem;color:var(--c);background:color-mix(in srgb,var(--c) 13%,transparent);padding:.15rem .7rem;border-radius:999px}
.section h2{font-size:clamp(1.35rem,2.9vw,1.95rem);line-height:1.3;margin:0 0 1.1rem}
.section h3{font-size:1.05rem;margin:1.8rem 0 .7rem}
.pill{display:inline-block;font-size:.74rem;font-weight:700;border-radius:999px;padding:.08rem .6rem}
.pill-demo{background:color-mix(in srgb,var(--teal) 16%,transparent);color:var(--teal)}
.pill-warn{background:color-mix(in srgb,var(--coral) 16%,transparent);color:var(--coral)}
.label-line{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:-.5rem 0 1rem}
.player{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.9rem 0 .4rem}
.player button,.filter{font:inherit;font-size:.86rem;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:.32rem .85rem;cursor:pointer;transition:transform .15s}
.player button:hover,.filter:hover{background:color-mix(in srgb,var(--c,var(--violet)) 12%,var(--panel))}
.player .play{background:var(--c);border-color:transparent;color:#fff;font-weight:800;box-shadow:0 6px 16px -8px var(--c)}
.caption{margin:0;font-size:.95rem;color:var(--ink);font-weight:700}
.progress{flex:1;min-width:80px;height:6px;border-radius:6px;background:var(--line-2);position:relative;overflow:hidden}
.progress::after{content:"";position:absolute;inset:0;width:var(--p,0%);background:linear-gradient(90deg,var(--c),color-mix(in srgb,var(--c) 50%,var(--pink)));transition:width .35s}
.detail{margin-top:.4rem;border-radius:16px;background:var(--panel);padding:.8rem 1.1rem;min-height:3rem;box-shadow:var(--shadow)}
.detail p{margin:.15rem 0}
.chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.4rem 0}
.chip{display:inline-flex;align-items:center;font-size:.8rem;border-radius:999px;padding:.12rem .65rem;background:color-mix(in srgb,var(--c,var(--violet)) 12%,var(--panel));color:var(--ink)}
.chip-on{background:color-mix(in srgb,var(--sky) 16%,var(--panel))}
.chip-dash{background:transparent;border:1px dashed var(--line);color:var(--muted)}
.chip-do{background:color-mix(in srgb,var(--violet) 14%,var(--panel))}
.chip-proof{background:color-mix(in srgb,var(--green) 16%,var(--panel))}
.figure{margin:1rem 0;background:var(--panel);border-radius:var(--radius);padding:1.1rem;box-shadow:var(--shadow)}
.figure figcaption{display:flex;flex-direction:column;gap:.15rem;margin-bottom:.6rem}
.figure-title{font-weight:800}
.figure-desc{font-size:.86rem;color:var(--muted)}
.diagram-frame.scroll{overflow-x:auto}
.diagram-frame.scroll svg{min-width:720px}
svg{display:block;width:100%;height:auto;margin:0 auto}
/* architecture scene */
.scene{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:1rem;align-items:start}
.scene>*{min-width:0}
.scene-frame{background:var(--panel);border-radius:var(--radius);padding:.8rem;box-shadow:var(--shadow)}
.scene-scroll{overflow-x:auto}
.scene-svg{min-width:680px}
.swipe{display:none;text-align:center;font-size:.78rem;color:var(--muted);margin:.3rem 0 0}
.sgroup rect{fill:color-mix(in srgb,var(--violet) 6%,transparent);stroke:color-mix(in srgb,var(--violet) 45%,transparent);stroke-width:1.5;stroke-dasharray:7 6}
.sgroup text{font-size:14px;font-weight:800;fill:var(--violet)}
.snode{cursor:pointer;outline:none;transition:opacity .35s}
.snode rect{fill:color-mix(in srgb,var(--c) 12%,var(--panel));stroke:var(--c);stroke-width:2;transition:fill .3s,stroke-width .3s}
.snode:hover rect,.snode.is-picked rect{fill:color-mix(in srgb,var(--c) 22%,var(--panel))}
.snode:focus-visible rect{stroke:var(--focus);stroke-width:4}
.stitle{font-size:17px;font-weight:800;fill:var(--ink)}
.ssub{font-size:12.5px;fill:var(--ink-2)}
.tone-dev{--c:var(--amber)}.tone-tool{--c:var(--sky)}.tone-core{--c:var(--violet)}.tone-guard{--c:var(--coral)}.tone-evidence{--c:var(--green)}.tone-continue{--c:var(--teal)}.tone-repo{--c:var(--indigo)}.tone-rules{--c:var(--orange)}.tone-devices{--c:var(--pink)}
.sedge path{fill:none;stroke:color-mix(in srgb,var(--ink) 28%,transparent);stroke-width:2;marker-end:url(#scene-arrow);transition:stroke .3s,opacity .35s}
.sarrow{fill:color-mix(in srgb,var(--ink) 35%,transparent)}.sarrow-on{fill:var(--coral)}
.slabel{font-size:12px;font-weight:700;fill:var(--muted);paint-order:stroke;stroke:var(--solid);stroke-width:5px;stroke-linejoin:round}
.sdot{fill:var(--coral);opacity:0}
.scene.is-playing .snode{opacity:.28}
.scene.is-playing .sedge{opacity:.18}
.scene.is-playing .snode.is-on{opacity:1}
.scene.is-playing .snode.is-on rect{stroke-width:3.5;fill:color-mix(in srgb,var(--c) 24%,var(--panel))}
.scene.is-playing .sedge.is-on{opacity:1}
.sedge.is-on path{stroke:var(--coral);stroke-width:3.5;stroke-dasharray:9 6;marker-end:url(#scene-arrow-on);animation:dash .7s linear infinite}
.sedge.is-on .slabel{fill:var(--coral)}
.sedge.is-on .sdot{opacity:1}
@keyframes dash{to{stroke-dashoffset:-30}}
.story{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.35rem;counter-reset:s}
.story li{display:flex;gap:.6rem;align-items:flex-start;background:var(--panel);border-radius:12px;padding:.45rem .7rem;cursor:pointer;box-shadow:var(--shadow);transition:background .25s,opacity .25s}
.story .n{flex:none;width:1.5rem;height:1.5rem;border-radius:50%;display:grid;place-items:center;font-size:.75rem;font-weight:800;background:var(--line-2);color:var(--muted)}
.story .t{display:flex;flex-direction:column;line-height:1.35}
.story b{font-size:.9rem}.story small{font-size:.78rem;color:var(--muted)}
.story small{display:none}
.story li.is-active{background:color-mix(in srgb,var(--coral) 14%,var(--panel))}
.story li.is-active small{display:block;color:var(--ink-2)}
.story li.is-active .n{background:var(--coral);color:#fff}
.story li.is-done .n{background:color-mix(in srgb,var(--green) 25%,var(--panel));color:var(--green)}
/* sequence */
.seq{background:var(--panel);border-radius:var(--radius);padding:.7rem .7rem .9rem 2.3rem;position:relative;box-shadow:var(--shadow)}
.seq-head,.seq-row{display:grid;grid-template-columns:repeat(var(--lanes),minmax(0,1fr))}
.seq-head span{text-align:center;font-weight:800;font-size:.84rem;padding:.4rem .2rem;margin:0 .3rem;border-radius:12px;color:#fff}
.lane-dev{background:var(--amber)}.lane-tool{background:var(--sky)}.lane-hook{background:var(--violet)}.lane-repo{background:var(--indigo)}
.seq-rows{list-style:none;margin:0;padding:0;position:relative;background-image:linear-gradient(var(--line),var(--line)),linear-gradient(var(--line),var(--line)),linear-gradient(var(--line),var(--line)),linear-gradient(var(--line),var(--line));background-size:2px 100%;background-repeat:no-repeat;background-position:12.5% 0,37.5% 0,62.5% 0,87.5% 0}
.seq-row{position:relative;min-height:46px;align-items:end;cursor:pointer;transition:opacity .3s}
.seq-num{position:absolute;left:-1.9rem;bottom:2px;width:1.45rem;height:1.45rem;border-radius:50%;display:grid;place-items:center;font-size:.72rem;font-weight:800;background:var(--line-2);color:var(--muted)}
.seq-arrow{position:relative;margin:0 calc(100% / (2 * var(--span)));padding:0 .2rem 12px;text-align:center;color:color-mix(in srgb,var(--ink) 30%,transparent)}
.seq-arrow.from-dev{color:var(--amber)}.seq-arrow.from-tool{color:var(--sky)}.seq-arrow.from-hook{color:var(--violet)}.seq-arrow.from-repo{color:var(--indigo)}
.seq-arrow::before{content:"";position:absolute;left:0;right:0;bottom:5px;height:2.5px;background:currentColor;border-radius:2px}
.seq-arrow::after{content:"";position:absolute;bottom:0;border:6.5px solid transparent}
.seq-arrow.to-right::after{right:-4px;border-left:10px solid currentColor;border-right:0}
.seq-arrow.to-left::after{left:-4px;border-right:10px solid currentColor;border-left:0}
.seq-label{display:inline-block;font-size:.86rem;color:var(--ink);line-height:1.3;background:var(--solid);border-radius:6px;padding:0 .3rem;font-weight:600}
.seq-dot{position:absolute;bottom:0;width:12px;height:12px;border-radius:50%;background:var(--coral);opacity:0;box-shadow:0 0 0 4px color-mix(in srgb,var(--coral) 25%,transparent)}
.seq.is-js .seq-row{opacity:.3}
.seq.is-js .seq-row.is-done{opacity:.72}
.seq.is-js .seq-row.is-active{opacity:1}
.seq-row.is-active .seq-num{background:var(--coral);color:#fff}
.seq-row.is-active .seq-arrow{color:var(--coral)}
.seq-row.is-active .to-right .seq-dot{animation:go-right .9s ease-in-out infinite}
.seq-row.is-active .to-left .seq-dot{animation:go-left .9s ease-in-out infinite}
@keyframes go-right{0%{left:0;opacity:1}100%{left:calc(100% - 12px);opacity:.3}}
@keyframes go-left{0%{left:calc(100% - 12px);opacity:1}100%{left:0;opacity:.3}}
#scene-detail,#chain-detail{min-height:4.5rem}
.seq-detail{min-height:10.5rem}
.receipt{margin-top:.5rem;background:color-mix(in srgb,var(--teal) 8%,var(--panel));border-radius:12px;padding:.55rem .85rem}
.receipt-head{font-weight:800;font-size:.8rem;color:var(--teal);margin:0 0 .2rem!important}
.table-wrap{overflow-x:auto;margin:.5rem 0;border-radius:14px;background:var(--panel);box-shadow:var(--shadow)}
table{border-collapse:collapse;width:100%;font-size:.9rem}
caption{caption-side:top;text-align:left;padding:.6rem .85rem;color:var(--muted);font-size:.82rem}
th,td{text-align:left;vertical-align:top;padding:.55rem .8rem;border-top:1px solid var(--line-2)}
thead th{font-size:.8rem;color:var(--muted);font-weight:700;white-space:nowrap}
.matrix td{text-align:center}
.dot{color:var(--line);font-size:1.1rem}.dot.on{color:var(--teal)}
/* module groups */
.gnode{cursor:pointer;outline:none;transition:opacity .35s}
.gnode rect{fill:color-mix(in srgb,var(--c) 11%,var(--panel));stroke:var(--c);stroke-width:2;transition:fill .3s,stroke-width .3s}
.gnode:hover rect,.gnode.is-on rect{fill:color-mix(in srgb,var(--c) 24%,var(--panel));stroke-width:3.5}
.gnode:focus-visible rect{stroke:var(--focus);stroke-width:4}
.gtitle{font-size:15px;font-weight:800;fill:var(--ink)}
.gcount{font-size:18px;font-weight:800;fill:var(--c);font-family:var(--mono)}
.gitem{font-size:12.5px;fill:var(--ink-2)}
.gmore{font-size:12px;font-weight:700;fill:var(--c)}
.glane{font-size:12px;font-weight:700;fill:var(--muted)}
.gdivider{stroke:var(--line);stroke-width:2;stroke-dasharray:4 6}
.gedge{fill:none;stroke:color-mix(in srgb,var(--ink) 30%,transparent);stroke-width:2.2;transition:stroke .3s,opacity .3s}
.garrow{fill:color-mix(in srgb,var(--ink) 40%,transparent)}
.groups-playing .gnode{opacity:.25}.groups-playing .gnode.is-on,.groups-playing .gnode.is-lit{opacity:1}
.groups-playing .gedge{opacity:.15}.groups-playing .gedge.is-on{opacity:1;stroke:var(--coral);stroke-dasharray:8 6;animation:dash .7s linear infinite}
.chains{list-style:none;margin:0;padding:0;display:grid;gap:.6rem}
.chain-row{display:grid;grid-template-columns:auto 9rem 1fr;gap:.7rem;align-items:center;background:var(--panel);border-radius:16px;padding:.6rem .8rem;box-shadow:var(--shadow)}
.chain-play{font:inherit;width:2.1rem;height:2.1rem;border-radius:50%;border:0;background:var(--coral);color:#fff;cursor:pointer;font-size:.8rem;box-shadow:0 6px 14px -8px var(--coral)}
.chain-name{font-weight:800;font-size:.9rem}
.chain-steps{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.3rem 0;align-items:center}
.chain-steps li{font-size:.82rem;border-radius:999px;padding:.18rem .7rem;background:var(--line-2);color:var(--ink-2);cursor:pointer;transition:background .3s,color .3s,transform .3s}
.chain-steps li{position:relative}
.chain-steps li+li{margin-left:1.3rem}
.chain-steps li+li::before{content:"→";position:absolute;left:-1.05rem;top:50%;transform:translateY(-52%);color:var(--muted);font-weight:700}
.chain-steps li.is-lit+li::before{color:var(--coral)}
.chain-steps li.is-lit{background:color-mix(in srgb,var(--coral) 18%,var(--panel));color:var(--ink);font-weight:700}
.chain-steps li.is-now{background:var(--coral);color:#fff}
/* flow */
.diagram-narrow{display:none;max-width:420px}
@media (max-width:760px){.diagram-wide{display:none}.diagram-narrow{display:block}}
.node rect{fill:color-mix(in srgb,var(--green) 8%,var(--panel));stroke:color-mix(in srgb,var(--green) 55%,var(--line));stroke-width:1.8;transition:stroke .25s,fill .25s,opacity .3s}
.node{cursor:pointer;outline:none;transition:opacity .3s}
.node:hover rect,.node.is-selected rect{stroke:var(--green);fill:color-mix(in srgb,var(--green) 20%,var(--panel));stroke-width:3}
.node:focus-visible rect{stroke:var(--focus);stroke-width:3}
.node-title{font-size:15px;font-weight:800;fill:var(--ink)}
.node-sub{font-size:11px;fill:var(--muted)}
.edge path{fill:none;stroke:color-mix(in srgb,var(--ink) 30%,transparent);stroke-width:1.8;transition:stroke .25s,opacity .3s}
.edge-loop path{stroke-dasharray:5 4;stroke:var(--amber)}
.edge-label{font-size:11px;fill:var(--muted);paint-order:stroke;stroke:var(--solid);stroke-width:4px}
.arrow{fill:color-mix(in srgb,var(--ink) 40%,transparent)}
.edge.is-related path{stroke:var(--coral);stroke-width:3;stroke-dasharray:8 5;animation:dash .7s linear infinite}
.flow-playing .node{opacity:.35}.flow-playing .node.is-selected,.flow-playing .node.is-done{opacity:1}
.flow-playing .node.is-done rect{fill:color-mix(in srgb,var(--green) 14%,var(--panel))}
/* capabilities */
.status-bar{display:flex;height:26px;border-radius:13px;overflow:hidden;margin:0 0 .9rem;box-shadow:var(--shadow)}
.status-bar span{display:flex;align-items:center;justify-content:center;color:#fff;font-size:.78rem}
.bar-implemented,.filter-implemented[aria-pressed="true"]{background:var(--green)}
.bar-in-development,.filter-in-development[aria-pressed="true"]{background:var(--amber)}
.bar-planned,.filter-planned[aria-pressed="true"]{background:var(--sky)}
.bar-no-evidence,.filter-no-evidence[aria-pressed="true"]{background:#9a94a8}
.filters{display:flex;flex-wrap:wrap;gap:.4rem}
.filter[aria-pressed="true"]{color:#fff;border-color:transparent}
.filter-all[aria-pressed="true"]{background:var(--ink);color:var(--bg)}
.cap-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:.7rem;margin-top:.7rem;align-items:start}
.cap{background:var(--panel);border-radius:14px;box-shadow:var(--shadow)}
.cap[data-status="implemented"]{--k:var(--green)}.cap[data-status="in-development"]{--k:var(--amber)}.cap[data-status="planned"]{--k:var(--sky)}.cap[data-status="no-evidence"]{--k:#9a94a8}
.cap>summary{list-style:none;display:grid;grid-template-columns:auto 1fr;gap:.1rem .6rem;padding:.75rem .9rem;align-items:center;cursor:pointer}
.cap>summary::-webkit-details-marker{display:none}
.cap-dot{width:.7rem;height:.7rem;border-radius:50%;grid-row:span 2;background:var(--k)}
.cap[data-status="no-evidence"] .cap-dot{background:transparent;border:2px dashed var(--k)}
.cap-title{font-weight:700;font-size:.95rem;line-height:1.35}
.cap-group{font-size:.76rem;color:var(--muted)}
.cap[open]{background:color-mix(in srgb,var(--k) 8%,var(--panel))}
.cap-body{padding:0 .95rem .85rem 2.2rem;font-size:.9rem;color:var(--ink-2)}
.cap-body p{margin:.3rem 0}
.tech{margin-top:.4rem;font-size:.8rem}
.tech summary{cursor:pointer;color:var(--muted)}
/* investor + domains */
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:.7rem;margin:1rem 0}
.tile{background:linear-gradient(160deg,color-mix(in srgb,var(--c) 16%,var(--panel)),var(--panel) 70%);border-radius:16px;padding:.85rem 1rem;display:flex;flex-direction:column;box-shadow:var(--shadow)}
.tile b{font-size:1.9rem;font-family:var(--mono);line-height:1.15;color:var(--c)}
.tile b.long{font-size:1.3rem;line-height:1.5}
.tile span{font-size:.86rem;font-weight:700}
.tile small{font-size:.75rem;color:var(--muted)}
.three-col{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem}
.col{background:var(--panel);border-radius:16px;padding:.3rem 1rem .8rem;box-shadow:var(--shadow)}
.col h3{margin:.8rem 0 .4rem;color:var(--c)}
.fact{border-bottom:1px solid var(--line-2);padding:.45rem 0}
.fact:last-child{border-bottom:0}
.fact summary{font-weight:700;font-size:.92rem;cursor:pointer}
.fact p{margin:.3rem 0;font-size:.88rem;color:var(--ink-2)}
.plain{list-style:none;margin:0;padding:0;display:grid;gap:.55rem}
.plain li{display:flex;flex-direction:column;font-size:.88rem;color:var(--ink-2)}
.plain strong{color:var(--ink);font-size:.92rem}
.nodata .chip{font-size:.85rem}
.fold{background:var(--panel);border-radius:14px;padding:.65rem 1rem;margin:.8rem 0;box-shadow:var(--shadow)}
.fold>summary{font-weight:700;cursor:pointer}
.snapshot-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:.5rem}
.snapshot-grid dt{font-size:.78rem;color:var(--muted)}
.snapshot-grid dd{margin:0;font-weight:700}
.domain-cloud{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}
.domain-box{background:var(--panel);border-radius:var(--radius);padding:1rem;box-shadow:var(--shadow);margin-bottom:1.2rem}
.domain-cloud li{display:contents}
.domain{font:inherit;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:999px;padding:calc(.45rem * var(--s)) calc(1rem * var(--s));background:color-mix(in srgb,var(--c) 15%,var(--panel));border:2px solid color-mix(in srgb,var(--c) 40%,transparent);color:var(--ink);transition:background .2s,border-color .2s}
.domain:hover{background:color-mix(in srgb,var(--c) 24%,var(--panel))}
.domain[aria-expanded="true"]{background:color-mix(in srgb,var(--c) 32%,var(--panel));border-color:var(--c)}
.inline-note{margin-top:.8rem;padding:.75rem .95rem;border-radius:14px;background:color-mix(in srgb,var(--solid) 70%,transparent);font-size:.9rem;color:var(--ink-2)}
.inline-note p{margin:.2rem 0}
.note-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:.2rem .6rem}
.note-head strong{font-size:1rem;color:var(--ink)}
.note-group{font-size:.76rem;color:var(--muted)}
.example{display:flex;gap:.55rem;align-items:flex-start;margin-top:.45rem!important;color:var(--ink)}
.ex-tag{flex:none;font-size:.72rem;font-weight:800;color:var(--teal);background:color-mix(in srgb,var(--teal) 14%,transparent);border-radius:999px;padding:.08rem .55rem;margin-top:.1rem}
.chip-btn{font:inherit;font-size:.82rem;border:1px solid var(--glass-edge);cursor:pointer}
.chip-btn:hover,.chip-btn.is-picked{background:color-mix(in srgb,var(--violet) 22%,var(--panel))}
.chain-note{grid-column:1/-1;margin-top:.2rem}
.player .play:hover{background:var(--c);filter:brightness(1.08)}

.domain b{font-size:calc(.9rem * var(--s));color:var(--ink)}
.domain small{font-size:.72rem;color:var(--muted)}
/* versions */
.timeline{list-style:none;margin:0 0 1rem;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:.6rem}
.timeline>li{background:var(--panel);border-radius:14px;padding:.55rem .75rem;box-shadow:var(--shadow)}
.timeline>li.current{background:color-mix(in srgb,var(--pink) 16%,var(--panel))}
.timeline>li.current summary b{color:var(--pink)}
.timeline summary{cursor:pointer;display:flex;flex-direction:column}
.timeline summary b{font-family:var(--mono)}
.timeline summary small{color:var(--muted);font-size:.75rem}
.timeline ul{margin:.3rem 0 0;padding-left:1rem;font-size:.8rem;color:var(--ink-2)}
.timeline li:has(details[open]){grid-column:1/-1}
.gate{list-style:none;margin:.4rem 0 1rem;padding:0;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.gate li{display:flex;align-items:center;gap:.45rem;background:color-mix(in srgb,var(--c) 13%,var(--panel));border-radius:999px;padding:.3rem .85rem .3rem .35rem;font-size:.86rem;font-weight:600}
.gate li span{width:1.4rem;height:1.4rem;border-radius:50%;display:grid;place-items:center;background:var(--c);color:#fff;font-size:.75rem}
.gate li+li::before{content:"→";color:var(--muted);margin:0 .2rem 0 -.6rem;order:-1}
.glossary{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:.5rem}
.glossary dt{font-weight:700}.glossary dd{margin:0 0 .3rem;color:var(--ink-2);font-size:.88rem}
code.path{color:var(--ink-2)}
footer{max-width:1200px;margin:0 auto;padding:1.4rem 1.25rem 3rem;color:var(--muted);font-size:.82rem}
@media (max-width:1000px){.scene{grid-template-columns:1fr}.story{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}.minute{grid-template-columns:repeat(2,minmax(0,1fr))}.stats{grid-template-columns:repeat(3,minmax(0,1fr))}.three-col{grid-template-columns:1fr}}
@media (max-width:760px){.topbar-inner{flex-direction:column;align-items:stretch;gap:.2rem}.brand span{display:none}.hero{padding-top:1.8rem}.swipe{display:block}.chain-row{grid-template-columns:auto 1fr}.chain-steps{grid-column:1/-1}}
@media (max-width:520px){body{font-size:15px}.minute{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.cap-grid{grid-template-columns:1fr}.seq{padding-left:2rem}.seq-label{font-size:.76rem}.seq-head span{font-size:.72rem;margin:0 .12rem}.story{grid-template-columns:1fr 1fr;gap:.3rem}.story li{padding:.35rem .5rem}.story b{font-size:.82rem}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
@media print{.topbar,.player,.detail,.filters{display:none}}
`;

const SCRIPT = `
(function(){
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(s,r){return (r||document).querySelector(s);}
  function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
  function copy(target,source){if(target&&source){target.innerHTML=source.innerHTML;}}
  function activate(el,fn){el.addEventListener('click',fn);if(el.tagName!=='BUTTON'&&el.tagName!=='A'){el.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();fn();}});}}
  function whenVisible(el,fn){if(!el||reduce||!('IntersectionObserver' in window))return;var io=new IntersectionObserver(function(entries){if(entries[0].isIntersecting){io.disconnect();fn();}},{threshold:.4});io.observe(el);}
  // A step player: show(i) renders step i; play/prev/next drive it.
  function player(root,count,show,interval){
    if(!root)return null;var index=-1,timer=null,btn=$('[data-action="play"]',root),label=btn?btn.textContent:'',bar=$('.progress',root);
    function go(i){index=Math.max(0,Math.min(count-1,i));show(index);if(bar)bar.style.setProperty('--p',((index+1)/count*100)+'%');}
    function stop(){if(timer){clearInterval(timer);timer=null;}if(btn)btn.textContent=label;}
    function play(){if(timer){stop();return;}if(index>=count-1)index=-1;btn.textContent='❚❚ 暂停';go(index+1);timer=setInterval(function(){if(index>=count-1){stop();return;}go(index+1);},interval);}
    if(btn)btn.addEventListener('click',play);
    var next=$('[data-action="next"]',root),prev=$('[data-action="prev"]',root);
    if(next)next.addEventListener('click',function(){stop();go(index+1);});
    if(prev)prev.addEventListener('click',function(){stop();go(index-1);});
    return {go:function(i){stop();go(i);},play:play,stop:stop,index:function(){return index;}};
  }

  // In-page links scroll by script so they also work from data: or sandboxed URLs.
  document.addEventListener('click',function(e){
    var link=e.target.closest&&e.target.closest('a[href^="#"]');if(!link)return;
    var id=decodeURIComponent(link.getAttribute('href').slice(1));var target=id?document.getElementById(id):document.body;if(!target)return;
    e.preventDefault();target.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});try{history.replaceState(null,'','#'+id);}catch(err){}
  });
  var links=$$('nav a[href^="#"]');
  if('IntersectionObserver' in window){var nio=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting){links.forEach(function(link){link.setAttribute('aria-current',String(link.getAttribute('href')==='#'+entry.target.id));});}});},{rootMargin:'-35% 0px -60% 0px'});links.forEach(function(link){var t=document.getElementById(link.getAttribute('href').slice(1));if(t)nio.observe(t);});}

  // Architecture scene story.
  var scene=$('.scene'),story=$$('.story li'),sceneDetail=$('#scene-detail');
  function sceneShow(i){
    var li=story[i];var nodes=li.getAttribute('data-nodes').split(' '),edges=li.getAttribute('data-edges').split(' ');
    scene.classList.add('is-playing');
    $$('[data-snode]').forEach(function(n){n.classList.remove('is-picked');n.classList.toggle('is-on',nodes.indexOf(n.getAttribute('data-snode'))>=0);});
    $$('[data-sedge]').forEach(function(g){var on=edges.indexOf(g.getAttribute('data-sedge'))>=0;g.classList.toggle('is-on',on);var a=g.querySelector('animateMotion');if(a&&!reduce){try{on?a.beginElement():a.endElement();}catch(err){}}});
    story.forEach(function(s,k){s.classList.toggle('is-active',k===i);s.classList.toggle('is-done',k<i);});
    var box=$('.scene-scroll'),svg=$('.scene-svg');
    if(box&&svg&&box.scrollWidth>box.clientWidth+4){var xs=[];$$('.snode.is-on rect').forEach(function(r){var b=r.getBBox();xs.push(b.x,b.x+b.width);});if(xs.length){var ratio=box.scrollWidth/svg.viewBox.baseVal.width;var mid=(Math.min.apply(null,xs)+Math.max.apply(null,xs))/2*ratio;box.scrollTo({left:mid-box.clientWidth/2,behavior:reduce?'auto':'smooth'});}}
    sceneDetail.innerHTML='<p><strong>'+(i+1)+'. '+li.querySelector('b').textContent+'</strong> '+li.querySelector('small').innerHTML+'</p>';
  }
  var sceneCtl=player($('[data-player="scene"]'),story.length,sceneShow,2600);
  story.forEach(function(li,k){activate(li,function(){sceneCtl.go(k);});});
  $$('[data-snode]').forEach(function(n){activate(n,function(){if(sceneCtl)sceneCtl.stop();scene.classList.remove('is-playing');$$('[data-snode]').forEach(function(o){o.classList.toggle('is-picked',o===n);});copy(sceneDetail,$('[data-snode-detail="'+n.getAttribute('data-snode')+'"]'));});});
  whenVisible(scene,function(){if(sceneCtl&&sceneCtl.index()<0)sceneCtl.play();});

  // Coding-session sequence.
  var seq=$('[data-seq]'),rows=$$('.seq-row'),seqDetail=$('.seq-detail');
  if(seq)seq.classList.add('is-js');
  var seqCtl=player($('[data-player="seq"]'),rows.length,function(i){rows.forEach(function(row,k){row.classList.toggle('is-active',k===i);row.classList.toggle('is-done',k<i);});copy(seqDetail,$('[data-seq-detail="'+i+'"]'));},2300);
  rows.forEach(function(row,k){row.setAttribute('tabindex','0');row.setAttribute('role','button');activate(row,function(){seqCtl.go(k);});});
  whenVisible(seq,function(){if(seqCtl&&seqCtl.index()<0)seqCtl.play();});

  // Module groups: build layer by layer.
  var gfig=$('.group-svg'),build=$$('.build-steps li'),gcap=$('[data-player="groups"] .caption'),gdetail=$('#group-detail');
  var groupCtl=player($('[data-player="groups"]'),build.length,function(i){
    var on=build[i].getAttribute('data-groups').split(' ');gfig.classList.add('groups-playing');
    $$('[data-group]',gfig).forEach(function(g){var id=g.getAttribute('data-group');var hit=on.indexOf(id)>=0;g.classList.toggle('is-on',hit);if(hit)g.classList.add('is-lit');});
    $$('.gedge',gfig).forEach(function(e){e.classList.toggle('is-on',on.indexOf(e.getAttribute('data-from'))>=0);});
    gcap.textContent=build[i].textContent;
  },2400);
  if(groupCtl){$('[data-player="groups"] [data-action="play"]').addEventListener('click',function(){if(groupCtl.index()<0||groupCtl.index()===build.length-1){$$('.is-lit',gfig).forEach(function(g){g.classList.remove('is-lit');});}});}
  $$('[data-group]').forEach(function(g){activate(g,function(){if(groupCtl)groupCtl.stop();gfig.classList.remove('groups-playing');$$('[data-group]').forEach(function(o){o.classList.toggle('is-on',o===g);});copy(gdetail,$('[data-group-detail="'+g.getAttribute('data-group')+'"]'));});});
  whenVisible(gfig,function(){if(groupCtl&&groupCtl.index()<0){$('[data-player="groups"] [data-action="play"]').click();}});

  // Collaboration chains: light each link from the foundation upwards; the
  // explanation opens inside the same card.
  var chainTimers=[];
  function chainNote(li){
    var row=li.closest('.chain-row');
    $$('.chain-note').forEach(function(n){if(n.parentElement!==row)n.hidden=true;});
    var note=$('.chain-note',row);note.hidden=false;copy(note,$('[data-module-note="'+li.getAttribute('data-module-key')+'"]'));
  }
  function clearChains(){chainTimers.forEach(clearTimeout);chainTimers=[];$$('.chain-steps li').forEach(function(li){li.classList.remove('is-lit','is-now');});}
  $$('[data-chain-play]').forEach(function(btn){btn.addEventListener('click',function(){
    clearChains();var steps=$$('li',btn.parentElement.querySelector('.chain-steps'));var wait=reduce?0:1300;
    steps.forEach(function(li,k){chainTimers.push(setTimeout(function(){steps.forEach(function(x){x.classList.remove('is-now');});li.classList.add('is-lit','is-now');chainNote(li);},k*wait));});
  });});
  $$('.chain-steps li').forEach(function(li){activate(li,function(){clearChains();var steps=$$('li',li.parentElement);steps.forEach(function(x,k){if(k<=steps.indexOf(li))x.classList.add('is-lit');});li.classList.add('is-now');chainNote(li);});});

  // Module buttons inside a group's detail open the module note in place.
  document.addEventListener('click',function(e){
    var btn=e.target.closest&&e.target.closest('[data-module-open]');if(!btn)return;
    var panel=btn.closest('.detail');if(!panel)return;
    $$('[data-module-open]',panel).forEach(function(b){b.classList.toggle('is-picked',b===btn);});
    copy($('.inline-note',panel),$('[data-module-note="'+btn.getAttribute('data-module-open')+'"]'));
  });

  // Domains expand in the same card; clicking again collapses.
  var domainNote=$('.domain-note'),domainEmpty=domainNote?domainNote.innerHTML:'';
  $$('[data-domain]').forEach(function(btn){btn.addEventListener('click',function(){
    var open=btn.getAttribute('aria-expanded')==='true';
    $$('[data-domain]').forEach(function(b){b.setAttribute('aria-expanded','false');});
    if(open){domainNote.innerHTML=domainEmpty;return;}
    btn.setAttribute('aria-expanded','true');copy(domainNote,$('[data-domain-detail="'+btn.getAttribute('data-domain')+'"]'));
  });});

  // Task → release flow.
  $$('[data-player="flow"]').forEach(function(root){
    var figure=document.getElementById(root.getAttribute('data-target'));var detail=document.getElementById(figure.id+'-detail');
    var wide=$('.diagram-wide',figure),narrow=$('.diagram-narrow',figure);
    function nodesOf(svg){return $$('[data-node]',svg).sort(function(a,b){return a.getAttribute('data-order')-b.getAttribute('data-order');});}
    var count=nodesOf(wide).length;
    function show(i){[wide,narrow].forEach(function(svg){svg.classList.add('flow-playing');var list=nodesOf(svg);var id=list[i].getAttribute('data-node');var prev=i>0?list[i-1].getAttribute('data-node'):'';
      list.forEach(function(n,k){n.classList.toggle('is-selected',k===i);n.classList.toggle('is-done',k<i);});
      $$('.edge',svg).forEach(function(e){e.classList.toggle('is-related',e.getAttribute('data-to')===id&&e.getAttribute('data-from')===prev);});});
      copy(detail,document.getElementById(figure.id+'-item-'+nodesOf(wide)[i].getAttribute('data-node')));}
    var ctl=player(root,count,show,1900);
    $$('[data-node]',figure).forEach(function(n){activate(n,function(){ctl.go(Number(n.getAttribute('data-order')));});});
  });

  // Capability filter.
  var filters=$$('.filter'),cards=$$('.cap'),count=$('#cap-count');
  function applyFilter(key){var shown=0;cards.forEach(function(card){var on=key==='all'||card.getAttribute('data-status')===key;card.hidden=!on;if(on)shown++;});filters.forEach(function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-filter')===key));});if(count&&key!=='all')count.textContent='显示 '+shown+' 项';}
  filters.forEach(function(b){b.addEventListener('click',function(){applyFilter(b.getAttribute('data-filter'));});});
})();
`;

export function renderShowcaseHtml({ content, facts, digest, generatedAt, metaNames }) {
  const { release } = facts;
  placeholderValues = showcasePlaceholders(facts);
  const title = `${release.name} 系统全景 · v${release.version}`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="description" content="${esc(content.hero.description)}">
<meta name="${metaNames.digest}" content="${esc(digest)}">
<meta name="${metaNames.date}" content="${esc(generatedAt)}">
<meta name="devrules-showcase-version" content="${esc(release.version)}">
<title>${esc(title)}</title>
<!-- Generated by devrules showcase build --apply. Do not edit by hand: edit the showcase content.json or the repository facts, then rebuild. -->
<style>${STYLE}</style>
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<div class="topbar"><div class="topbar-inner">
  <a class="brand" href="#top"><i aria-hidden="true"></i>${esc(release.name)}<span>系统全景 v${esc(release.version)}</span></a>
  <nav aria-label="页面目录"><ul>
    ${[['top', '概览'], ['architecture', '整体架构'], ['lifecycle', content.scenario.navLabel || '如何生效'], ...(facts.modules.length ? [['modules', '模块配合']] : []), ...(content.workflow ? [['flows', content.workflow.navLabel || '任务到发布']] : []), ['capabilities', '能力'], ['investors', '投资视角'], ['domains', facts.domains.length ? '领域与边界' : '边界与扩展'], ['versions', '版本']].map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join('')}
  </ul></nav>
</div></div>
<main id="main">
${heroSection(content, facts, generatedAt)}
${architectureSection(content, facts)}
${lifecycleSection(content, facts)}
${modulesSection(content, facts)}
${content.workflow ? flowsSection(content) : ''}
${capabilitySection(content)}
${investorSection(content, facts)}
${domainsSection(content, facts)}
${versionSection(content, facts, digest, generatedAt)}
</main>
<footer><p>由仓库事实与人工审阅的叙述自动生成 · ${release.mode === 'versioned' ? `依据 ${esc(release.name)} v${esc(release.version)} · 页面随每次发版校验更新` : `${esc(release.name)} · 按需生成`}</p></footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
