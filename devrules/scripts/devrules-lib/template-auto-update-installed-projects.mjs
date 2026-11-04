import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadInstalledTemplateProjectModule(templateRoot) {
  const modulePath = path.join(path.resolve(templateRoot), 'scripts', 'devrules-lib', 'template-auto-update-projects.mjs');
  const stat = await fs.lstat(modulePath).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) throw new Error('installed candidate release lacks its project convergence module');
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('installed candidate project convergence module is not a regular release file');
  }
  const implementation = await import(pathToFileURL(modulePath).href);
  if (typeof implementation.registeredTemplateProjects !== 'function'
    || typeof implementation.syncRegisteredTemplateProjects !== 'function') {
    throw new Error('installed candidate project convergence module does not export the required contract');
  }
  return implementation;
}

export async function convergeInstalledTemplateProjects(templateRoot, registrationOptions, convergenceOptions, options = {}) {
  if (options.convergeInstalledProjects) {
    return options.convergeInstalledProjects({ templateRoot, registrationOptions, convergenceOptions });
  }
  const implementation = await loadInstalledTemplateProjectModule(templateRoot);
  const registration = await implementation.registeredTemplateProjects(registrationOptions);
  return implementation.syncRegisteredTemplateProjects(registration, convergenceOptions);
}
