import fs from 'node:fs';
import path from 'node:path';

import { globToRegExp } from './cursor-routing-core.mjs';
import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';

function readJsonRaw(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function moduleRegistryPaths(filePath) {
  if (path.basename(filePath) !== 'hooks.local.json') return [];
  const directory = path.dirname(filePath);
  let names = [];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return [];
  }
  return names
    .filter((name) => name === 'hooks.module.json'
      || /^hooks\.[a-z0-9.-]+\.module\.json$/i.test(name))
    .sort((left, right) => {
      if (left === 'hooks.module.json') return -1;
      if (right === 'hooks.module.json') return 1;
      return left.localeCompare(right);
    })
    .map((name) => path.join(directory, name));
}

function mergeModuleAndLocalRegistries(moduleRegistries, localRegistry) {
  const modules = moduleRegistries.filter(Boolean);
  const moduleHooks = modules.flatMap((registry) => (
    Array.isArray(registry?.hooks) ? registry.hooks : []
  ));
  const localHooks = Array.isArray(localRegistry?.hooks) ? localRegistry.hooks : [];
  if (!moduleHooks.length) return localRegistry;
  if (!localHooks.length && modules.length === 1) return modules[0];
  const merged = new Map();
  for (const hook of [...moduleHooks, ...localHooks]) {
    if (!hook?.id) continue;
    merged.set(hook.id, hook);
  }
  return {
    schemaVersion: Math.max(
      ...modules.map((registry) => Number(registry?.schemaVersion || 0)),
      Number(localRegistry?.schemaVersion || 0),
      3,
    ),
    description: 'Merged template module-route fragments and project-local route overrides.',
    hooks: [...merged.values()],
  };
}

export function readJson(filePath) {
  const value = readJsonRaw(filePath);
  const modulePaths = moduleRegistryPaths(filePath);
  if (!modulePaths.length) return value;
  return mergeModuleAndLocalRegistries(modulePaths.map(readJsonRaw), value);
}

function rawFileBytes(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

export function fileBytes(filePath) {
  return rawFileBytes(filePath)
    + moduleRegistryPaths(filePath).reduce((total, modulePath) => total + rawFileBytes(modulePath), 0);
}

// Protected obligations: never disabled by optional facts and never evicted by
// the route budget.
export function isProtectedRoute(node) {
  return ['core_invariant', 'explicit_protected'].includes(node?.invocation_policy);
}

// Only declared optional-route facts can disable a route. Protected obligations
// cannot be switched off through a project module setting, including local overlays.
export function routeDisabledByFacts(node, facts = {}) {
  if (isProtectedRoute(node)) return false;
  return (Array.isArray(node?.disabledByFacts) ? node.disabledByFacts : [])
    .some((key) => Object.hasOwn(facts, key)
      && [false, 'false', 'disabled'].includes(facts[key]));
}

function regexHit(pattern, value) {
  try {
    return new RegExp(pattern, 'i').test(value);
  } catch {
    return false;
  }
}

function globHit(pattern, value) {
  try {
    return globToRegExp(pattern).test(value);
  } catch {
    return false;
  }
}

// Remove only explicit prohibitions from edit-intent matching. Other routes still
// see the original request, and positive clauses after a contrast remain visible.
export function actionableEditPrompt(prompt) {
  return String(prompt || '')
    .replace(/\b(?:do not|don't|never)\s+(?:log\s+in|interact|publish|edit|modify|change|create|delete|remove|write|implement|update)\b[\s\S]*?(?=[.!?](?:\s|$)|[;\n]|\b(?:but|however|instead)\b|$)/gi, ' ');
}

export function matchSignals(signals, context) {
  const hits = [];
  const scopedPrompt = context.scopedPrompt ?? scopeRoutingPrompt(context.prompt).activePrompt;
  const prompt = signals?.id === 'before-edit-route'
    ? scopeRoutingPrompt(actionableEditPrompt(context.prompt)).activePrompt : scopedPrompt;
  const promptAllowed = !(signals?.excludedOutcomeModes || []).includes(context.outcomeMode?.mode);
  // Preserve the original pattern's exclusion guards as well as current scope.
  if (promptAllowed && prompt && (signals?.promptPatterns || []).some((pattern) => regexHit(pattern, context.prompt) && regexHit(pattern, prompt))) {
    hits.push('prompt');
  }
  const outcome = signals?.outcomeSignals;
  const outcomeAllowed = promptAllowed && outcome?.modes?.includes(context.outcomeMode?.mode)
    && !(outcome.excludePromptPatterns || []).some((pattern) => regexHit(pattern, prompt));
  if (outcomeAllowed && (outcome.promptPatterns || []).some((pattern) => regexHit(pattern, prompt))) hits.push('outcome');
  // A phase the outcome classifier already required (e.g. diagnose for a
  // concrete product issue) selects its owner without a second vocabulary.
  if (outcomeAllowed && (outcome.phases || [])
    .some((phase) => (context.outcomeMode?.requiredPhases || []).includes(phase))) hits.push('outcome-phase');
  const matchedPath = context.relPaths.find((candidate) =>
    (signals?.pathPatterns || []).some((pattern) => globHit(pattern, candidate)));
  // A referenced file is context, not execution authority in an excluded
  // outcome mode. Actual command/event signals still retain their guards.
  if (promptAllowed && matchedPath) hits.push(`path:${matchedPath}`);
  if (context.command && (signals?.commandPatterns || []).some((pattern) => regexHit(pattern, context.command))) {
    hits.push('command');
  }
  return hits;
}
