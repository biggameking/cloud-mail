#!/usr/bin/env node

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PROVIDER = 'google-vertex';
const ALLOWED_ENV = new Set(['GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION']);
const SECRET_FIELDS = new Set([
  'key',
  'token',
  'access',
  'refresh',
  'accessToken',
  'refreshToken',
  'credentials',
  'serviceAccount',
  'serviceAccountKey',
]);

class ConfigError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expandPath(value) {
  if (value === '~') return os.homedir();
  if (value.startsWith(`~${path.sep}`)) return path.join(os.homedir(), value.slice(2));
  return path.resolve(value);
}

function defaultAuthPath() {
  const agentDir = process.env.PI_CODING_AGENT_DIR?.trim();
  return agentDir
    ? path.join(expandPath(agentDir), 'auth.json')
    : path.join(os.homedir(), '.pi', 'agent', 'auth.json');
}

function parseArgs(argv) {
  const options = {
    apply: false,
    json: false,
    authFile: defaultAuthPath(),
    project: '',
    location: '',
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') options.apply = false;
    else if (arg === '--json') options.json = true;
    else if (arg === '--project') options.project = argv[++index] || '';
    else if (arg === '--location') options.location = argv[++index] || '';
    else if (arg === '--auth-file') options.authFile = expandPath(argv[++index] || '');
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new ConfigError('unknown-argument', `unknown argument: ${arg}`);
  }

  return options;
}

function validateValue(name, value, maxLength) {
  if (!value || value.length > maxLength || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new ConfigError(`invalid-${name}`, `${name} must be a non-empty value without control characters`);
  }
  return value;
}

async function readAuthFile(authFile) {
  let stat;
  try {
    stat = await fs.lstat(authFile);
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, data: {} };
    throw new ConfigError('auth-file-unreadable', 'Pi auth file cannot be inspected');
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new ConfigError('auth-file-not-regular', 'Pi auth path must be a regular file, not a symlink or directory');
  }

  let raw;
  try {
    raw = await fs.readFile(authFile, 'utf8');
  } catch {
    throw new ConfigError('auth-file-unreadable', 'Pi auth file cannot be read');
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError('auth-file-invalid-json', 'Pi auth file is not valid JSON');
  }

  if (!isRecord(data)) {
    throw new ConfigError('auth-file-invalid-shape', 'Pi auth file must contain a JSON object');
  }

  return { exists: true, data };
}

function prepareAuthData(data, project, location) {
  const next = { ...data };
  const existing = next[PROVIDER];

  if (existing !== undefined) {
    if (!isRecord(existing)) {
      throw new ConfigError('provider-entry-invalid', 'existing google-vertex auth entry is not an object');
    }

    const unexpectedFields = Object.keys(existing).filter((field) => (
      field !== 'type' && field !== 'env'
    ));
    if (unexpectedFields.some((field) => SECRET_FIELDS.has(field))) {
      throw new ConfigError('provider-secret-present', 'existing google-vertex auth entry contains credential material; refusing to overwrite it');
    }
    if (unexpectedFields.length > 0) {
      throw new ConfigError('provider-entry-unsupported', 'existing google-vertex auth entry has unsupported fields; refusing to overwrite it');
    }
    if (existing.type !== undefined && existing.type !== 'api_key') {
      throw new ConfigError('provider-entry-unsupported', 'existing google-vertex auth entry is not an api_key entry');
    }
    if (existing.env !== undefined) {
      if (!isRecord(existing.env)) {
        throw new ConfigError('provider-env-invalid', 'existing google-vertex env entry is not an object');
      }
      const unexpectedEnv = Object.keys(existing.env).filter((field) => !ALLOWED_ENV.has(field));
      if (unexpectedEnv.length > 0) {
        throw new ConfigError('provider-env-unsupported', 'existing google-vertex env entry contains values outside the ADC configuration surface');
      }
    }
  }

  next[PROVIDER] = {
    type: 'api_key',
    env: {
      GOOGLE_CLOUD_PROJECT: project,
      GOOGLE_CLOUD_LOCATION: location,
    },
  };
  return next;
}

async function writeAuthFile(authFile, data) {
  const parent = path.dirname(authFile);
  await fs.mkdir(parent, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') await fs.chmod(parent, 0o700);

  const temporary = path.join(
    parent,
    `.auth.json.devrules-${process.pid}-${Date.now()}`,
  );
  try {
    await fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
    if (process.platform !== 'win32') await fs.chmod(temporary, 0o600);
    await fs.rename(temporary, authFile);
    if (process.platform !== 'win32') await fs.chmod(authFile, 0o600);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw new ConfigError('auth-file-write-failed', 'Pi auth file could not be updated atomically');
  }
}

function resultFor(options, state) {
  return {
    schemaVersion: 1,
    status: state,
    provider: PROVIDER,
    authFile: options.authFile,
    projectId: options.project,
    location: options.location,
    credentialAuthority: 'gcloud-adc',
    secretMaterialWritten: false,
    note: 'Only non-secret Vertex project and location values are stored in Pi auth.json.',
  };
}

function printResult(options, result) {
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (result.status === 'applied') {
    process.stdout.write(`Pi google-vertex configuration applied: ${result.projectId}/${result.location}\n`);
  } else if (result.status === 'planned') {
    process.stdout.write(`Pi google-vertex configuration planned: ${result.projectId}/${result.location}\n`);
  } else {
    process.stderr.write(`Pi google-vertex configuration blocked: ${result.errorCode}\n`);
  }
}

function printHelp() {
  process.stdout.write([
    'Configure Pi google-vertex to use the native gcloud ADC profile.',
    '',
    'Usage:',
    '  node google-cloud-vertex-pi-configure.mjs --project <id> --location <region> [--dry-run|--apply] [--json]',
    '',
    'Options:',
    '  --auth-file <path>  Override Pi auth.json (default: $PI_CODING_AGENT_DIR/auth.json or ~/.pi/agent/auth.json)',
    '  --dry-run           Preview the non-secret auth.json change (default)',
    '  --apply             Atomically apply the change',
    '  --json              Emit a machine-readable, secret-free result',
  ].join('\n'));
}

export async function configurePiVertex(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
    if (options.help) {
      printHelp();
      return { schemaVersion: 1, status: 'help' };
    }
    options.project = validateValue('project', options.project, 128);
    options.location = validateValue('location', options.location, 64);
    options.authFile = expandPath(options.authFile);

    const current = await readAuthFile(options.authFile);
    const next = prepareAuthData(current.data, options.project, options.location);
    if (options.apply) await writeAuthFile(options.authFile, next);

    const result = resultFor(options, options.apply ? 'applied' : 'planned');
    printResult(options, result);
    return result;
  } catch (error) {
    const result = {
      schemaVersion: 1,
      status: 'blocked',
      errorCode: error instanceof ConfigError ? error.code : 'unexpected-error',
      message: error instanceof ConfigError ? error.message : 'unexpected configuration failure',
      secretMaterialWritten: false,
    };
    if (options?.json) process.stdout.write(`${JSON.stringify(result)}\n`);
    else process.stderr.write(`Pi google-vertex configuration blocked: ${result.errorCode}\n`);
    process.exitCode = 1;
    return result;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await configurePiVertex();
}
