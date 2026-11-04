// TypeSafe System One ("Jev") decision client. The key is read by reference from
// the environment or a device-local file and never enters results or logs.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { fail } from './contract.mjs';

export const JEV_ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
export const JEV_DEFAULT_MODEL = 'jev-latest';
// Existing device-local key location already used by the Jev evaluation owner.
const DEVICE_KEY_FILE = path.join('.config', 'devrules', 'model-evaluation', 'typesafe-api-key');
const TRANSIENT_STATUSES = new Set([429, 503, 529]);

async function readKeyFile(file) {
  const key = (await fs.readFile(file, 'utf8').catch(() => '')).trim();
  return key || null;
}

export async function resolveJevCredential(env = process.env) {
  if (env.TYPESAFE_API_KEY) return { key: env.TYPESAFE_API_KEY.trim(), source: 'env:TYPESAFE_API_KEY' };
  if (env.TYPESAFE_API_KEY_FILE) {
    const key = await readKeyFile(env.TYPESAFE_API_KEY_FILE);
    return key ? { key, source: 'env:TYPESAFE_API_KEY_FILE' } : null;
  }
  const key = await readKeyFile(path.join(env.HOME || os.homedir(), DEVICE_KEY_FILE));
  return key ? { key, source: 'device-key-file' } : null;
}

export async function jevStatus(env = process.env) {
  const credential = await resolveJevCredential(env);
  return { configured: Boolean(credential), source: credential?.source || null, model: env.DEVRULES_JEV_MODEL || JEV_DEFAULT_MODEL };
}

export function validateChoice(answer, ids) {
  const keys = Object.keys(ids);
  const probabilities = answer?.probabilities;
  const valid = answer && typeof answer === 'object' && keys.includes(answer.choice)
    && probabilities && typeof probabilities === 'object'
    && keys.every((key) => Number.isFinite(probabilities[key]) && probabilities[key] >= 0 && probabilities[key] <= 1)
    && Object.keys(probabilities).length === keys.length
    && Math.abs(Object.values(probabilities).reduce((sum, value) => sum + value, 0) - 1) < 0.02;
  if (!valid) fail('invalid-model-answer', 'Jev returned an invalid choice; no action executed');
  return { choice: answer.choice, probability: probabilities[answer.choice], probabilities };
}

export function createJevDecider({ env = process.env, fetchImpl = fetch, model } = {}) {
  let credentialPromise;
  return async function decide(state, questions, { signal } = {}) {
    credentialPromise ||= resolveJevCredential(env);
    const credential = await credentialPromise;
    if (!credential) fail('jev-not-configured', 'Jev is not configured; set TYPESAFE_API_KEY or TYPESAFE_API_KEY_FILE');
    const body = JSON.stringify({ model: model || env.DEVRULES_JEV_MODEL || JEV_DEFAULT_MODEL, state, questions });
    const started = performance.now();
    for (let attempt = 0; ; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(JEV_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${credential.key}` },
          body,
          signal: signal || AbortSignal.timeout(25_000),
        });
      } catch {
        fail('jev-unreachable', 'Jev connection failed; no action executed');
      }
      if (TRANSIENT_STATUSES.has(response.status) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
        continue;
      }
      if (!response.ok) fail('jev-http', `Jev returned HTTP ${response.status}; no action executed`);
      const result = await response.json();
      if (typeof result.model !== 'string' || !/^jev-[A-Za-z0-9_.-]+$/.test(result.model)) fail('invalid-model-answer', 'Jev response has no model identity');
      if (!result.answers || Object.keys(questions).some((key) => !(key in result.answers))) fail('invalid-model-answer', 'Jev response is missing answers');
      return { answers: result.answers, model: result.model, usage: result.usage || {}, latencyMs: Math.round(performance.now() - started) };
    }
  };
}
