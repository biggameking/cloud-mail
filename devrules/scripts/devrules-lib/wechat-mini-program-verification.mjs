import { readFileSync } from 'node:fs';
import path from 'node:path';

function readText(repo, relativePath) {
  try {
    return readFileSync(path.join(repo, relativePath), 'utf8');
  } catch {
    return '';
  }
}

function readJson(repo, relativePath) {
  try {
    return JSON.parse(readText(repo, relativePath));
  } catch {
    return null;
  }
}

function matchingFiles(files, expression) {
  return files.filter((file) => expression.test(file));
}

function packageDependencies(repo, files) {
  const names = new Set();
  for (const file of matchingFiles(files, /(^|\/)package\.json$/i)) {
    const value = readJson(repo, file);
    if (!value) continue;
    for (const name of Object.keys({
      ...(value.dependencies || {}),
      ...(value.devDependencies || {}),
      ...(value.optionalDependencies || {}),
    })) names.add(name);
  }
  return names;
}

export function wechatMiniProgramVerification(repo, files) {
  const has = (expression) => files.some((file) => expression.test(file));
  const dependencies = packageDependencies(repo, files);
  const packageText = matchingFiles(files, /(^|\/)package\.json$/i)
    .map((file) => readText(repo, file))
    .join('\n');
  const allProjectConfigs = matchingFiles(files, /(^|\/)project\.config\.json$/i)
    .map((file) => ({ file, value: readJson(repo, file) }))
    .filter(({ value }) => value);
  const projectConfigs = allProjectConfigs
    .filter(({ value }) => {
      if (/game/i.test(String(value.compileType || ''))) return false;
      return /miniProgram|plugin/i.test(String(value.compileType || ''))
        || typeof value.miniprogramRoot === 'string'
        || /^wx[a-z0-9]+$/i.test(String(value.appid || ''))
        || value.appid === 'touristappid';
    });
  const miniGameOnly = allProjectConfigs.length > 0
    && allProjectConfigs.every(({ value }) => /game/i.test(String(value.compileType || '')))
    && !has(/\.(?:wxml|wxss|wxs)$/i);
  const wechatBuildSignal = !miniGameOnly && (
    projectConfigs.length > 0
    || has(/\.(?:wxml|wxss|wxs)$/i)
    || has(/(^|\/)(?:miniprogram|mp-weixin)(\/|$)/i)
    || /(?:\bweapp\b|\bmp-weixin\b)/i.test(packageText)
  );
  const taroCoreShape = [...dependencies].some((name) => name.startsWith('@tarojs/'))
    || has(/(^|\/)config\/(?:dev|prod|index)\.(?:js|ts)$/i) && has(/(^|\/)src\/app\.config\.(?:js|ts)$/i);
  const uniAppCoreShape = [...dependencies].some((name) => name.startsWith('@dcloudio/'))
    || (has(/(^|\/)manifest\.json$/i) && has(/(^|\/)pages\.json$/i));
  const taroShape = taroCoreShape && wechatBuildSignal;
  const uniAppShape = uniAppCoreShape && wechatBuildSignal;
  const nativeShape = projectConfigs.length > 0 || has(/\.(?:wxml|wxss|wxs)$/i);
  const enabled = nativeShape || taroShape || uniAppShape;

  if (!enabled) {
    return {
      enabled: false,
      toolchains: [],
      projectConfigs: [],
      miniprogramRoots: [],
      boundaries: [],
      feedbackLanes: [],
    };
  }

  const appConfigs = matchingFiles(files, /(^|\/)app\.json$/i)
    .map((file) => ({ file, value: readJson(repo, file) }))
    .filter(({ value }) => value && (
      Array.isArray(value.pages)
      || Array.isArray(value.subPackages)
      || Array.isArray(value.subpackages)
      || value.window
      || value.tabBar
    ));
  const toolchains = [];
  if (nativeShape) toolchains.push('wechat-native');
  if (taroShape) toolchains.push('taro');
  if (uniAppShape) toolchains.push('uni-app');
  if (dependencies.has('miniprogram-ci')) toolchains.push('miniprogram-ci');
  if (dependencies.has('miniprogram-automator')) toolchains.push('miniprogram-automator');

  const miniprogramRoots = projectConfigs
    .map(({ value }) => value.miniprogramRoot)
    .filter((value) => typeof value === 'string' && value.length > 0);
  const compileTypes = projectConfigs
    .map(({ value }) => value.compileType)
    .filter((value) => typeof value === 'string' && value.length > 0);
  const hotReloadSettings = projectConfigs
    .map(({ file, value }) => ({ file, enabled: value.setting?.enableHotReload }))
    .filter(({ enabled: setting }) => typeof setting === 'boolean');

  const definitions = [
    {
      id: 'page-ui-navigation',
      pattern: /(^|\/)(src\/)?pages?(\/|$)|\.(?:wxml|wxss)$/i,
      checks: ['source watch when compiler-driven plus the exact DevTools simulator route/query', 'hot reload or full compile selected by the changed WXML, WXSS, JS, JSON, and lifecycle boundary'],
    },
    {
      id: 'components',
      pattern: /(^|\/)(src\/)?components?(\/|$)/i,
      checks: ['component property/event/slot/style contracts and affected consumer routes', 'DevTools runtime evidence with source-map/log correspondence for generated output'],
    },
    {
      id: 'app-lifecycle-config',
      pattern: /(^|\/)(app\.(?:js|ts|json)|project\.(?:private\.)?config\.json|sitemap\.json|pages\.json|manifest\.json)$/i,
      checks: ['full compile and cold App/Page lifecycle instead of a hot-state claim', 'base library, routes, subpackages, privacy/domains, local-vs-production settings, and generated-root audit'],
    },
    {
      id: 'wechat-api-permissions',
      pattern: /(^|\/)(wechat|weixin|wx|platform|adapters?|permissions?|privacy|auth|login|payment|share|location|camera|bluetooth)(\/|\.|$)/i,
      checks: ['feature detection plus allow, deny, cancel, unavailable, and settings-recovery behavior', 'real-device evidence for every affected device/client-only WeChat API'],
    },
    {
      id: 'data-storage-lifecycle',
      pattern: /(^|\/)(storage|persistence|database|cache|offline|migrations?|sessions?)(\/|\.|$)/i,
      checks: ['schema/version, cold start, account switch/logout, expiration, interrupted write/migration, and recovery', 'disposable fixtures without production user data'],
    },
    {
      id: 'server-cloud-boundary',
      pattern: /(^|\/)(cloudfunctions?|server|api|backend|workers?)(\/|\.|$)/i,
      checks: ['server-owned secrets, authentication/session exchange, idempotency, and safe failures', 'disposable/test environment evidence unless Production access is explicitly authorized'],
    },
    {
      id: 'toolchain-package',
      pattern: /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|project\.config\.json|app\.json|pages\.json|manifest\.json)$/i,
      checks: ['dependency lock, source watch, built npm/generated output, and clean production compile', 'package/subpackage size, unused files, base-library compatibility, version, source-map, and exact candidate settings'],
    },
    {
      id: 'generated-output',
      pattern: /(^|\/)(dist|build|unpackage\/dist\/dev\/mp-weixin)(\/|$)/i,
      checks: ['generated files remain non-authoritative and reproducible from declared source', 'DevTools opens the declared generated root and runtime errors map back to source'],
    },
  ];
  const boundaries = definitions.flatMap(({ id, pattern, checks }) => {
    const signals = matchingFiles(files, pattern);
    return signals.length > 0 ? [{ id, checks, signals: signals.slice(0, 5) }] : [];
  });

  const feedbackLanes = [];
  if (taroShape || uniAppShape) {
    feedbackLanes.push({
      id: 'source-watch',
      behavior: 'Taro/uni-app project-native watch updates the declared generated WeChat root; compiler success is not DevTools runtime proof',
    });
  }
  feedbackLanes.push(
    { id: 'devtools-hot-reload', behavior: 'saved WXML, WXSS, and supported used page JS update the simulator without a manual package; fall back when stale' },
    { id: 'devtools-full-compile', behavior: 'JSON, app lifecycle, unused JS, project/config, unsupported, or ambiguous changes restart the relevant runtime' },
    { id: 'devtools-partial-compile', behavior: 'bounded page allowlist for large projects; unselected routes remain unclaimed and upload is unaffected' },
    { id: 'preview-real-device', behavior: 'account-bound code upload for preview/auto-preview or device debugging; requires explicit authorization and exact app/account/device evidence' },
    { id: 'candidate-provider', behavior: 'clean production compile plus miniprogram-ci upload/review/release under explicit provider-write authority and readback' },
  );

  return {
    enabled: true,
    toolchains: [...new Set(toolchains)],
    projectConfigs: projectConfigs.map(({ file }) => file),
    appConfigs: appConfigs.map(({ file }) => file),
    miniprogramRoots: [...new Set(miniprogramRoots)],
    compileTypes: [...new Set(compileTypes)],
    hotReloadSettings,
    boundaries,
    feedbackLanes,
  };
}
