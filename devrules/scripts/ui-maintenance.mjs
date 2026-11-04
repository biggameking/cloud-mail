#!/usr/bin/env node
import { runUiCli } from './devrules-lib/ui-command.mjs';

await runUiCli(process.argv.slice(2));
