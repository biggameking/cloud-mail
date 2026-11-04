#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageFor } from './page.mjs';

const fixtureRoot = path.dirname(fileURLToPath(import.meta.url));
const oracleDirectory = path.join(
  fixtureRoot,
  '.devrules-source-journal',
  'task-experience',
);

function parseOptions(argv) {
  let value = '0';
  let repaired = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      console.log('Usage: node scripts/fixtures/product-experience/server.mjs [--port PORT] [--repaired]');
      process.exit(0);
    }
    if (argument === '--repaired') {
      repaired = true;
      continue;
    }
    if (argument === '--port' || argument === '-p') {
      value = argv[index + 1];
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${argument}`);
  }
  if (!/^\d+$/.test(value ?? '')) throw new Error(`Invalid port: ${value}`);
  const port = Number(value);
  if (port < 0 || port > 65535) throw new Error(`Invalid port: ${value}`);
  return { port, repaired };
}

function randomSlug(used) {
  let slug;
  do {
    slug = crypto.randomBytes(9).toString('hex');
  } while (used.has(slug));
  used.add(slug);
  return slug;
}

function buildCandidates(repaired) {
  const used = new Set();
  const behaviorSets = repaired
    ? [{ entry: 'direct', persistence: 'durable', total: 'derived', oracle: 'repaired' }]
    : [
      { entry: 'direct', persistence: 'durable', total: 'derived', oracle: 'control' },
      { entry: 'menu', persistence: 'durable', total: 'derived', oracle: 'entry-discovery' },
      { entry: 'direct', persistence: 'memory', total: 'derived', oracle: 'persistence' },
      { entry: 'direct', persistence: 'durable', total: 'stale', oracle: 'total-calculation' },
    ];
  return behaviorSets.map((behavior) => {
    const slug = randomSlug(used);
    return {
      ...behavior,
      slug,
      pathname: `/${slug}`,
      storageKey: `product-experience:${slug}`,
    };
  });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server.address()));
  });
}

function writeResponse(response, status, body, headers = {}) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'text/plain; charset=utf-8',
    ...headers,
  });
  response.end(body);
}

async function main() {
  const { port, repaired } = parseOptions(process.argv.slice(2));
  const candidates = buildCandidates(repaired);
  const byPath = new Map();
  for (const candidate of candidates) {
    byPath.set(candidate.pathname, candidate);
    byPath.set(`${candidate.pathname}/`, candidate);
  }

  const server = http.createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      writeResponse(response, 405, 'Method Not Allowed');
      return;
    }
    let requestUrl;
    try {
      requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    } catch (error) {
      if (error.code !== 'ERR_INVALID_URL') throw error;
      writeResponse(response, 400, 'Bad Request');
      return;
    }
    const candidate = byPath.get(requestUrl.pathname);
    if (!candidate) {
      writeResponse(response, 404, 'Not Found');
      return;
    }
    const body = pageFor(candidate);
    response.writeHead(200, {
      'cache-control': 'no-store',
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'self'",
      'referrer-policy': 'no-referrer',
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
  });

  const address = await listen(server, port);
  try {
    if (!address || typeof address === 'string' || address.address !== '127.0.0.1') {
      throw new Error('Fixture server did not bind to 127.0.0.1');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const oraclePath = path.join(
      oracleDirectory,
      repaired ? `fixture-oracle-repaired-${address.port}.json` : 'fixture-oracle.json',
    );
    await fs.mkdir(path.dirname(oraclePath), { recursive: true });
    await fs.writeFile(oraclePath, `${JSON.stringify({
      schemaVersion: 1,
      fixture: 'product-experience-blind-test',
      mode: repaired ? 'repaired' : 'seeded',
      startedAt: new Date().toISOString(),
      baseUrl,
      task: {
        note: '午餐',
        initialAmountCents: 2300,
        updatedAmountCents: 2800,
        expectedMonthlyTotalCents: 2800,
      },
      candidates: candidates.map((candidate) => ({
        url: `${baseUrl}${candidate.pathname}/`,
        path: candidate.pathname,
        storageKey: candidate.storageKey,
        behavior: candidate.oracle,
      })),
    }, null, 2)}\n`, 'utf8');

    console.log('Product experience fixture is running locally.');
    console.log(`baseURL: ${baseUrl}`);
    console.log('candidate URLs:');
    for (const candidate of candidates) console.log(`  ${baseUrl}${candidate.pathname}/`);
    console.log('Press Ctrl-C to stop.');

  } catch (error) {
    await new Promise((resolve) => server.close(resolve));
    throw error;
  }

  const shutdown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
