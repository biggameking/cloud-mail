#!/usr/bin/env node

// Compatibility entry point. The implementation lives in focused modules under
// scripts/devrules-lib/i18n/ and is also exposed as `devrules i18n`.
import process from 'node:process';
import { runI18nCli } from './devrules-lib/i18n-command.mjs';

runI18nCli(process.argv.slice(2)).catch((error) => {
  console.error(`i18n-maintenance: ${error.message}`);
  if (process.env.DEVRULES_DEBUG) console.error(error.stack);
  process.exitCode = 1;
});
