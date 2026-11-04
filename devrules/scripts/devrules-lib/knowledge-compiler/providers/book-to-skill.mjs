import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cleanupBookToSkillWorkdir,
  planBookToSkillInvocation,
  runBookToSkillExtraction,
} from '../../../../integrations/book-to-skill/adapter.mjs';
import { assertExtractionRecord } from '../contract.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../');

async function readJson(relativePath) {
  return JSON.parse(await fs.readFile(path.join(repositoryRoot, relativePath), 'utf8'));
}

export async function loadBookToSkillProviderContract() {
  const [provider, lock] = await Promise.all([
    readJson('integrations/book-to-skill/provider.json'),
    readJson('integrations/book-to-skill/lock.json'),
  ]);
  return Object.freeze({ provider, lock });
}

export async function planBookToSkillExtraction(request) {
  const contract = await loadBookToSkillProviderContract();
  return planBookToSkillInvocation(request, contract);
}

export async function executeBookToSkillExtraction({ plan, execute }) {
  return runBookToSkillExtraction({
    plan,
    execute,
    assertExtractionRecord,
  });
}

export { cleanupBookToSkillWorkdir };
