import { readFileSync } from 'node:fs';
import path from 'node:path';

function readJson(repo, relativePath) {
  try {
    return JSON.parse(readFileSync(path.join(repo, relativePath), 'utf8'));
  } catch {
    return null;
  }
}

export function browserExtensionVerification(repo, files) {
  const packageFiles = files.filter((file) => /(^|\/)package\.json$/i.test(file));
  const packages = packageFiles
    .map((file) => ({ file, value: readJson(repo, file) }))
    .filter(({ value }) => value);
  const dependencyNames = new Set(packages.flatMap(({ value }) => Object.keys({
    ...(value.dependencies || {}),
    ...(value.devDependencies || {}),
    ...(value.optionalDependencies || {}),
  })));
  const extensionManifests = files.filter((file) => {
    if (!/(^|\/)manifest\.json$/i.test(file)) return false;
    const manifest = readJson(repo, file);
    return Number.isInteger(manifest?.manifest_version) && [2, 3].includes(manifest.manifest_version)
      && Boolean(
        manifest.background
        || manifest.content_scripts
        || manifest.action
        || manifest.browser_action
        || manifest.page_action
        || manifest.permissions
      );
  });
  const has = (expression) => files.some((file) => expression.test(file));
  const toolchains = [];
  if (has(/(^|\/)wxt\.config\.[^/]+$/i) || dependencyNames.has('wxt')) toolchains.push('wxt');
  if (dependencyNames.has('plasmo')) toolchains.push('plasmo');
  if (dependencyNames.has('@crxjs/vite-plugin')) toolchains.push('crxjs');
  if (has(/(^|\/)web-ext\.config\.[^/]+$/i) || dependencyNames.has('web-ext')) toolchains.push('web-ext');

  const extensionShape = toolchains.length > 0
    || extensionManifests.length > 0
    || has(/(^|\/)(entrypoints|content-scripts|browser-extension)(\/|$)/i);
  if (!extensionShape) {
    return {
      enabled: false,
      toolchains: [],
      manifests: [],
      boundaries: [],
      feedbackLanes: [],
    };
  }
  if (extensionManifests.length > 0 && toolchains.length === 0) toolchains.push('raw-webextension');

  const definitions = [
    {
      id: 'extension-page-ui',
      pattern: /(^|\/)(entrypoints|src)\/(popup|options?|side[-_]?panel|new[-_]?tab|devtools?)(\/|\.)|(^|\/)popup\.html$/i,
      checks: ['observe the changed marker in an already-open extension page through truthful HMR or reload', 'focused behavior, accessibility, and invalidated-context evidence'],
    },
    {
      id: 'content-script',
      pattern: /(^|\/)(content-scripts|entrypoints\/[^/]*content|src\/[^/]*content)(\/|\.|$)/i,
      checks: ['execute the new content version on a real matching host page', 'isolation, host-match, permission-denial, cleanup, and reinjection behavior'],
    },
    {
      id: 'background-lifecycle',
      pattern: /(^|\/)(entrypoints\/background|src\/[^/]*(background|service[-_]?worker)|background|service[-_]?worker)(\/|\.|$)/i,
      checks: ['acknowledge full extension/service-worker restart and probe the new background version', 'durable state, event registration, message failure, and restart recovery'],
    },
    {
      id: 'manifest-permissions',
      pattern: /(^|\/)(manifest\.json|wxt\.config\.[^/]+|plasmo\.config\.[^/]+|web-ext\.config\.[^/]+)$/i,
      checks: ['explicit development-browser restart and installed-extension health', 'generated production manifest, permissions, hosts, CSP, resources, version, and development-only diff'],
    },
    {
      id: 'browser-adapter',
      pattern: /(^|\/)(browser|browsers|adapters?|compat|polyfills?)(\/|\.)/i,
      checks: ['runtime feature detection and browser-specific fallback', 'real evidence on every claimed affected browser'],
    },
    {
      id: 'toolchain-package',
      pattern: /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?)$/i,
      checks: ['dependency integrity plus native build/dev commands', 'explicit web-ext runner dependency when automatic browser startup is required'],
    },
  ];
  const boundaries = definitions.flatMap(({ id, pattern, checks }) => {
    const signals = id === 'manifest-permissions'
      ? files.filter((file) => extensionManifests.includes(file)
        || /(^|\/)(wxt|plasmo|web-ext)\.config\.[^/]+$/i.test(file))
      : files.filter((file) => pattern.test(file));
    return signals.length > 0 ? [{ id, checks, signals: signals.slice(0, 5) }] : [];
  });

  return {
    enabled: true,
    toolchains: [...new Set(toolchains)],
    manifests: extensionManifests,
    boundaries,
    feedbackLanes: [
      { id: 'ui-hmr', behavior: 'extension-page or supported iframe UI HMR; verify in an already-open real extension page' },
      { id: 'content-reload', behavior: 'selective content-script reload or reinjection; assume context replacement unless proven otherwise' },
      { id: 'background-reload', behavior: 'full extension/service-worker reload; verify the enabled installed state and a new background version' },
      { id: 'manifest-restart', behavior: 'explicit dev-server/browser restart plus permission and installed-extension health checks' },
    ],
  };
}
