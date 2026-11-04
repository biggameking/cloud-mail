import crypto from 'node:crypto';

const PROMPT_LIMIT = 40_000;

export function normalizeGenerationMetadata(fields = []) {
  const safeFields = Array.isArray(fields) ? fields.filter(validField) : [];
  if (safeFields.length === 0) return emptyResult();

  const keyed = new Map();
  for (const field of safeFields) {
    const key = field.key.toLocaleLowerCase('en-US');
    if (!keyed.has(key)) keyed.set(key, []);
    keyed.get(key).push(field.value);
  }

  const comfy = parseComfyUi(keyed);
  if (comfy) return finalize(comfy, safeFields);

  const parameterCandidates = [
    ...(keyed.get('parameters') ?? []),
    ...(keyed.get('usercomment') ?? []),
    ...(keyed.get('imagedescription') ?? []),
    ...(keyed.get('comment') ?? []),
    ...(keyed.get('xmp') ?? []),
  ];
  for (const value of parameterCandidates) {
    if (/(?:^|\n)Steps:\s*\d+/m.test(value) || /Negative prompt:/i.test(value)) {
      return finalize(parseA1111(value), safeFields);
    }
    const structured = parseStructuredJson(value);
    if (structured) return finalize(structured, safeFields);
  }

  for (const key of ['prompt', 'description', 'comment']) {
    const value = keyed.get(key)?.find(Boolean);
    if (value) return finalize({
      status: 'found', tool: 'generic', positivePrompt: value,
      negativePrompt: '', parameters: {},
    }, safeFields);
  }
  return finalize({ status: 'unparsed', tool: 'unknown', positivePrompt: '', negativePrompt: '', parameters: {} }, safeFields);
}

function parseA1111(raw) {
  const normalized = String(raw).replace(/\r\n?/g, '\n').trim();
  const settingsMatch = /(?:^|\n)Steps:\s*\d+[\s\S]*$/m.exec(normalized);
  const settings = settingsMatch?.[0]?.replace(/^\n/, '') ?? '';
  const promptPart = settingsMatch ? normalized.slice(0, settingsMatch.index).trim() : normalized;
  const negativeMatch = /(?:^|\n)Negative prompt:\s*/i.exec(promptPart);
  const positivePrompt = negativeMatch ? promptPart.slice(0, negativeMatch.index).trim() : promptPart;
  const negativePrompt = negativeMatch ? promptPart.slice(negativeMatch.index + negativeMatch[0].length).trim() : '';
  const values = parseSettingLine(settings);
  const size = /^([0-9]+)x([0-9]+)$/.exec(values.get('Size') ?? '');
  return {
    status: 'found', tool: 'automatic1111', positivePrompt, negativePrompt,
    parameters: compact({
      model: values.get('Model') ?? values.get('Model hash'),
      sampler: values.get('Sampler'), seed: numericOrString(values.get('Seed')),
      steps: numericOrString(values.get('Steps')), cfgScale: numericOrString(values.get('CFG scale')),
      width: size ? Number(size[1]) : undefined, height: size ? Number(size[2]) : undefined,
      scheduler: values.get('Schedule type') ?? values.get('Scheduler'), denoise: numericOrString(values.get('Denoising strength')),
    }),
  };
}

function parseSettingLine(settings) {
  const map = new Map();
  for (const match of String(settings).matchAll(/(?:^|,\s*)([^:,\n]+):\s*([^,\n]+)/g)) {
    if (!map.has(match[1].trim())) map.set(match[1].trim(), match[2].trim());
  }
  return map;
}

function parseComfyUi(keyed) {
  const raw = keyed.get('prompt')?.[0];
  if (!raw) return null;
  const graph = parseJson(raw);
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) return null;
  const nodes = Object.entries(graph).filter(([, node]) => node && typeof node === 'object' && node.class_type);
  if (nodes.length === 0) return null;
  nodes.sort(([left], [right]) => left.localeCompare(right, 'en', { numeric: true }));
  const nodeMap = new Map(nodes);
  const samplerEntry = [...nodes].reverse().find(([, node]) => /KSampler/i.test(node.class_type));
  const sampler = samplerEntry?.[1]?.inputs ?? {};
  const positivePrompt = resolveComfyText(nodeMap, sampler.positive);
  const negativePrompt = resolveComfyText(nodeMap, sampler.negative);
  const checkpoint = nodes.find(([, node]) => /CheckpointLoader/i.test(node.class_type))?.[1]?.inputs ?? {};
  return {
    status: 'found', tool: 'comfyui', positivePrompt, negativePrompt,
    parameters: compact({
      model: checkpoint.ckpt_name,
      sampler: sampler.sampler_name,
      seed: numericOrString(sampler.seed ?? sampler.noise_seed),
      steps: numericOrString(sampler.steps), cfgScale: numericOrString(sampler.cfg),
      scheduler: sampler.scheduler, denoise: numericOrString(sampler.denoise),
    }),
  };
}

function resolveComfyText(nodes, reference, visited = new Set()) {
  if (typeof reference === 'string') return reference;
  if (!Array.isArray(reference) || reference.length === 0) return '';
  const id = String(reference[0]);
  if (visited.has(id)) return '';
  visited.add(id);
  const node = nodes.get(id);
  if (!node) return '';
  const inputs = node.inputs ?? {};
  if (typeof inputs.text === 'string') return inputs.text;
  const candidates = Object.values(inputs).map((value) => resolveComfyText(nodes, value, visited)).filter(Boolean);
  return candidates.join(', ');
}

function parseStructuredJson(value) {
  const parsed = parseJson(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const positivePrompt = firstString(parsed.prompt, parsed.positive, parsed.positive_prompt, parsed.description);
  const negativePrompt = firstString(parsed.negative_prompt, parsed.negative, parsed.uc);
  if (!positivePrompt && !negativePrompt) return null;
  const tool = parsed.tool ? String(parsed.tool).toLocaleLowerCase('en-US')
    : ('styles' in parsed || 'performance' in parsed) ? 'fooocus'
      : ('uc' in parsed || 'sampler' in parsed) ? 'novelai' : 'generic-json';
  const size = /^([0-9]+)x([0-9]+)$/.exec(firstString(parsed.size, parsed.resolution));
  return {
    status: 'found', tool, positivePrompt, negativePrompt,
    parameters: compact({
      model: firstString(parsed.model, parsed.base_model, parsed.ckpt_name),
      sampler: firstString(parsed.sampler, parsed.sampler_name),
      seed: numericOrString(parsed.seed), steps: numericOrString(parsed.steps),
      cfgScale: numericOrString(parsed.cfg ?? parsed.cfg_scale ?? parsed.scale),
      width: numberOrUndefined(parsed.width) ?? (size ? Number(size[1]) : undefined),
      height: numberOrUndefined(parsed.height) ?? (size ? Number(size[2]) : undefined),
      scheduler: firstString(parsed.scheduler), denoise: numericOrString(parsed.denoise ?? parsed.denoising_strength),
    }),
  };
}

function finalize(result, fields) {
  const positivePrompt = limit(result.positivePrompt);
  const negativePrompt = limit(result.negativePrompt);
  const digestInput = fields.map((field) => `${field.key}\0${field.value}`).sort().join('\n');
  return {
    schemaVersion: 1,
    status: result.status,
    tool: String(result.tool ?? '').slice(0, 64),
    positivePrompt,
    negativePrompt,
    parameters: boundParameters(result.parameters ?? {}),
    sourceFields: [...new Set(fields.map((field) => field.key))].sort(),
    rawMetadataSha256: crypto.createHash('sha256').update(digestInput).digest('hex'),
    publicationPolicy: 'review-only-until-rights-and-privacy-clearance',
  };
}

function emptyResult() {
  return {
    schemaVersion: 1, status: 'none', tool: '', positivePrompt: '', negativePrompt: '', parameters: {},
    sourceFields: [], rawMetadataSha256: '', publicationPolicy: 'not-applicable',
  };
}

function parseJson(value) {
  try { return JSON.parse(String(value)); } catch { return null; }
}

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim() ?? '';
}

function validField(field) {
  return field && typeof field.key === 'string' && typeof field.value === 'string' && field.key && field.value;
}

function limit(value) {
  return String(value ?? '').trim().slice(0, PROMPT_LIMIT);
}

function numericOrString(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : String(value);
}

function numberOrUndefined(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function compact(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== ''));
}

function boundParameters(value) {
  return Object.fromEntries(Object.entries(compact(value)).map(([key, entry]) => [
    key,
    typeof entry === 'string' ? entry.slice(0, 1024) : entry,
  ]));
}
