#!/usr/bin/env node

import assert from 'node:assert/strict';
import { extractLinks } from './devrules-lib/i18n/text.mjs';

const expected = ['https://example.com/support'];
assert.deepEqual(
  extractLinks('Visit https://example.com/support.'),
  expected,
  'sentence punctuation must not become part of an extracted URL',
);
assert.deepEqual(
  extractLinks('请访问 https://example.com/support。'),
  expected,
  'non-ASCII sentence punctuation must not change the URL contract',
);
assert.deepEqual(
  extractLinks('https://example.com/support를 방문하세요.'),
  expected,
  'adjacent localized copy must not become part of an extracted URL',
);

console.log('i18n link extraction selftest: PASS');
