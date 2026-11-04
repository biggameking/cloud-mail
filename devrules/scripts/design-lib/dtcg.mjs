import fs from 'node:fs';

export const DTCG_FORMAT_VERSION = '2025.10';

const SUPPORTED_TYPES = new Set([
  'boolean',
  'border',
  'color',
  'cubicBezier',
  'dimension',
  'duration',
  'fontFamily',
  'fontWeight',
  'gradient',
  'number',
  'shadow',
  'strokeStyle',
  'string',
  'transition',
  'typography',
]);

export function loadDtcgFile(filePath) {
  let document;
  try {
    document = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`invalid design token JSON: ${error.message}`);
  }

  const validation = validateDtcg(document);
  if (validation.errors.length > 0) {
    throw new Error(`invalid DTCG token document: ${validation.errors.join('; ')}`);
  }
  const resolution = resolveDtcg(document);
  if (resolution.broken.length > 0) {
    throw new Error(`invalid DTCG aliases: ${resolution.broken.map((item) => `${item.at} -> {${item.ref}}${item.reason === 'circular' ? ' (circular)' : ''}`).join('; ')}`);
  }

  return {
    document,
    resolvedDocument: resolution.document,
    raw: dtcgToLegacy(document),
    resolved: dtcgToLegacy(resolution.document),
    tokens: validation.tokens,
    warnings: validation.warnings,
  };
}

export function validateDtcg(document) {
  const errors = [];
  const warnings = [];
  const tokens = [];
  if (!isObject(document)) {
    return { valid: false, errors: ['document root must be an object'], warnings, tokens };
  }

  walkTokenTree(document, [], undefined, ({ path, node, type }) => {
    const tokenPath = path.join('.');
    if (!type) {
      errors.push(`${tokenPath}: token requires $type or an inherited group $type`);
      return;
    }
    if (!SUPPORTED_TYPES.has(type)) warnings.push(`${tokenPath}: unrecognized token type ${type}; value is preserved but adapter support is not guaranteed`);
    if (!isAlias(node.$value)) validateValue(type, node.$value, tokenPath, errors);
    tokens.push({ path: tokenPath, type });
  }, errors);

  return { valid: errors.length === 0, errors, warnings, tokens };
}

export function resolveDtcg(document) {
  const records = new Map();
  const structureErrors = [];
  walkTokenTree(document, [], undefined, (record) => records.set(record.path.join('.'), record), structureErrors);
  const broken = structureErrors.map((message) => ({ at: '<structure>', ref: message }));
  const cache = new Map();

  const resolveToken = (tokenPath, stack = []) => {
    if (cache.has(tokenPath)) return cache.get(tokenPath);
    const record = records.get(tokenPath);
    if (!record) return undefined;
    if (stack.includes(tokenPath)) {
      broken.push({ at: stack.at(-1) ?? tokenPath, ref: tokenPath, reason: 'circular' });
      return record.node.$value;
    }
    const value = resolveValue(record.node.$value, tokenPath, [...stack, tokenPath]);
    cache.set(tokenPath, value);
    return value;
  };

  const resolveValue = (value, at, stack) => {
    if (isAlias(value)) {
      const ref = aliasPath(value);
      if (!records.has(ref)) {
        broken.push({ at, ref, reason: 'missing' });
        return value;
      }
      return resolveToken(ref, stack);
    }
    if (Array.isArray(value)) return value.map((entry) => resolveValue(entry, at, stack));
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, resolveValue(entry, at, stack)]));
    return value;
  };

  const clone = (node, path = [], inheritedType) => {
    if (!isObject(node)) return node;
    const type = typeof node.$type === 'string' ? node.$type : inheritedType;
    if (Object.hasOwn(node, '$value')) {
      const tokenPath = normalizedPath(path).join('.');
      return { ...node, $value: resolveToken(tokenPath), ...(node.$type ? {} : type ? { $type: type } : {}) };
    }
    const output = {};
    for (const [key, value] of Object.entries(node)) {
      output[key] = key.startsWith('$') ? value : clone(value, [...path, key], type);
    }
    return output;
  };

  return { document: clone(document), broken: uniqueBroken(broken) };
}

export function dtcgToLegacy(document) {
  const output = {};
  const errors = [];
  walkTokenTree(document, [], undefined, ({ path, node, type }) => {
    setPath(output, normalizedPath(path), formatTokenValue(type, node.$value));
  }, errors);
  if (errors.length > 0) throw new Error(errors.join('; '));
  return output;
}

export function formatTokenValue(type, value) {
  if (isAlias(value)) return value;
  if (type === 'color') return colorToCss(value);
  if (type === 'dimension' || type === 'duration') return measurementToCss(value);
  if (type === 'cubicBezier') return Array.isArray(value) ? `cubic-bezier(${value.join(', ')})` : String(value);
  if (type === 'fontFamily') return Array.isArray(value) ? value.join(', ') : String(value);
  if (type === 'typography' && isObject(value)) {
    return {
      ...value,
      ...(value.fontFamily !== undefined ? { fontFamily: formatTokenValue('fontFamily', value.fontFamily) } : {}),
      ...(value.fontSize !== undefined ? { fontSize: formatTokenValue('dimension', value.fontSize) } : {}),
      ...(value.fontWeight !== undefined ? { fontWeight: value.fontWeight } : {}),
      ...(value.letterSpacing !== undefined ? { letterSpacing: formatTokenValue('dimension', value.letterSpacing) } : {}),
      ...(value.lineHeight !== undefined ? { lineHeight: isObject(value.lineHeight) ? formatTokenValue('dimension', value.lineHeight) : value.lineHeight } : {}),
    };
  }
  if (type === 'shadow') return shadowToCss(value);
  if (type === 'border' && isObject(value)) {
    return `${measurementToCss(value.width)} ${formatTokenValue('strokeStyle', value.style)} ${colorToCss(value.color)}`;
  }
  return value;
}

export function isDtcgAlias(value) {
  return isAlias(value);
}

function walkTokenTree(node, path, inheritedType, visit, errors) {
  if (!isObject(node)) {
    errors.push(`${path.join('.') || '<root>'}: group must be an object`);
    return;
  }
  const type = typeof node.$type === 'string' ? node.$type : inheritedType;
  if (Object.hasOwn(node, '$value')) {
    if (path.length === 0) errors.push('<root>: root cannot be a token');
    visit({ path: normalizedPath(path), node, type });
    for (const key of Object.keys(node)) {
      if (!key.startsWith('$')) errors.push(`${path.join('.')}: token cannot contain child group ${key}`);
    }
    return;
  }
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    walkTokenTree(child, [...path, key], type, visit, errors);
  }
}

function normalizedPath(path) {
  return path.at(-1) === '$root' ? path.slice(0, -1) : path;
}

function validateValue(type, value, tokenPath, errors) {
  const invalid = (message) => errors.push(`${tokenPath}: ${message}`);
  if (type === 'color') {
    if (!isObject(value) || typeof value.colorSpace !== 'string' || !Array.isArray(value.components) || value.components.length < 3) {
      invalid('color must be {colorSpace, components[, alpha]}');
    }
  } else if (type === 'dimension' || type === 'duration') {
    if (!isObject(value) || typeof value.value !== 'number' || typeof value.unit !== 'string') invalid(`${type} must be {value:number, unit:string}`);
  } else if (type === 'cubicBezier') {
    if (!Array.isArray(value) || value.length !== 4 || value.some((part) => typeof part !== 'number')) invalid('cubicBezier must be an array of four numbers');
  } else if (type === 'number') {
    if (typeof value !== 'number') invalid('number token must contain a number');
  } else if (type === 'boolean') {
    if (typeof value !== 'boolean') invalid('boolean token must contain a boolean');
  } else if (type === 'fontFamily') {
    if (!(typeof value === 'string' || Array.isArray(value) && value.length > 0 && value.every((part) => typeof part === 'string'))) invalid('fontFamily must be a string or non-empty string array');
  } else if (type === 'fontWeight') {
    if (!(typeof value === 'number' || typeof value === 'string')) invalid('fontWeight must be a number or string');
  } else if (type === 'typography') {
    if (!isObject(value) || value.fontFamily === undefined || value.fontSize === undefined || value.fontWeight === undefined || value.lineHeight === undefined) {
      invalid('typography must define fontFamily, fontSize, fontWeight, and lineHeight');
    }
  } else if (type === 'shadow') {
    const shadows = Array.isArray(value) ? value : [value];
    if (shadows.some((shadow) => !isObject(shadow) || shadow.color === undefined || shadow.offsetX === undefined || shadow.offsetY === undefined || shadow.blur === undefined || shadow.spread === undefined)) {
      invalid('shadow must define color, offsetX, offsetY, blur, and spread');
    }
  }
}

function colorToCss(value) {
  if (typeof value === 'string') return value;
  if (!isObject(value) || !Array.isArray(value.components)) return String(value);
  const alpha = value.alpha ?? 1;
  const components = value.components.map((component) => component === 'none' ? 0 : Number(component));
  if (value.colorSpace === 'srgb') {
    const rgb = components.slice(0, 3).map((component) => Math.max(0, Math.min(255, Math.round(component * 255))));
    if (alpha === 1) return `#${rgb.map((component) => component.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    return `rgb(${rgb.join(' ')} / ${alpha})`;
  }
  return `color(${value.colorSpace} ${components.join(' ')}${alpha === 1 ? '' : ` / ${alpha}`})`;
}

function measurementToCss(value) {
  if (isObject(value) && typeof value.value === 'number' && typeof value.unit === 'string') return `${value.value}${value.unit}`;
  return String(value);
}

function shadowToCss(value) {
  const shadows = Array.isArray(value) ? value : [value];
  return shadows.map((shadow) => {
    if (!isObject(shadow)) return String(shadow);
    return [
      shadow.inset ? 'inset' : '',
      measurementToCss(shadow.offsetX),
      measurementToCss(shadow.offsetY),
      measurementToCss(shadow.blur),
      measurementToCss(shadow.spread),
      colorToCss(shadow.color),
    ].filter(Boolean).join(' ');
  }).join(', ');
}

function setPath(target, path, value) {
  if (path.length === 0) throw new Error('DTCG $root token requires a containing group');
  let current = target;
  for (const segment of path.slice(0, -1)) {
    if (!isObject(current[segment])) current[segment] = {};
    current = current[segment];
  }
  current[path.at(-1)] = value;
}

function isAlias(value) {
  return typeof value === 'string' && /^\{[A-Za-z0-9_.-]+\}$/.test(value.trim());
}

function aliasPath(value) {
  return value.trim().slice(1, -1);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function uniqueBroken(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.at}|${item.ref}|${item.reason ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
