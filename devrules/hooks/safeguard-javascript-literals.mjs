import { isSensitivePath, mentionsSensitivePath } from './safeguard-sensitive-paths.mjs';

export const JAVASCRIPT_INTERPRETERS = new Set(['node', 'nodejs', 'bun', 'deno']);

// Bounded lexical inspection, not evaluation or a data-flow proof. Keep every
// path literal (including aliases), but do not split prose into invented paths.
// Unsupported/unfinished syntax retains the conservative whole-source check.
function inspectLiterals(source) {
  const text = String(source);
  const literals = [];
  const spans = [];
  let index = 0;
  let complete = true;
  let taggedTemplate = false;
  let interpolated = false;
  const escape = () => {
    const char = text[index++];
    if (char === undefined) { complete = false; return ''; }
    if (char === '\n') return '';
    if (char === '\r') { if (text[index] === '\n') index += 1; return ''; }
    if (char === 'x' || char === 'u') {
      const braced = char === 'u' && text[index] === '{';
      const match = (braced ? /^\{([a-f\d]{1,6})\}/i : char === 'u' ? /^([a-f\d]{4})/i : /^([a-f\d]{2})/i).exec(text.slice(index));
      if (!match || parseInt(match[1], 16) > 0x10ffff) { complete = false; return ''; }
      index += match[0].length;
      return String.fromCodePoint(parseInt(match[1], 16));
    }
    if (/\d/.test(char)) { complete = false; return char; }
    return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' })[char] ?? char;
  };
  const quoted = (quote, depth, start) => {
    let value = '';
    while (index < text.length && complete) {
      const char = text[index++];
      if (char === quote) {
        spans.push({ start, end: index, literal: literals.length });
        literals.push(value);
        return;
      }
      if (char === '\\') value += escape();
      else if (quote === '`' && char === '$' && text[index] === '{') {
        interpolated = true;
        literals.push(value);
        value = '';
        index += 1;
        code(true, depth + 1);
      } else if (quote !== '`' && /[\r\n]/.test(char)) complete = false;
      else value += char;
    }
    complete = false;
  };
  const code = (interpolation = false, depth = 0) => {
    if (depth > 32) { complete = false; return; }
    let braces = 0;
    while (index < text.length && complete) {
      const char = text[index++];
      if (char === '"' || char === "'" || char === '`') {
        if (char === '`' && /[\w$\])]+\s*$/.test(text.slice(0, index - 1))
          && !/\b(?:return|throw|yield|await)\s*$/.test(text.slice(0, index - 1))) taggedTemplate = true;
        quoted(char, depth, index - 1);
      }
      else if (char === '/' && text[index] === '/') {
        const start = index - 1;
        const end = text.indexOf('\n', index + 1);
        index = end < 0 ? text.length : end + 1;
        spans.push({ start, end: index, literal: -1 });
      } else if (char === '/' && text[index] === '*') {
        const start = index - 1;
        const end = text.indexOf('*/', index + 1);
        if (end < 0) { complete = false; return; }
        index = end + 2;
        spans.push({ start, end: index, literal: -1 });
      } else if (char === '/') {
        // A slash can start a regexp or be division. Do not guess and discard
        // code that might contain another literal/read boundary.
        complete = false;
      } else if (char === '{') braces += 1;
      else if (char === '}') {
        if (interpolation && braces === 0) return;
        braces -= 1;
      }
    }
    if (interpolation) complete = false;
  };
  code();
  return { complete, literals, spans, taggedTemplate, interpolated };
}

export function javascriptHasTaggedTemplate(source) {
  const result = inspectLiterals(source);
  return result.taggedTemplate || (!result.complete && String(source).includes('`'));
}

export function javascriptMentionsSensitivePath(source) {
  const text = String(source);
  if (/\b(?:eval|Function)\s*\(/.test(text)) return mentionsSensitivePath(text);
  const { complete, literals, spans, interpolated, taggedTemplate } = inspectLiterals(text);
  if (!complete) return mentionsSensitivePath(text);
  if (interpolated || taggedTemplate) return literals.some((value) => isSensitivePath(value)
    || (/^[\s]*[\[\{"']/.test(value) && mentionsSensitivePath(value)))
    || (taggedTemplate && literals.some(mentionsSensitivePath));
  // Compare the operands of actual reads, not every string next to a read.
  // Retain conservative handling for unsupported syntax and dynamic execution.
  let code = text;
  for (const span of [...spans].sort((a, b) => b.start - a.start)) {
    code = code.slice(0, span.start) + (span.literal < 0 ? ' ' : ` literal_${span.literal} `) + code.slice(span.end);
  }
  // Aliased/computed reader functions need the conservative lane; this bounded
  // operand check does not resolve arbitrary JavaScript call targets.
  if (literals.some(value => /^(?:readFile(?:Sync)?|createReadStream|open(?:Sync)?|exec(?:Sync|FileSync|File)?|spawn(?:Sync)?)$/.test(value))
    || /\b(?:readFile(?:Sync)?|createReadStream|open(?:Sync)?|exec(?:Sync|FileSync|File)?|spawn(?:Sync)?)\b(?!\s*\()/.test(code)) {
    return literals.some(value => isSensitivePath(value) || mentionsSensitivePath(value));
  }
  const bindings = new Map();
  for (const [, name, value] of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*([^;\n]+)/g)) {
    bindings.set(name, [...(bindings.get(name) || []), value]);
  }
  const sensitive = (expression, shell) => {
    const pending = [expression];
    const visited = new Set();
    while (pending.length) {
      for (const [name] of pending.pop().matchAll(/[\w$]+/g)) {
        const literal = /^literal_(\d+)$/.exec(name);
        if (literal) {
          const value = literals[Number(literal[1])];
          if (value !== undefined && (isSensitivePath(value)
            || ((shell || /^[\s]*[\[\{"']/.test(value)) && mentionsSensitivePath(value)))) return true;
        } else if (!visited.has(name)) {
          visited.add(name);
          pending.push(...(bindings.get(name) || []));
        }
      }
    }
    return false;
  };
  for (const call of code.matchAll(/\b(readFile(?:Sync)?|createReadStream|open(?:Sync)?|exec(?:Sync|FileSync|File)?|spawn(?:Sync)?|system|popen)\s*\(/g)) {
    const start = call.index + call[0].length;
    let depth = 0;
    let end = start;
    for (; end < code.length; end += 1) {
      const char = code[end];
      if (depth === 0 && /[,)]/.test(char)) break;
      if (/[([{]/.test(char)) depth += 1;
      if (/[)\]}]/.test(char)) depth -= 1;
    }
    if (sensitive(code.slice(start, end), /^(?:exec|spawn|system|popen)/.test(call[1]))) return true;
  }
  return false;
}
