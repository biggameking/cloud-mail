import { evaluateSafeguardFindings } from '../../hooks/safeguard-findings.mjs';
import { runSafeguardCli as runCoreSafeguardCli } from './safeguard-command-core.mjs';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function parseFindingArgs(argv) {
  const result = {
    stage: 'implementation',
    revisionRef: '',
    targetRef: '',
    now: Date.now(),
  };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--stage') result.stage = argv[++index];
    else if (token === '--revision') result.revisionRef = argv[++index];
    else if (token === '--target') result.targetRef = argv[++index];
    else if (token === '--now') {
      const parsed = Date.parse(argv[++index]);
      if (!Number.isFinite(parsed)) throw new Error('gate-findings --now must be an ISO timestamp');
      result.now = parsed;
    } else if (token !== '--json') {
      throw new Error('unknown gate-findings argument');
    }
  }
  return result;
}

export async function runSafeguardCli(argv, io = {}) {
  if (argv[0] !== 'gate-findings') return runCoreSafeguardCli(argv, io);
  const output = io.stdout || ((value) => process.stdout.write(value));
  let payload;
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    throw new Error('gate-findings requires one valid JSON object on stdin');
  }
  const options = parseFindingArgs(argv);
  const result = evaluateSafeguardFindings({
    stage: options.stage,
    revisionRef: options.revisionRef,
    targetRef: options.targetRef,
    now: options.now,
    findings: Array.isArray(payload.findings) ? payload.findings : [],
    suppressions: Array.isArray(payload.suppressions) ? payload.suppressions : [],
  });
  output(`${JSON.stringify(result, null, 2)}\n`);
  return { exitCode: result.status === 'blocked' ? 78 : 0 };
}
