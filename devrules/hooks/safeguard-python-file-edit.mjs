import { isSensitivePath, mentionsSensitivePath } from './safeguard-sensitive-paths.mjs';

export const PYTHON_INTERPRETERS = new Set(['python', 'python3']);

// Recognize only a closed static Path/read_text/str.replace/write_text grammar.
// Replacement strings are data, not read operands. Everything else falls back
// to the existing conservative scan, including dynamic paths and incomplete code.
function staticEditPaths(source) {
  if (source.length > 65536) return null;
  const tokens = [];
  let offset = 0;
  while (offset < source.length) {
    const rest = source.slice(offset);
    const whitespace = /^[ \t\r]+/.exec(rest);
    if (whitespace) { offset += whitespace[0].length; continue; }
    if (rest[0] === '#') {
      const end = source.indexOf('\n', offset);
      offset = end < 0 ? source.length : end;
      continue;
    }
    const identifier = /^[A-Za-z_][A-Za-z_0-9]*/.exec(rest);
    if (identifier) {
      tokens.push({ kind: 'id', value: identifier[0] });
      offset += identifier[0].length;
    } else if (rest[0] === '"' || rest[0] === "'") {
      const quote = rest[0];
      const triple = rest.startsWith(quote.repeat(3));
      const delimiter = triple ? quote.repeat(3) : quote;
      const start = offset + delimiter.length;
      const end = source.indexOf(delimiter, start);
      if (end < 0) return null;
      const value = source.slice(start, end);
      // Escaped, prefixed, interpolated or unfinished literals are unsupported.
      if (value.includes('\\') || (!triple && /[\r\n]/.test(value))) return null;
      tokens.push({ kind: 'string', value });
      offset = end + delimiter.length;
    } else if ('.(),=;\n'.includes(rest[0])) {
      tokens.push({ kind: rest[0], value: rest[0] });
      offset += 1;
    } else return null;
    if (tokens.length > 10000) return null;
  }
  let index = 0;
  const variables = new Map();
  const paths = [];
  let imported = false;
  let reads = 0;
  const peek = (kind, value) => tokens[index]?.kind === kind
    && (value === undefined || tokens[index].value === value);
  const take = (kind, value) => {
    if (!peek(kind, value)) throw new Error('unsupported');
    return tokens[index++].value;
  };
  const pathExpression = () => {
    if (peek('id', 'Path')) {
      if (!imported) throw new Error('unsupported');
      take('id', 'Path'); take('(');
      const value = take('string'); take(')');
      paths.push(value);
      return { type: 'path', value };
    }
    const name = take('id');
    const value = variables.get(name);
    if (!value || name === 'Path') throw new Error('unsupported');
    return value;
  };
  try {
    while (index < tokens.length) {
      if (peek(';') || peek('\n')) { index += 1; continue; }
      if (peek('id', 'from')) {
        if (imported || variables.size) return null;
        take('id', 'from'); take('id', 'pathlib'); take('id', 'import'); take('id', 'Path');
        imported = true;
      } else {
        let destination = null;
        if (peek('id') && tokens[index + 1]?.kind === '=') {
          destination = take('id'); take('=');
          if (destination === 'Path') return null;
        }
        let value = pathExpression();
        if (peek('.')) {
          take('.'); const method = take('id'); take('(');
          if (method === 'read_text' && value.type === 'path') {
            take(')'); reads += 1; value = { type: 'text' };
          } else if (method === 'replace' && value.type === 'text') {
            take('string'); take(','); take('string'); take(')');
          } else if (method === 'write_text' && value.type === 'path' && !destination) {
            if (variables.get(take('id'))?.type !== 'text') return null;
            take(')'); value = { type: 'written' };
          } else return null;
        }
        if (destination) variables.set(destination, value);
        else if (value.type !== 'written') return null;
      }
      if (index < tokens.length && !peek(';') && !peek('\n')) return null;
    }
    return imported && reads > 0 ? paths : null;
  } catch { return null; }
}

export function pythonFileEditMentionsSensitivePath(source) {
  const paths = staticEditPaths(String(source));
  return paths === null ? mentionsSensitivePath(source) : paths.some(isSensitivePath);
}
