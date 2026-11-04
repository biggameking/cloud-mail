/** Read a selected browser region through an existing evaluate tool.
 * Self-contained for function serialization. No navigation, events, network,
 * storage, form values or asset download. Returned page data is untrusted/private
 * until reviewed. This is an observation aid, never a completeness/fidelity gate.
 */
export function observeWebsiteRegion(selector, options = {}) {
  const limits = { maxNodes: 400, maxDepth: 16, maxText: 32000, ...options };
  for (const [key, ceiling] of [['maxNodes', 3000], ['maxDepth', 40], ['maxText', 200000]]) {
    if (!Number.isInteger(limits[key]) || limits[key] < 1 || limits[key] > ceiling) {
      throw new Error(`Invalid ${key} observation limit`);
    }
  }
  if (Object.keys(limits).some(key => !['maxNodes', 'maxDepth', 'maxText'].includes(key))) {
    throw new Error('Unknown observation option');
  }
  if (typeof selector !== 'string' || !selector || selector.length > 2048) {
    throw new Error('A bounded region selector is required');
  }
  const root = document.querySelector(selector);
  if (!root) throw new Error('Selected region not found');
  const view = root.ownerDocument.defaultView;
  const gaps = [];
  let nodes = 0;
  let textChars = 0;
  const properties = [
    'display', 'position', 'visibility', 'opacity', 'color', 'backgroundColor',
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'whiteSpace', 'textAlign', 'padding', 'margin', 'width', 'height',
    'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'gap', 'gridTemplateColumns',
    'gridTemplateRows', 'flexDirection', 'alignItems', 'justifyContent',
    'border', 'borderRadius', 'boxShadow', 'transform', 'overflowX', 'overflowY',
    'zIndex', 'objectFit', 'objectPosition', 'transition', 'animationName',
    'animationDuration', 'animationTimingFunction', 'outlineStyle', 'outlineWidth',
    'scrollPaddingTop', 'scrollPaddingBottom', 'scrollMarginTop', 'scrollMarginBottom',
  ];
  const gap = (kind, address, detail) => { gaps.push({ kind, address, ...detail }); };
  const text = (value, address) => {
    const content = String(value ?? '');
    const available = Math.max(0, limits.maxText - textChars);
    const captured = content.slice(0, available);
    textChars += captured.length;
    if (captured.length < content.length) gap('text-limit', address, {
      totalCharacters: content.length, capturedCharacters: captured.length,
      continuation: 'Read the remaining text of this node in the same state.',
    });
    return captured;
  };
  const resource = value => {
    if (!value) return null;
    if (/^(data|blob):/i.test(value)) return { kind: 'embedded-or-session-resource', length: value.length };
    try {
      const url = new URL(value, document.baseURI);
      if (!['https:', 'http:'].includes(url.protocol)) return { kind: 'unsupported-scheme' };
      return { kind: 'url', url: `${url.origin}${url.pathname}`, queryOmitted: !!url.search, fragmentOmitted: !!url.hash };
    } catch { return { kind: 'unresolved' }; }
  };
  const styles = element => {
    const computed = view.getComputedStyle(element);
    return Object.fromEntries(properties.map(key => [key, computed[key]]));
  };
  const walk = (node, depth, address) => {
    if (depth > limits.maxDepth || nodes >= limits.maxNodes) {
      gap('traversal-limit', address, { reason: depth > limits.maxDepth ? 'depth' : 'nodes',
        continuation: 'Re-observe this subtree under the same source/state with a sufficient bounded budget.' });
      return null;
    }
    nodes++;
    if (node.nodeType === 3) return { kind: 'text', address, text: text(node.textContent, address) };
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toLowerCase();
    // Do not serialize hidden code, templates, user-editable text or form values.
    if (['script', 'style', 'template', 'noscript', 'input', 'textarea', 'select'].includes(tag)
      || node.isContentEditable) {
      gap('excluded-content', address, { reason: 'code-template-or-user-input', tag });
      return { kind: 'element', tag, address, excluded: true, rect: node.getBoundingClientRect().toJSON() };
    }
    const result = { kind: 'element', tag, address, id: text(node.id, `${address}/id`),
      rect: node.getBoundingClientRect().toJSON(), styles: styles(node),
      role: node.getAttribute('role'), expanded: node.getAttribute('aria-expanded'),
      selected: node.getAttribute('aria-selected'), current: node.getAttribute('aria-current'),
      pressed: node.getAttribute('aria-pressed'), disabled: node.hasAttribute('disabled'),
      childNodesTotal: node.childNodes.length,
      content: [], pseudo: {} };
    if (tag === 'a' && node.hasAttribute('href')) result.link = resource(node.href);
    for (const pseudo of ['::before', '::after']) {
      const s = view.getComputedStyle(node, pseudo);
      result.pseudo[pseudo] = { content: text(s.content, `${address}/${pseudo}`), display: s.display,
        color: s.color, width: s.width, height: s.height };
    }
    if (tag === 'img') result.image = { src: resource(node.src), currentSrc: resource(node.currentSrc),
      naturalWidth: node.naturalWidth, naturalHeight: node.naturalHeight, complete: node.complete,
      alt: text(node.alt, `${address}/alt`) };
    if (tag === 'video' || tag === 'audio') result.media = { currentSrc: resource(node.currentSrc),
      paused: node.paused, loop: node.loop, muted: node.muted, poster: resource(node.poster),
      currentTime: node.currentTime, duration: Number.isFinite(node.duration) ? node.duration : null };
    if (tag === 'canvas') {
      result.canvas = { width: node.width, height: node.height };
      gap('canvas-internals', address, { continuation: 'Capture pixels plus permitted inputs/state outputs; CSS cannot reveal drawn controls or behavior.' });
    }
    if (tag === 'svg') gap('svg-source-not-extracted', address, { continuation: 'Inspect selected SVG geometry/paths through the authorized source tool when needed.' });
    if (tag === 'iframe') gap('frame-not-traversed', address, { continuation: 'Use existing frame tools where authorized; do not infer empty content.' });
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      if (nodes >= limits.maxNodes) {
        gap('traversal-limit', `${address}/content/${i}`, { reason: 'nodes', remainingSiblings: children.length - i,
          continuation: 'Continue from this exact node in the same state.' });
        break;
      }
      const child = walk(children[i], depth + 1, `${address}/content/${i}`);
      if (child) result.content.push(child);
    }
    if (node.shadowRoot) {
      result.shadow = [];
      const shadow = node.shadowRoot.childNodes;
      for (let i = 0; i < shadow.length; i++) {
        if (nodes >= limits.maxNodes) { gap('traversal-limit', `${address}/shadow/${i}`, { reason: 'nodes', remainingSiblings: shadow.length - i }); break; }
        const child = walk(shadow[i], depth + 1, `${address}/shadow/${i}`);
        if (child) result.shadow.push(child);
      }
    } else if (tag.includes('-')) gap('custom-element-unexposed', address, { continuation: 'Closed, absent or uninitialized internals remain unknown.' });
    return result;
  };
  const tree = walk(root, 0, 'root');
  return { version: 1, purpose: 'website-reconstruction-observation', selector,
    observedAt: new Date().toISOString(), source: resource(document.URL),
    viewport: { width: view.innerWidth, height: view.innerHeight, dpr: view.devicePixelRatio },
    scroll: { x: view.scrollX, y: view.scrollY }, fonts: document.fonts?.status ?? 'unknown',
    tree, coverage: { nodes, textChars, limits,
      selectedTraversalComplete: !gaps.some(g => ['traversal-limit', 'text-limit', 'excluded-content'].includes(g.kind)),
      renderedSemanticsComplete: false, gaps },
    limitations: ['Selected properties and current state only; not all CSS, assets or states.',
      'Resource query/fragment and embedded payloads are omitted; resolve exact private assets through the existing owner.',
      'No form values; visible page text may still be private and must be reviewed before sharing.',
      'Observation is not inferred source code, business equivalence or a visual acceptance verdict.'] };
}
