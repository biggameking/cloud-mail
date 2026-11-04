import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);
export const DSH_BUNDLE_NAME = '@devrules/dsh-bundle';

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function boundedDetail(error) {
  const value = [error?.stderr, error?.stdout, error instanceof Error ? error.message : String(error)]
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .join(' | ');
  return value.replace(/\s+/gu, ' ').trim().slice(0, 800);
}

async function run(command, args, environment, timeoutMs) {
  const extension = path.extname(String(command)).toLowerCase();
  let invocation;
  if (process.platform === 'win32' && extension === '.mjs') {
    invocation = { command: process.execPath, args: [command, ...args], windowsVerbatimArguments: false };
  } else if (process.platform === 'win32' && ['.cmd', '.bat'].includes(extension)) {
    // Node's execFile cannot launch batch shims directly on Windows. Use the
    // native command interpreter and preserve each bounded argument.
    const commandLine = [command, ...args]
      .map((value) => `"${String(value).replaceAll('"', '""')}"`)
      .join(' ');
    invocation = {
      command: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', `"${commandLine}"`],
      windowsVerbatimArguments: true,
    };
  } else {
    invocation = { command, args, windowsVerbatimArguments: false };
  }
  return execFileAsync(invocation.command, invocation.args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    env: environment,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    windowsVerbatimArguments: invocation.windowsVerbatimArguments,
  });
}

async function profileActivation(home, profile) {
  const filePath = path.join(home, 'profiles', profile, 'package.json');
  let manifest;
  try {
    manifest = await readJson(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return { active: false, detail: `${profile} profile manifest is missing` };
    throw error;
  }
  const dependency = manifest.dependencies?.[DSH_BUNDLE_NAME];
  const bundles = manifest.dsh?.profile?.bundles;
  const listed = Array.isArray(bundles) && bundles.includes(DSH_BUNDLE_NAME);
  return {
    active: Boolean(dependency) && listed,
    detail: Boolean(dependency) === listed
      ? `${profile} dependency and bundle layer ${listed ? 'are registered' : 'are absent'}`
      : `${profile} has partial devrules activation`,
  };
}

async function moduleFrom(root, packageName) {
  const packageRoot = path.join(root, ...packageName.split('/'));
  const manifest = await readJson(path.join(packageRoot, 'package.json'));
  return import(pathToFileURL(path.join(packageRoot, manifest.main)).href);
}

async function resolveModulesRoot(home, profile) {
  const candidates = [
    path.join(home, 'profiles', profile, 'node_modules'),
    path.join(home, 'profiles', 'node_modules'),
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(path.join(candidate, '@deepseek-ai', 'cordis', 'package.json'));
      return candidate;
    } catch {}
  }
  throw new Error(`DSH profile dependencies are unavailable for ${profile}`);
}

async function probeServiceComposition(home, profile, bundlePath, requiredModules) {
  const modulesRoot = await resolveModulesRoot(home, profile);
  const loaded = new Map();
  for (const specification of requiredModules) {
    const module = await moduleFrom(modulesRoot, specification.package);
    for (const exportName of specification.exports) {
      if (!(exportName in module)) throw new Error(`${specification.package} no longer exports ${exportName}`);
    }
    loaded.set(specification.role, module);
  }

  const { Context } = loaded.get('cordis');
  const ctx = new Context();
  let adapterFiber;
  try {
    for (const role of ['system-prompt', 'agent', 'tools', 'goal', 'skill']) {
      await ctx.plugin(loaded.get(role).default);
    }
    if (typeof ctx.start === 'function') await ctx.start();
    const adapter = await import(pathToFileURL(path.join(bundlePath, 'src', 'index.mjs')).href);
    adapterFiber = await ctx.plugin(adapter, { command: process.execPath, timeoutMs: 10_000 });
    if (!ctx.tools?.get('devrules_goal_status')) throw new Error('devrules Goal tools were not registered');
    if (!ctx.skills || !ctx.goals) throw new Error('required DSH Skill or Goal service was not published');
  } finally {
    if (adapterFiber?.dispose) await adapterFiber.dispose();
    if (typeof ctx.dispose === 'function') await ctx.dispose();
  }
}

function result(status, version, capabilities, reason = '') {
  return {
    schemaVersion: 1,
    status,
    admitted: status === 'verified' || status === 'compatible',
    version,
    capabilities,
    reason,
  };
}

export async function probeDshCompatibility(templateRoot, dshHome, command = 'dsh', options = {}) {
  const compatibilityPath = path.join(templateRoot, 'integrations', 'deepseek-harness', 'compatibility.json');
  const manifest = await readJson(compatibilityPath);
  const contract = manifest.capabilityContract;
  if (
    !contract
    || !Array.isArray(contract.requiredProfiles)
    || !Array.isArray(contract.dumpConfigMarkers)
    || !Array.isArray(contract.requiredModules)
  ) {
    throw new Error(`DSH capability contract is invalid: ${compatibilityPath}`);
  }
  const bundlePath = path.join(dshHome, '.devrules', 'dsh-bundle');
  try {
    await fs.access(path.join(bundlePath, 'package.json'));
  } catch {
    return result('unknown', '', [], `managed DSH bundle is not installed: ${bundlePath}`);
  }

  let version;
  try {
    const observed = await run(command, ['--version'], process.env, contract.versionTimeoutMs ?? 10_000);
    version = observed.stdout.trim();
    if (!version) return result('unknown', '', [], 'DSH version command returned no identity');
  } catch (error) {
    return result('unknown', '', [], `DSH version command is unavailable: ${boundedDetail(error)}`);
  }

  const capabilities = [{ name: 'version-reporting', ok: true, detail: version }];
  const probeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-capability-probe.'));
  const environment = { ...process.env, DSH_HOME: probeHome };
  let serviceCompositionProbed = false;
  try {
    for (const profile of contract.requiredProfiles) {
      try {
        await run(command, ['plugin', '--profile', profile, 'add', bundlePath], environment, contract.operationTimeoutMs ?? 120_000);
        const added = await profileActivation(probeHome, profile);
        capabilities.push({ name: `plugin-add:${profile}`, ok: added.active, detail: added.detail });
        if (!added.active) return result('incompatible', version, capabilities, added.detail);

        const dump = await run(command, ['--profile', profile, '--dump-config'], environment, contract.operationTimeoutMs ?? 120_000);
        const missing = contract.dumpConfigMarkers.filter((marker) => !dump.stdout.includes(marker));
        capabilities.push({
          name: `bundle-composition:${profile}`,
          ok: missing.length === 0,
          detail: missing.length === 0 ? 'required adapter rows are composed' : `missing markers: ${missing.join(', ')}`,
        });
        if (missing.length) return result('incompatible', version, capabilities, `bundle composition failed for ${profile}`);

        if (!serviceCompositionProbed) {
          const serviceProbe = options.serviceCompositionProbe ?? probeServiceComposition;
          await serviceProbe(probeHome, profile, bundlePath, contract.requiredModules);
          capabilities.push({
            name: 'adapter-service-composition', ok: true,
            detail: 'Cordis, Agent, Tool, Goal, Skill and devrules Adapter services composed',
          });
          serviceCompositionProbed = true;
        }

        await run(command, ['plugin', '--profile', profile, 'remove', DSH_BUNDLE_NAME], environment, contract.operationTimeoutMs ?? 120_000);
        const removed = await profileActivation(probeHome, profile);
        capabilities.push({ name: `plugin-remove:${profile}`, ok: !removed.active, detail: removed.detail });
        if (removed.active) return result('incompatible', version, capabilities, `bundle removal failed for ${profile}`);
      } catch (error) {
        capabilities.push({ name: `public-seam:${profile}`, ok: false, detail: boundedDetail(error) });
        return result('incompatible', version, capabilities, `required public DSH seam failed for ${profile}`);
      }
    }
  } finally {
    await fs.rm(probeHome, { recursive: true, force: true });
  }

  const verified = (manifest.verifiedRuntimes ?? []).some((entry) => entry.version === version);
  return result(
    verified ? 'verified' : 'compatible',
    version,
    capabilities,
    verified ? 'version and capability contract are verified' : 'unlisted version passed the complete capability contract',
  );
}
