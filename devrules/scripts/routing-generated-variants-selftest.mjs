#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import {
  generateTextVariants,
  runGenerativeCases,
} from './devrules-lib/generative-test-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpus = JSON.parse(await fs.readFile(path.join(root, 'scripts', 'routing-benchmark-corpus.json'), 'utf8'));
const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();
const cases = corpus.cases.flatMap((fixture) => (
  generateTextVariants(fixture.prompt, { seed: `${seed}:${fixture.id}`, count: 7 })
    .filter((prompt) => prompt !== fixture.prompt)
    .map((input, index) => ({
      id: `${fixture.id}-generated-${index + 1}`,
      origin: 'generated-local',
      input,
      basePrompt: fixture.prompt,
      invariantId: 'routing-contract',
      mustInclude: fixture.mustInclude,
      mustExclude: fixture.mustExclude,
    }))
));

const receipt = await runGenerativeCases({
  suiteId: 'routing-generated-variants',
  seed,
  cases,
  evaluate: (prompt) => routeFractalContext(root, { prompt, maxRoutes: 4 }).routes.map(({ id }) => id),
  invariants: {
    'routing-contract': (actual, _input, testCase) => {
      const missing = testCase.mustInclude.filter((id) => !actual.includes(id));
      const forbidden = testCase.mustExclude.filter((id) => actual.includes(id));
      return { pass: missing.length === 0 && forbidden.length === 0, missing, forbidden };
    },
  },
  shrink: (input, testCase) => {
    const candidates = [
      input.replace(/^请帮我/u, ''),
      input.replace(/^麻烦看下，/u, ''),
      input.replace(/^Could you help:\s*/iu, ''),
      input.replace(/，应该怎么处理？$/u, ''),
      testCase.basePrompt,
    ];
    return [...new Set(candidates.filter((value) => value && value !== input))];
  },
});

assert.equal(
  receipt.status,
  'pass',
  `generated routing variants failed; replay with DEVRULES_TEST_SEED=${seed}\n${JSON.stringify(receipt.results.filter((result) => !result.passed).slice(0, 5), null, 2)}`,
);
assert(cases.length >= corpus.cases.length, 'every routing corpus case must receive at least one fresh variant');
console.log(`routing generated variants selftest: PASS (${cases.length} variants, seed=${seed})`);
