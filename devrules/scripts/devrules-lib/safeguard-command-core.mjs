import { spawn } from 'node:child_process';

import {
  evaluateSafeguardAction,
  inspectSafeguardOutput,
  safeguardEnvironmentPresence,
  safeguardReceiptIsContentFree,
  safeguardStatus,
} from '../../hooks/safeguard-core.mjs';
import {
  planSafeguardAdapters,
  safeguardAdapterCoverage,
} from '../../hooks/safeguard-adapters.mjs';
import {
  safeguardHostCoverage,
  safeguardHostMatrix,
} from '../../hooks/safeguard-host-capabilities.mjs';
import {
  safeguardPathStatus,
  safeguardSafeSearch,
} from '../../hooks/safeguard-safe-io.mjs';
import {
  deriveSafeguardStage,
} from '../../hooks/safeguard-stage.mjs';

const MAX_CONTROLLED_OUTPUT_BYTES = 1_000_000;

function numberArg(value, label) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${label} requires a positive integer`);
  return parsed;
}

function parseArgs(argv) {
  const args = {
    command: argv[0] && !['--help', '-h'].includes(argv[0]) ? argv[0] : 'status',
    host: 'generic',
    stage: '',
    event: 'before-tool',
    roots: [],
    paths: [],
    surfaces: [],
    domains: [],
    availableAdapters: [],
    caseSensitive: true,
    materialArtifact: false,
    signedRelease: false,
    strict: false,
    json: false,
    help: ['--help', '-h'].includes(argv[0]),
    commandArgs: [],
  };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--' && args.command === 'run') {
      args.commandArgs = argv.slice(index + 1);
      break;
    }
    if (token === '--host') args.host = argv[++index];
    else if (token === '--stage') args.stage = argv[++index];
    else if (token === '--event') args.event = argv[++index];
    else if (token === '--name') args.name = argv[++index];
    else if (token === '--repo') args.repo = argv[++index];
    else if (token === '--path') args.paths.push(argv[++index]);
    else if (token === '--literal') args.literal = argv[++index];
    else if (token === '--root') args.roots.push(argv[++index]);
    else if (token === '--surface') args.surfaces.push(argv[++index]);
    else if (token === '--domain') args.domains.push(argv[++index]);
    else if (token === '--available-adapter') args.availableAdapters.push(argv[++index]);
    else if (token === '--max-files') args.maxFiles = numberArg(argv[++index], '--max-files');
    else if (token === '--max-file-bytes') args.maxFileBytes = numberArg(argv[++index], '--max-file-bytes');
    else if (token === '--max-matches') args.maxMatches = numberArg(argv[++index], '--max-matches');
    else if (token === '--case-insensitive') args.caseSensitive = false;
    else if (token === '--material-artifact') args.materialArtifact = true;
    else if (token === '--signed-release') args.signedRelease = true;
    else if (token === '--strict') args.strict = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error('unknown safeguard argument');
  }
  return args;
}

function usage() {
  return `devrules safeguard

Usage:
  devrules safeguard status [--host <host>] [--json]
  devrules safeguard coverage [--host <host>] [--strict] [--json]
  devrules safeguard env-present --name <VARIABLE_NAME> [--json]
  devrules safeguard path-status --path <repo-relative-path> [--repo <root>] [--json]
  devrules safeguard safe-search --literal <non-secret-literal> [--repo <root>] [--root <dir> ...] [--case-insensitive] [--json]
  devrules safeguard plan-stage [--stage <stage>] [--path <path> ...] [--surface <surface> ...] [--domain <domain> ...] [--available-adapter <id> ...] [--material-artifact] [--signed-release] [--json]
  printf '<action-json>' | devrules safeguard evaluate [--host <host>] [--stage <stage>] [--event <event>] [--json]
  <command-producing-output> | devrules safeguard inspect-output [--host <host>] [--stage <stage>] [--json]
  devrules safeguard run [--host <host>] [--stage <stage>] -- <command> [args ...]

The CLI returns no environment values or inspected output. path-status returns
metadata without the path. safe-search excludes secret-bearing paths, symlinks,
dependency/build trees, binary/large files, and matching line content; use it
for non-secret code/configuration literals, never for credential values.`;
}

async function runControlledCommand(commandArgs, options = {}) {
  if (!commandArgs.length) throw new Error('run requires -- <command> [args ...]');
  const actionEvaluation = evaluateSafeguardAction({
    kind: 'shell-command',
    effectClass: 'execute',
    authorityBoundary: 'routine',
    recoverability: 'command-defined',
    pathScope: 'working-directory',
    paths: commandArgs.slice(1),
    command: commandArgs.join(' '),
  }, {
    host: options.host,
    stage: options.stage,
    event: 'before-tool',
  });
  if (!['allow', 'observe'].includes(actionEvaluation.decision)) {
    return { status: 'blocked-before-execution', exitCode: 78, actionEvaluation };
  }

  return new Promise((resolve, reject) => {
    const child = spawn(commandArgs[0], commandArgs.slice(1), {
      cwd: options.cwd || process.cwd(),
      env: options.env || process.env,
      shell: false,
      windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    let capturedBytes = 0;
    let exceeded = false;
    const capture = (target) => (chunk) => {
      if (exceeded) return;
      capturedBytes += chunk.length;
      if (capturedBytes > MAX_CONTROLLED_OUTPUT_BYTES) {
        exceeded = true;
        child.kill('SIGTERM');
        return;
      }
      target.push(Buffer.from(chunk));
    };
    child.stdout.on('data', capture(stdout));
    child.stderr.on('data', capture(stderr));
    child.once('error', reject);
    child.once('close', (code, signal) => {
      const stdoutBuffer = Buffer.concat(stdout);
      const stderrBuffer = Buffer.concat(stderr);
      const combined = exceeded
        ? Buffer.alloc(MAX_CONTROLLED_OUTPUT_BYTES + 1)
        : Buffer.concat([stdoutBuffer, Buffer.from('\n'), stderrBuffer]);
      const inspected = inspectSafeguardOutput(combined, {
        host: options.host,
        stage: options.stage,
        actionEvaluation,
      });
      resolve({
        status: inspected.status === 'quarantined' ? 'quarantined' : 'pass',
        exitCode: inspected.status === 'quarantined' ? 78 : (Number.isInteger(code) ? code : 1),
        signal: signal || '',
        actionEvaluation,
        inspected,
        stdout: inspected.status === 'pass' ? stdoutBuffer : Buffer.alloc(0),
        stderr: inspected.status === 'pass' ? stderrBuffer : Buffer.alloc(0),
      });
    });
  });
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function writeResult(io, value, pretty = true) {
  io.stdout(`${JSON.stringify(value, null, pretty ? 2 : 0)}\n`);
}

function safeEvaluationResult(evaluation) {
  return {
    schemaVersion: 1,
    status: evaluation.status,
    risk: evaluation.risk,
    decision: evaluation.decision,
    nonDelegable: evaluation.nonDelegable,
    failClosedRequired: evaluation.failClosedRequired,
    action: evaluation.action,
    receipt: evaluation.receipt,
  };
}

function coverageResult(host) {
  const adapterCoverage = safeguardAdapterCoverage();
  const hostCoverage = safeguardHostCoverage(host);
  const status = adapterCoverage.status === 'blocked' ? 'blocked'
    : hostCoverage.status === 'enforced' && adapterCoverage.status === 'covered' ? 'pass'
      : 'degraded';
  return {
    schemaVersion: 1,
    recordType: 'devrules-safeguard-coverage',
    status,
    host: hostCoverage,
    adapters: adapterCoverage,
    hostMatrix: safeguardHostMatrix(),
  };
}

export async function runSafeguardCli(argv, io = {}) {
  const output = {
    stdout: io.stdout || ((text) => process.stdout.write(text)),
    stderr: io.stderr || ((text) => process.stderr.write(text)),
  };
  const args = parseArgs(argv);
  if (args.help) {
    output.stdout(`${usage()}\n`);
    return { exitCode: 0 };
  }

  if (args.command === 'status') {
    writeResult(output, {
      ...safeguardStatus(args.host),
      hostCoverage: safeguardHostCoverage(args.host),
      adapterCoverage: safeguardAdapterCoverage(),
    });
    return { exitCode: 0 };
  }

  if (args.command === 'coverage') {
    const result = coverageResult(args.host);
    writeResult(output, result);
    return { exitCode: args.strict && result.status !== 'pass' ? 78 : 0 };
  }

  if (args.command === 'env-present') {
    if (!args.name) throw new Error('env-present requires --name <VARIABLE_NAME>');
    writeResult(output, safeguardEnvironmentPresence(args.name));
    return { exitCode: 0 };
  }

  if (args.command === 'path-status') {
    if (args.paths.length !== 1) throw new Error('path-status requires exactly one --path');
    writeResult(output, await safeguardPathStatus(args.paths[0], { repo: args.repo }));
    return { exitCode: 0 };
  }

  if (args.command === 'safe-search') {
    if (!args.literal) throw new Error('safe-search requires --literal <non-secret-literal>');
    writeResult(output, await safeguardSafeSearch(args.literal, {
      repo: args.repo,
      roots: args.roots,
      caseSensitive: args.caseSensitive,
      maxFiles: args.maxFiles,
      maxFileBytes: args.maxFileBytes,
      maxMatches: args.maxMatches,
    }));
    return { exitCode: 0 };
  }

  if (args.command === 'plan-stage') {
    const stage = deriveSafeguardStage({
      explicitStage: args.stage,
      event: args.event,
      paths: args.paths,
      surfaces: args.surfaces,
    });
    const plan = planSafeguardAdapters({
      stage: stage.stage,
      surfaces: stage.surfaceClasses,
      domains: args.domains,
      availableAdapters: args.availableAdapters,
      materialArtifact: args.materialArtifact,
      signedRelease: args.signedRelease,
    });
    writeResult(output, { schemaVersion: 1, stage, plan });
    return { exitCode: args.strict && plan.status === 'blocked' ? 78 : 0 };
  }

  if (args.command === 'evaluate') {
    const raw = await readStdin();
    let parsed;
    try {
      parsed = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      throw new Error('evaluate requires one valid JSON action on stdin');
    }
    const action = parsed?.action && typeof parsed.action === 'object' ? parsed.action : parsed;
    const stage = deriveSafeguardStage({
      explicitStage: args.stage,
      event: args.event,
      action,
      paths: action.paths,
      command: action.command,
    });
    const evaluation = evaluateSafeguardAction(action, {
      host: args.host,
      stage: stage.stage,
      event: args.event,
    });
    const safe = { ...safeEvaluationResult(evaluation), stage };
    if (!safeguardReceiptIsContentFree(safe.receipt)) {
      throw new Error('Safeguard refused a receipt that violated the content-free contract');
    }
    writeResult(output, safe);
    return { exitCode: evaluation.decision === 'block' ? 78 : 0 };
  }

  if (args.command === 'inspect-output') {
    const raw = await readStdin();
    const inspected = inspectSafeguardOutput(raw, {
      host: args.host,
      stage: args.stage || 'implementation',
    });
    const safe = {
      schemaVersion: 1,
      status: inspected.status,
      decision: inspected.decision,
      hostRewriteRequired: inspected.hostRewriteRequired,
      receipt: inspected.receipt,
    };
    if (!safeguardReceiptIsContentFree(safe.receipt)) {
      throw new Error('Safeguard refused a receipt that violated the content-free contract');
    }
    writeResult(output, safe);
    return { exitCode: inspected.status === 'quarantined' ? 78 : 0 };
  }

  if (args.command === 'run') {
    const result = await runControlledCommand(args.commandArgs, {
      host: args.host,
      stage: args.stage || 'implementation',
      cwd: io.cwd,
      env: io.env,
    });
    if (result.status === 'pass') {
      output.stdout(result.stdout);
      output.stderr(result.stderr);
      return { exitCode: result.exitCode, status: result.status, receipt: result.inspected.receipt };
    }
    const receipt = result.status === 'blocked-before-execution'
      ? result.actionEvaluation.receipt
      : result.inspected.receipt;
    if (!safeguardReceiptIsContentFree(receipt)) {
      throw new Error('Safeguard refused a receipt that violated the content-free contract');
    }
    output.stderr(`${JSON.stringify({
      schemaVersion: 1,
      status: result.status,
      receipt,
    })}\n`);
    return { exitCode: 78, status: result.status, receipt };
  }

  throw new Error('unknown safeguard command');
}
