export function sanitizeCodeForScan(text, extension = '') {
  const input = String(text);
  const output = [...input];
  let state = 'code';
  let escaped = false;
  const hashComments = ['.py', '.rb', '.php'].includes(extension);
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
    if (state !== 'code') {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (
        (state === 'single_quote' && char === "'")
        || (state === 'double_quote' && char === '"')
        || (state === 'template_quote' && char === '`')
      ) state = 'code';
      continue;
    }
    if (char === '/' && next === '/') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      state = 'line_comment';
    } else if (char === '/' && next === '*') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      state = 'block_comment';
    } else if (hashComments && char === '#') {
      output[index] = ' ';
      state = 'line_comment';
    } else if (char === "'") state = 'single_quote';
    else if (char === '"') state = 'double_quote';
    else if (char === '`') state = 'template_quote';
  }
  return output.join('');
}

export function sanitizeMarkupForScan(text, extension = '') {
  return maskHtmlComments(sanitizeCodeForScan(text, extension));
}

export function sanitizeMarkdownForKeyScan(text) {
  const lines = String(text).split(/(?<=\n)/);
  let inFence = false;
  let inFrontmatter = lines[0]?.trim() === '---';
  return lines.map((line, index) => {
    const trimmed = line.trim();
    if (index === 0 && inFrontmatter) return maskText(line);
    if (inFrontmatter) {
      if (trimmed === '---') inFrontmatter = false;
      return maskText(line);
    }
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      return maskText(line);
    }
    return inFence ? maskText(line) : line;
  }).join('');
}

export function maskScriptAndStyle(text) {
  return String(text).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, (value) => maskText(value));
}

function maskHtmlComments(text) {
  return String(text).replace(/<!--[\s\S]*?-->/g, (value) => maskText(value));
}

function maskText(value) {
  return String(value).replace(/[^\r\n]/g, ' ');
}
