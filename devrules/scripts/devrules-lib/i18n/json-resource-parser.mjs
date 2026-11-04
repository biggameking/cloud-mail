export function parseJsonResource(raw, { comments = false } = {}) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const normalized = comments ? stripJsonComments(text) : text;
  return parseJsonValueWithDuplicateChecks(normalized);
}

function stripJsonComments(input) {
  const output = [...input];
  let inString = false;
  let escaped = false;
  let state = 'code';
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];
    if (state === 'line_comment') {
      if (char === '\n') state = 'code';
      else output[index] = ' ';
      continue;
    }
    if (state === 'block_comment') {
      if (char === '*' && next === '/') {
        output[index] = ' ';
        output[index + 1] = ' ';
        index += 1;
        state = 'code';
      } else if (char !== '\n' && char !== '\r') output[index] = ' ';
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '/' && next === '/') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      state = 'line_comment';
    } else if (char === '/' && next === '*') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      state = 'block_comment';
    }
  }
  if (state === 'block_comment') throw new Error('Unterminated JSON block comment');
  return output.join('');
}

function parseJsonValueWithDuplicateChecks(input) {
  let index = 0;
  const skipWhitespace = () => {
    while (/\s/.test(input[index] || '')) index += 1;
  };
  const expect = (char) => {
    skipWhitespace();
    if (input[index] !== char) throw new Error(`Expected ${char} near byte ${index}`);
    index += 1;
  };
  const parseString = () => {
    skipWhitespace();
    const start = index;
    if (input[index] !== '"') throw new Error(`Expected JSON string near byte ${index}`);
    index += 1;
    let escaped = false;
    while (index < input.length) {
      const char = input[index++];
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') return JSON.parse(input.slice(start, index));
    }
    throw new Error(`Unterminated JSON string near byte ${start}`);
  };
  const parseValue = (trail = []) => {
    skipWhitespace();
    const char = input[index];
    if (char === '{') {
      index += 1;
      const value = {};
      const keys = new Set();
      skipWhitespace();
      if (input[index] === '}') {
        index += 1;
        return value;
      }
      while (index < input.length) {
        const key = parseString();
        if (keys.has(key)) {
          const path = [...trail, key].join('.');
          throw new Error(`Duplicate JSON localization key ${path || key}`);
        }
        keys.add(key);
        expect(':');
        value[key] = parseValue([...trail, key]);
        skipWhitespace();
        if (input[index] === '}') {
          index += 1;
          return value;
        }
        expect(',');
      }
      throw new Error('Unterminated JSON object');
    }
    if (char === '[') {
      index += 1;
      const value = [];
      skipWhitespace();
      if (input[index] === ']') {
        index += 1;
        return value;
      }
      while (index < input.length) {
        value.push(parseValue([...trail, String(value.length)]));
        skipWhitespace();
        if (input[index] === ']') {
          index += 1;
          return value;
        }
        expect(',');
      }
      throw new Error('Unterminated JSON array');
    }
    if (char === '"') return parseString();
    const start = index;
    while (index < input.length && !/[\s,\]}]/.test(input[index])) index += 1;
    if (start === index) throw new Error(`Expected JSON value near byte ${index}`);
    return JSON.parse(input.slice(start, index));
  };
  const value = parseValue();
  skipWhitespace();
  if (index !== input.length) throw new Error(`Unexpected trailing JSON near byte ${index}`);
  return value;
}
