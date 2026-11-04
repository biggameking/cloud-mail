import fs from 'node:fs/promises';
import path from 'node:path';

import {
  safeServiceEnvironmentEvidence,
  serviceAccountIsUsable,
} from '../../hooks/project-service-account.mjs';

const SAFE_ENV_FILE_NAMES = new Set([
  '.env.example',
  '.env.local.example',
  '.env.sample',
  '.env.template',
]);

const PROVIDER_DEFINITIONS = Object.freeze({
  supabase: {
    markers: ['supabase', 'supabase/config.toml'],
    dependencies: ['@supabase/supabase-js', '@supabase/ssr', '@supabase/auth-helpers-nextjs'],
    dependencyPrefixes: ['@supabase/'],
    envPrefixes: ['SUPABASE_'],
  },
  cloudflare: {
    markers: ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc', '.wrangler'],
    dependencies: ['wrangler'],
    dependencyPrefixes: ['@cloudflare/'],
    envPrefixes: ['CLOUDFLARE_'],
  },
  vercel: {
    markers: ['vercel.json', '.vercel'],
    dependencies: ['vercel'],
    dependencyPrefixes: ['@vercel/'],
    envPrefixes: ['VERCEL_'],
  },
  netlify: {
    markers: ['netlify.toml', '.netlify'],
    dependencies: ['netlify-cli'],
    dependencyPrefixes: ['@netlify/'],
    envPrefixes: ['NETLIFY_'],
  },
  firebase: {
    markers: ['firebase.json', '.firebaserc'],
    dependencies: ['firebase', 'firebase-admin', 'firebase-tools'],
    dependencyPrefixes: ['@firebase/'],
    envPrefixes: ['FIREBASE_'],
  },
  aws: {
    markers: ['serverless.yml', 'serverless.yaml', 'samconfig.toml', 'cdk.json', '.serverless'],
    dependencies: ['aws-sdk', 'serverless', 'aws-cdk-lib'],
    dependencyPrefixes: ['@aws-sdk/', 'aws-cdk-lib'],
    envPrefixes: ['AWS_'],
  },
  'google-cloud': {
    markers: ['app.yaml', 'cloudbuild.yaml', '.gcloudignore'],
    dependencies: [],
    dependencyPrefixes: ['@google-cloud/'],
    envPrefixes: ['GOOGLE_CLOUD_', 'GCLOUD_'],
  },
  azure: {
    markers: ['host.json', 'azure.yaml'],
    dependencies: [],
    dependencyPrefixes: ['@azure/'],
    envPrefixes: ['AZURE_'],
  },
  railway: {
    markers: ['railway.json', 'railway.toml', '.railway'],
    dependencies: ['@railway/cli'],
    dependencyPrefixes: [],
    envPrefixes: ['RAILWAY_'],
  },
  render: {
    markers: ['render.yaml'],
    dependencies: [],
    dependencyPrefixes: [],
    envPrefixes: ['RENDER_'],
  },
  fly: {
    markers: ['fly.toml'],
    dependencies: [],
    dependencyPrefixes: [],
    envPrefixes: ['FLY_'],
  },
  stripe: {
    markers: [],
    dependencies: ['stripe'],
    dependencyPrefixes: ['@stripe/'],
    envPrefixes: ['STRIPE_'],
  },
});

function sorted(values) {
  return [...values].sort((left, right) => left.localeCompare(right));
}

async function exists(target) {
  return fs.stat(target).then(() => true).catch((error) => {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return false;
    return false;
  });
}

function packageDependencyNames(packageJson) {
  return sorted(new Set([
    ...Object.keys(packageJson?.dependencies || {}),
    ...Object.keys(packageJson?.devDependencies || {}),
    ...Object.keys(packageJson?.optionalDependencies || {}),
    ...Object.keys(packageJson?.peerDependencies || {}),
  ]));
}

function matchesDependency(name, definition) {
  return definition.dependencies.includes(name)
    || definition.dependencyPrefixes.some((prefix) => name === prefix || name.startsWith(prefix));
}

function parseEnvironmentNames(content) {
  const names = new Set();
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (match) names.add(match[1]);
  }
  return sorted(names);
}

async function readSafePackageNames(root, warnings) {
  const packagePath = path.join(root, 'package.json');
  if (!(await exists(packagePath))) return [];
  try {
    const content = await fs.readFile(packagePath, 'utf8');
    return packageDependencyNames(JSON.parse(content));
  } catch (error) {
    warnings.push({ kind: 'package-json', path: 'package.json', message: `package.json could not be inspected: ${error.message}` });
    return [];
  }
}

async function readSafeEnvironmentNames(root, warnings) {
  const results = [];
  for (const fileName of SAFE_ENV_FILE_NAMES) {
    const filePath = path.join(root, fileName);
    if (!(await exists(filePath))) continue;
    try {
      const content = await fs.readFile(filePath, 'utf8');
      results.push({ fileName, names: parseEnvironmentNames(content) });
    } catch (error) {
      warnings.push({ kind: 'environment-name-file', path: fileName, message: `variable names could not be inspected: ${error.message}` });
    }
  }
  return results;
}

export async function inspectProjectServiceUsage(rootPath) {
  const root = path.resolve(String(rootPath));
  const warnings = [];
  const directoryExists = await exists(root);
  if (!directoryExists) {
    return { root, status: 'unavailable', providers: [], warnings: [{ kind: 'location', message: 'project location is not available on this device' }] };
  }

  const packageNames = await readSafePackageNames(root, warnings);
  const environmentFiles = await readSafeEnvironmentNames(root, warnings);
  const providers = new Map();
  const addEvidence = (provider, evidence) => {
    const current = providers.get(provider) || { provider, evidence: [] };
    const key = `${evidence.kind}:${evidence.value}`;
    if (!current.evidence.some((item) => `${item.kind}:${item.value}` === key)) current.evidence.push(evidence);
    providers.set(provider, current);
  };

  for (const [provider, definition] of Object.entries(PROVIDER_DEFINITIONS)) {
    for (const marker of definition.markers) {
      if (await exists(path.join(root, marker))) addEvidence(provider, { kind: 'marker', value: marker });
    }
    for (const dependency of packageNames) {
      if (matchesDependency(dependency, definition)) addEvidence(provider, { kind: 'dependency', value: dependency });
    }
    for (const { fileName, names } of environmentFiles) {
      for (const name of names) {
        if (definition.envPrefixes.some((prefix) => name.startsWith(prefix))) {
          addEvidence(provider, { kind: 'environment-name', value: safeServiceEnvironmentEvidence(fileName, name) });
        }
      }
    }
  }

  return {
    root,
    status: 'pass',
    providers: [...providers.values()].map((entry) => ({
      ...entry,
      evidence: entry.evidence.sort((left, right) => `${left.kind}:${left.value}`.localeCompare(`${right.kind}:${right.value}`)),
    })).sort((left, right) => left.provider.localeCompare(right.provider)),
    warnings,
  };
}

function locationCandidates(project, deviceId) {
  return (project.locations || [])
    .filter((location) => ['active', 'replica'].includes(location.status))
    .filter((location) => !deviceId || location.deviceId === deviceId)
    .sort((left, right) => `${left.deviceId}:${left.path}`.localeCompare(`${right.deviceId}:${right.path}`));
}

function mappingFor(project, provider, deviceId) {
  return (project.serviceAccounts || []).find((entry) => entry.provider === provider && entry.deviceId === deviceId) || null;
}

export async function auditProjectServiceUsage(portfolio, options = {}) {
  const selectedProjects = portfolio.projects
    .filter((record) => !options.projectId || record.recordId === options.projectId)
    .sort((left, right) => left.project.displayName.localeCompare(right.project.displayName));
  const locations = [];
  const missing = [];
  const needsReview = [];
  let unavailableLocationCount = 0;

  for (const record of selectedProjects) {
    const candidates = locationCandidates(record.project, options.deviceId);
    if (!candidates.length) {
      unavailableLocationCount += 1;
      locations.push({
        projectId: record.recordId,
        projectName: record.project.displayName,
        deviceId: options.deviceId || record.project.activeDeviceId || '',
        path: '',
        status: 'unavailable',
        providers: [],
        warnings: ['no active or replica project location is available to audit'],
      });
      continue;
    }
    for (const location of candidates) {
      const inspection = await inspectProjectServiceUsage(location.path);
      if (inspection.status === 'unavailable') unavailableLocationCount += 1;
      const providers = inspection.providers.map((usage) => {
        const mapping = mappingFor(record.project, usage.provider, location.deviceId);
        const coverage = !mapping
          ? 'missing'
          : serviceAccountIsUsable(mapping) ? 'recorded' : mapping.status;
        const item = { ...usage, coverage, mapping };
        if (coverage === 'missing') missing.push({
          projectId: record.recordId,
          projectName: record.project.displayName,
          provider: usage.provider,
          deviceId: location.deviceId,
          path: location.path,
          evidence: usage.evidence,
        });
        if (['needs-review', 'blocked', 'retired'].includes(coverage)) needsReview.push({
          projectId: record.recordId,
          projectName: record.project.displayName,
          provider: usage.provider,
          deviceId: location.deviceId,
          path: location.path,
          coverage,
        });
        return item;
      });
      locations.push({
        projectId: record.recordId,
        projectName: record.project.displayName,
        deviceId: location.deviceId,
        path: location.path,
        status: inspection.status,
        providers,
        warnings: inspection.warnings,
      });
    }
  }

  const providerUnits = new Map();
  for (const location of locations) {
    for (const provider of location.providers) {
      providerUnits.set(`${location.projectId}:${location.deviceId}:${provider.provider}`, provider.coverage);
    }
  }
  const uniqueItems = (items) => [...new Map(items.map((item) => [
    `${item.projectId}:${item.deviceId}:${item.provider}`,
    item,
  ])).values()];
  const uniqueMissing = uniqueItems(missing);
  const uniqueNeedsReview = uniqueItems(needsReview);
  const detectedProviderCount = providerUnits.size;
  const mappedProviderCount = [...providerUnits.values()].filter((coverage) => coverage === 'recorded').length;
  const status = uniqueMissing.length || uniqueNeedsReview.length || unavailableLocationCount
    ? 'needs-review'
    : detectedProviderCount
      ? 'pass'
      : 'no-provider-detected';
  return {
    schemaVersion: 1,
    status,
    locations,
    missing: uniqueMissing,
    needsReview: uniqueNeedsReview,
    summary: {
      projectCount: selectedProjects.length,
      locationCount: locations.length,
      detectedProviderCount,
      mappedProviderCount,
      missingCount: uniqueMissing.length,
      needsReviewCount: uniqueNeedsReview.length,
      unavailableLocationCount,
    },
  };
}
