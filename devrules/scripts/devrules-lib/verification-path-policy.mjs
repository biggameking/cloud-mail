import path from 'node:path';

const DOC_RE = /(^|\/)(docs?|readme|changelog)(\/|\.|$)|\.(md|mdx|txt|rst)$/i;
const EXECUTABLE_RE = /\.(ts|tsx|js|jsx|mjs|cjs|css|scss|sass|less|html|vue|svelte|astro|py|rs|go|swift|kt|kts|java|dart|c|cc|cpp|h|hpp|m|mm|rb|php|sh|sql)$/i;
const SENSITIVE_BOUNDARY_RE = /(^|\/)(migrations?|schema|database|persistence|storage|auth|authentication|authorization|security|permissions?|entitlements?|privacy|billing|payments?|webhooks?|admin|backoffice|control[-_]?plane|tenants?|public|api|contracts?|release|signing)(\/|\.|$)/i;
const SENSITIVE_FILE_RE = /(^|\/)[^/]*(persistence|data[-_]?model|migration|entitlement|privacy|authentication|authorization|signing|billing|payment|webhook|admin|tenant|schema)[^/]*\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|swift|kt|kts|java|dart|c|cc|cpp|h|hpp|m|mm|rb|php|sh|sql|plist|xcprivacy)$/i;
const BUILD_CONTRACT_RE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Package\.resolved|Podfile\.lock|Cargo\.lock|go\.sum|project\.pbxproj|[^/]+\.entitlements|PrivacyInfo\.xcprivacy)$/i;
const BREADTH_REVIEW_FILE_COUNT = 12;

function feedbackCandidates(files) {
  const candidates = [];
  const has = (expression) => files.some((file) => expression.test(file));
  const webUiPath = /(^|\/)(app|pages?|screens?|views?|components?|ui|frontend|client)\/.*\.(ts|tsx|js|jsx|css|scss|sass|less|html|vue|svelte|astro)$/i;
  const browserExtensionShape = has(/(^|\/)(wxt\.config\.[^/]+|web-ext\.config\.[^/]+|manifest\.json)$|(^|\/)(entrypoints|content-scripts|browser-extension)(\/|$)/i);
  const wechatMiniProgramShape = has(
    /(^|\/)(project\.private\.config\.json|(?:miniprogram|mp-weixin)(\/|$))|\.(?:wxml|wxss|wxs)$/i,
  );
  if (browserExtensionShape) {
    candidates.push('browser-extension: project-native dev server against an isolated browser profile; extension-page HMR, selective content reload, full background reload, or explicit manifest restart according to the changed entrypoint');
  }
  if (wechatMiniProgramShape) {
    candidates.push('wechat-mini-program: source watch when compiler-driven, then DevTools hot reload or full compile at the affected simulator route; preview/device/upload remain separate account-bound lanes');
  }
  if (!browserExtensionShape && !wechatMiniProgramShape && (has(/\.(tsx|jsx|css|scss|sass|less|html|vue|svelte|astro)$/i) || has(webUiPath))) {
    candidates.push('web: existing dev server/HMR/Fast Refresh/component preview at the changed route or viewport');
  }
  if (has(/\.(swift|m|mm)$|\.xcodeproj\/|\.xcworkspace\/|project\.pbxproj$/i)) {
    if (has(/(^|\/)(views?|screens?|components?|ui)(\/|$)|(?:View|Screen|Component|Button|Layout)\.swift$/i)) {
      candidates.push('apple-ui: existing SwiftUI/UIKit preview, hot reload, or assigned Simulator route; one incremental completion build when executable inputs changed');
    } else {
      candidates.push('apple: existing focused test/invocation or incremental target build; use preview/Simulator only when the changed behavior needs it');
    }
  }
  if (has(/\.(kt|kts|java)$|(^|\/)(android|build\.gradle|settings\.gradle)/i)) {
    candidates.push(has(/(^|\/)(views?|screens?|components?|ui)(\/|$)|(?:View|Screen|Activity|Fragment|Component)\.(kt|kts|java)$/i)
      ? 'android-ui: existing Compose Preview/Live Edit/emulator or affected-module build'
      : 'android: existing focused test/invocation or affected-module build; use preview/emulator only when the changed behavior needs it');
  }
  if (has(/\.dart$|(^|\/)pubspec\.yaml$/i)) {
    candidates.push('flutter: existing hot reload/Widgetbook or focused widget route, followed by the affected platform check when needed');
  }
  if (has(/\.(py|go|rs|rb|php)$|(^|\/)(server|api|worker|backend)(\/|$)/i)) {
    candidates.push('service: focused unit invocation, local request, watch mode, REPL, or disposable test service');
  }
  if (has(/\.(ts|js|mjs|cjs)$/i) && !candidates.some((candidate) => /^(web|browser-extension|wechat-mini-program):/.test(candidate))) {
    candidates.push('javascript: existing watch mode, focused invocation, or project-native test/dev loop');
  }
  if (has(/\.sql$|(^|\/)(migrations?|schema|database|persistence|storage)(\/|\.|$)/i)) {
    candidates.push('data: disposable or in-memory store with the affected migration, compatibility, or recovery path');
  }
  if (candidates.length === 0) {
    candidates.push('project-native: fastest existing repeatable lane that reaches the real changed code');
  }
  return candidates;
}

export function webVerification(files) {
  const webShape = files.some((file) => (
    /\.(tsx|jsx|css|scss|sass|less|html|vue|svelte|astro)$/i.test(file)
    || /(^|\/)(app|pages?|routes?|components?|ui|frontend|client|server|api|backend|edge|functions?|admin|backoffice|control[-_]?plane|migrations?|schema|database|auth|billing|payments?|checkout|webhooks?|workers?|queues?|jobs?|cron)(\/|\.|$)/i.test(file)
    || /(^|\/)(package\.json|next\.config\.[^/]+|vite\.config\.[^/]+|astro\.config\.[^/]+)$/i.test(file)
  ));
  if (!webShape) return { enabled: false, boundaries: [] };

  const definitions = [
    {
      id: 'experience',
      pattern: /\.(tsx|jsx|css|scss|sass|less|html|vue|svelte|astro)$/i,
      checks: ['fast route/component feedback', 'focused behavior/static/accessibility evidence'],
    },
    {
      id: 'public-discoverability',
      pattern: /(^|\/)(seo|robots|sitemap|metadata|structured[-_]?data|public[-_]?content)(\/|\.|$)|(?:robots|sitemap)\.(?:txt|xml|ts|js)|schema\.org/i,
      checks: ['rendered metadata/canonical/indexability evidence', 'affected search or GEO contract'],
    },
    {
      id: 'backend-api',
      pattern: /(^|\/)(server|api|backend|edge|functions?)(\/|\.|$)/i,
      checks: ['focused service contract/integration', 'authentication, input/output, origin, and safe-error boundary'],
    },
    {
      id: 'identity-access',
      pattern: /(^|\/)(auth|authentication|authorization|sessions?|permissions?|entitlements?|tenants?)(\/|\.|$)/i,
      checks: ['allow and deny behavior', 'cross-user or cross-tenant isolation when applicable'],
    },
    {
      id: 'data-recovery',
      pattern: /(^|\/)(migrations?|schema|database|persistence|storage)(\/|\.|$)|\.sql$/i,
      checks: ['migration/schema compatibility on a disposable or test store', 'isolation and recovery/restore evidence'],
    },
    {
      id: 'admin-control-plane',
      pattern: /(^|\/)(admin|backoffice|control[-_]?plane|moderation|support[-_]?console)(\/|\.|$)/i,
      checks: ['server-enforced privileged allow/deny behavior', 'audit, confirmation, failure, and recovery evidence'],
    },
    {
      id: 'commerce',
      pattern: /(^|\/)(billing|payments?|checkout|subscriptions?|credits?|invoices?|refunds?)(\/|\.|$)/i,
      checks: ['billing/webhook/entitlement lifecycle', 'idempotency, reconciliation, and failure containment'],
    },
    {
      id: 'durable-external-work',
      pattern: /(^|\/)(webhooks?|workers?|queues?|jobs?|cron|gateways?|providers?)(\/|\.|$)/i,
      checks: ['retry, idempotency, ordering, and stale-work recovery', 'bounded provider, secret, rate, and cost behavior'],
    },
  ];

  const boundaries = definitions.flatMap(({ id, pattern, checks }) => {
    const signals = files.filter((file) => pattern.test(file));
    return signals.length > 0 ? [{ id, checks, signals: signals.slice(0, 5) }] : [];
  });
  return { enabled: true, boundaries };
}

export function classify(files) {
  if (files.length === 0) {
    return {
      tier: 'none',
      advisory: true,
      reasons: ['no changed files'],
      reviewSignals: [],
      gates: [],
      feedbackCandidates: [],
    };
  }
  const executable = files.filter((file) => EXECUTABLE_RE.test(file));
  const sensitive = files.filter((file) => (
    SENSITIVE_BOUNDARY_RE.test(file)
    || SENSITIVE_FILE_RE.test(file)
    || BUILD_CONTRACT_RE.test(file)
  ));
  const reviewSignals = files.length > BREADTH_REVIEW_FILE_COUNT
    ? [`change spans ${files.length} files; confirm whether this is one mechanical boundary or several behavioral boundaries`]
    : [];
  const feedback = feedbackCandidates(files);
  feedback.push('verification: reuse valid passing evidence until relevant inputs change; select sufficient feedback per coherent change, not per edit. Add static checks or code-health audit only for an affected boundary or applicable project gate; consolidate broader checks at the owning phase.');
  if (executable.length === 0 && files.every((file) => DOC_RE.test(file) || !path.extname(file))) {
    return {
      tier: 'low',
      advisory: true,
      reasons: ['changed paths contain no recognized executable source'],
      reviewSignals,
      gates: ['diff-check', 'owner-specific document or generator check when available'],
      feedbackCandidates: feedback,
    };
  }
  if (sensitive.length > 0) {
    return {
      tier: 'broad',
      advisory: true,
      reasons: [`sensitive behavior or operational boundary paths: ${sensitive.join(', ')}`],
      reviewSignals,
      gates: ['focused regression checks', 'affected integration/build/contract checks', 'architecture or release evidence when applicable'],
      feedbackCandidates: feedback,
    };
  }
  return {
    tier: 'focused',
    advisory: true,
    reasons: [`${executable.length} executable source path(s) inside a bounded change`],
    reviewSignals,
    gates: ['focused regression or repeatable behavior check'],
    feedbackCandidates: feedback,
  };
}
