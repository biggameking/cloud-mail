// Page-side functions injected through Runtime.evaluate. They read the page and
// keep references to observed DOM nodes; model output never becomes a selector or
// script. Each function is serialized with its JSON argument.

function snapshotPage({ maxElements, includeText, textChars }) {
  const state = (window.__devrulesComputerUse ||= { seq: 0, refs: new Map() });
  state.seq += 1;
  state.refs = new Map();
  const snapshotId = `s${state.seq}`;
  const interactive = [
    'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary',
    '[role=button]', '[role=link]', '[role=checkbox]', '[role=radio]', '[role=tab]', '[role=menuitem]',
    '[role=menuitemcheckbox]', '[role=menuitemradio]', '[role=option]', '[role=combobox]', '[role=textbox]',
    '[role=searchbox]', '[role=switch]', '[role=slider]', '[role=spinbutton]', '[role=treeitem]', '[role=gridcell]',
    '[contenteditable=""]', '[contenteditable=true]', '[tabindex]:not([tabindex="-1"])', '[onclick]',
  ].join(',');
  const textTypes = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'number', 'password', 'date', 'datetime-local', 'month', 'week', 'time']);
  const clean = (value, max = 100) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const collect = (root, out) => {
    for (const element of root.querySelectorAll(interactive)) out.push(element);
    for (const host of root.querySelectorAll('*')) if (host.shadowRoot) collect(host.shadowRoot, out);
    return out;
  };
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const style = getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return null;
    return rect;
  };
  const roleOf = (element) => {
    const explicit = element.getAttribute('role');
    if (explicit) return explicit.split(/\s+/)[0];
    const tag = element.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'select';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const type = (element.getAttribute('type') || '').toLowerCase();
      if (['checkbox', 'radio'].includes(type)) return type;
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'range') return 'slider';
      if (type === 'file') return 'file';
      return type === 'search' ? 'searchbox' : 'textbox';
    }
    if (element.isContentEditable) return 'textbox';
    return 'generic';
  };
  // A wrapping <label> also contains the control's own text (for example select options).
  const labelText = (label) => {
    const clone = label.cloneNode(true);
    clone.querySelectorAll('select, textarea, input, button').forEach((node) => node.remove());
    return clone.textContent;
  };
  const nameOf = (element) => {
    const labelled = element.getAttribute('aria-labelledby');
    const candidates = [
      element.getAttribute('aria-label'),
      labelled && labelled.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' '),
      element.labels && [...element.labels].map(labelText).join(' '),
      element.getAttribute('placeholder'),
      element.getAttribute('title'),
      element.getAttribute('alt'),
      element.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(element.type) ? element.value : '',
      element.tagName === 'SELECT' ? '' : element.innerText,
      element.querySelector?.('img[alt]')?.getAttribute('alt'),
    ];
    for (const candidate of candidates) {
      const text = clean(candidate);
      if (text) return text;
    }
    return '';
  };
  const kindOf = (element, role) => {
    if (element.tagName === 'SELECT') return 'select';
    const typeable = (element.tagName === 'INPUT' && textTypes.has((element.getAttribute('type') || '').toLowerCase()))
      || element.tagName === 'TEXTAREA' || element.isContentEditable || ['textbox', 'searchbox'].includes(role)
      || (role === 'combobox' && element.tagName === 'INPUT');
    return typeable ? 'type' : 'click';
  };
  const seen = new Set();
  const candidates = [];
  for (const element of collect(document, [])) {
    if (seen.has(element)) continue;
    seen.add(element);
    const rect = visible(element);
    if (!rect) continue;
    const inViewport = rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
    candidates.push({ element, rect, inViewport });
  }
  candidates.sort((a, b) => Number(b.inViewport) - Number(a.inViewport));
  const elements = [];
  for (const { element, rect, inViewport } of candidates.slice(0, maxElements)) {
    const ref = `e${elements.length + 1}`;
    state.refs.set(ref, element);
    const role = roleOf(element);
    const kind = kindOf(element, role);
    const entry = { ref, role, kind, name: nameOf(element), inViewport };
    if (element.tagName === 'INPUT' && element.type === 'password') entry.value = element.value ? '[hidden]' : '';
    else if ('value' in element && element.tagName !== 'BUTTON' && element.tagName !== 'SELECT' && typeof element.value === 'string') entry.value = clean(element.value, 200);
    else if (element.isContentEditable) entry.value = clean(element.innerText, 200);
    if (element.tagName === 'SELECT') {
      entry.value = clean(element.selectedOptions[0]?.label || '');
      entry.options = [...element.options].slice(0, 40).map((option, index) => ({ index, label: clean(option.label, 80), value: option.value }));
    }
    if (element.type === 'checkbox' || element.type === 'radio') entry.checked = element.checked;
    else if (element.hasAttribute('aria-checked')) entry.checked = element.getAttribute('aria-checked') === 'true';
    if (element.hasAttribute('aria-expanded')) entry.expanded = element.getAttribute('aria-expanded') === 'true';
    if (element.hasAttribute('aria-selected')) entry.selected = element.getAttribute('aria-selected') === 'true';
    if (element.disabled === true || element.getAttribute('aria-disabled') === 'true') entry.disabled = true;
    if (element.tagName === 'A') entry.href = clean(element.href, 300);
    entry.box = [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)];
    elements.push(entry);
  }
  const result = {
    snapshotId,
    url: location.href,
    title: document.title,
    viewport: { width: innerWidth, height: innerHeight, scrollY: Math.round(scrollY), scrollHeight: document.documentElement.scrollHeight },
    elements,
    truncated: candidates.length > elements.length,
  };
  if (includeText) result.text = String(document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, textChars);
  return result;
}

function resolveTarget({ ref }) {
  const state = window.__devrulesComputerUse;
  if (!state) return { error: 'no-snapshot' };
  const element = state.refs.get(ref);
  if (!element) return { error: 'unknown-ref' };
  if (!element.isConnected) return { error: 'stale-ref' };
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const rect = element.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return { error: 'not-visible' };
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  const related = hit && (hit === element || element.contains(hit) || hit.contains(element)
    || (element.labels && [...element.labels].some((label) => label.contains(hit))));
  const disabled = element.disabled === true || element.getAttribute('aria-disabled') === 'true';
  return {
    x, y, disabled,
    occludedBy: related || !hit ? null : `${hit.tagName.toLowerCase()} ${String(hit.innerText || hit.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60)}`.trim(),
  };
}

function prepareTyping({ ref, clear }) {
  const element = window.__devrulesComputerUse?.refs.get(ref);
  if (!element?.isConnected) return { error: 'stale-ref' };
  element.focus();
  if (!clear) return { ok: true };
  if (typeof element.select === 'function' && 'value' in element) element.select();
  else if (element.isContentEditable) document.execCommand('selectAll');
  return { ok: true };
}

function selectOption({ ref, option }) {
  const element = window.__devrulesComputerUse?.refs.get(ref);
  if (!element?.isConnected) return { error: 'stale-ref' };
  if (element.tagName !== 'SELECT') return { error: 'not-a-select' };
  const wanted = String(option).trim().toLowerCase();
  const match = [...element.options].find((entry) => entry.value.toLowerCase() === wanted)
    || [...element.options].find((entry) => entry.label.trim().toLowerCase() === wanted)
    || [...element.options].find((entry) => entry.label.trim().toLowerCase().includes(wanted));
  if (!match) return { error: 'option-not-found', options: [...element.options].slice(0, 40).map((entry) => entry.label.trim()) };
  element.value = match.value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  return { selected: match.label.trim(), value: match.value };
}

function settleFrames() {
  return new Promise((resolve) => {
    const done = () => resolve(document.readyState);
    const timer = setTimeout(done, 60);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); done(); }));
  });
}

export function pageCall(fn, argument) {
  return `(${fn.toString()})(${JSON.stringify(argument ?? {})})`;
}

export const PAGE_SCRIPTS = Object.freeze({ snapshotPage, resolveTarget, prepareTyping, selectOption, settleFrames });
