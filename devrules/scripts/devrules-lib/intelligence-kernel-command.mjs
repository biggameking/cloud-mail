import {
  executeIntelligenceKernel,
  intelligenceKernelUsage as foundationUsage,
  parseIntelligenceKernelArgs,
  runIntelligenceKernelCli as runFoundationCli,
} from './intelligence-kernel/command.mjs';

import { growthUsage } from './intelligence-kernel/growth-command.mjs';

export { executeIntelligenceKernel, parseIntelligenceKernelArgs };
export function intelligenceKernelUsage(command = 'devrules intelligence') {
  return foundationUsage(command).replace('All operations are read-only', 'Foundation operations are read-only') + '\n\n' + growthUsage(command) + '\n' + command + ' gate --repo <dir> --input <request.json> [--json]\n';
}

export async function runIntelligenceKernelCli(argv, options = {}) {
  const operation = argv[0] || 'assess';
  if (['--help','-h'].includes(operation)) {
    options.stdout?.(intelligenceKernelUsage(options.command));
    return { result: null, exitCode: 0 };
  }
  if (operation === 'gate') {
    const { runIntelligenceActivationCli } = await import('./intelligence-kernel/activation-command.mjs');
    return runIntelligenceActivationCli(argv, options);
  }
  if (operation.startsWith('growth-')) {
    const { runIntelligenceGrowthCli } = await import('./intelligence-kernel/growth-command.mjs');
    return runIntelligenceGrowthCli(argv, options);
  }
  return runFoundationCli(argv, options);
}
