export const ROUTING_DOMAIN_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'core-engineering',
    description: 'Universal engineering changes, architecture, diagnosis, Git safety, and task feedback.',
    primaryTarget: 'workflows/code-change.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(add|build|change|code|debug|develop|error|fail|fix|implement|migrate|refactor|repair|test)\\b',
        '代码|开发|实现|修改|修复|修了|重构|报错|出错|失败|故障|测试|架构|复现|根因',
        '(?:问题|故障|bug).{0,16}(?:还在|还是|仍然|依旧|未解决|没解决|反复|复发|重现|复现)|(?:行为|结果|表现|输出|页面|功能|样式|位置).{0,12}(?:不对|错误|异常|偏了|偏移|不一致|与预期不符)',
      ]),
      pathPatterns: Object.freeze(['**/*.{c,cc,cpp,go,java,js,jsx,kt,m,mm,py,rs,swift,ts,tsx}']),
      commandPatterns: Object.freeze(['\\b(git|node|npm|pnpm|yarn|cargo|swift|xcodebuild)\\b']),
    }),
  }),
  Object.freeze({
    id: 'devrules-system',
    description: 'devrules initialization, template evolution, synchronization, scripts, registries, and memory.',
    primaryTarget: 'workflows/devrules-evolution-review.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\bdevrules\\b|template (sync|update|promotion)|workflow|routing|hook registry',
        'devrules|模板同步|模板更新|工作流|规则|路由|钩子',
      ]),
      pathPatterns: Object.freeze([
        'devrules/**',
        'always-readme.md',
        'rules/**',
        'workflows/**',
        'hooks/**',
        'scripts/devrules*.mjs',
      ]),
      commandPatterns: Object.freeze(['\\bdevrules\\b']),
    }),
  }),
  Object.freeze({
    id: 'product-design',
    description: 'Product architecture, user-facing surfaces, landing pages, and design-system work.',
    primaryTarget: 'workflows/product-architecture-review.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        'product architecture|landing page|conversion page|\\b(ui|ux|design|Figma|mockup|screenshot)\\b',
        '产品架构|落地页|转化页|界面|页面|设计|参考图|截图|复刻|高保真',
      ]),
      pathPatterns: Object.freeze(['**/{app,pages,screens,views,components,design}/**']),
      commandPatterns: Object.freeze([]),
    }),
  }),
  Object.freeze({
    id: 'apple-platform',
    description: 'Apple application architecture, Swift/Xcode, Simulator, previews, accounts, and packaging diagnostics.',
    primaryTarget: 'workflows/ios-build-error-triage.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(iOS|iPadOS|macOS|Swift|Xcode|Simulator|TestFlight|App Store|RevenueCat)\\b',
        '苹果应用|模拟器|预览|签名|构建',
      ]),
      pathPatterns: Object.freeze(['**/*.{swift,xcodeproj,xcworkspace}', '**/{ios,macos}/**']),
      commandPatterns: Object.freeze(['\\b(xcodebuild|simctl|swift|codesign)\\b']),
    }),
  }),
  Object.freeze({
    id: 'developer-services',
    description: 'External developer accounts, credentials, Supabase, Cloudflare, Apple APIs, and subscriptions.',
    primaryTarget: 'workflows/developer-service-configuration-governance.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        'Supabase|Cloudflare|API ?(key|token)|credential|developer account|RevenueCat|App Store Connect',
        '开发者账号|密钥|凭证|令牌|订阅|支付',
      ]),
      pathPatterns: Object.freeze(['**/{supabase,cloudflare,wrangler}/**', '**/wrangler.{json,jsonc,toml}']),
      commandPatterns: Object.freeze(['\\b(supabase|wrangler|asc|transporter)\\b']),
    }),
  }),
  Object.freeze({
    id: 'operations-release',
    description: 'Production mutation, release readiness, backups, and device resource maintenance.',
    primaryTarget: 'workflows/production-change.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(production|release|deploy|migration|rollback|backup|idle resource)\\b',
        '生产环境|发布|部署|迁移|回滚|备份|资源清理',
      ]),
      pathPatterns: Object.freeze(['**/{migrations,deploy,release,backups}/**']),
      commandPatterns: Object.freeze(['\\b(deploy|release|migrate|rollback)\\b']),
    }),
  }),
  Object.freeze({
    id: 'browser-automation',
    description: 'In-app browser execution, exact-session Chrome exceptions, and browser-route repair.',
    primaryTarget: 'workflows/codex-browser-execution.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(browser|Chrome|website|web page|login)\\b',
        '浏览器|网页|网站|登录',
      ]),
      pathPatterns: Object.freeze([]),
      commandPatterns: Object.freeze([]),
    }),
  }),
  Object.freeze({
    id: 'game-development',
    description: 'Game production, Godot architecture, balance, playtests, saves, assets, and export.',
    primaryTarget: 'workflows/game-source-of-truth.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze(['\\b(game|Godot|playtest|gameplay)\\b', '游戏|玩法|关卡|掉落|数值平衡']),
      pathPatterns: Object.freeze(['**/*.godot', '**/*.tscn', '**/*.tres']),
      commandPatterns: Object.freeze(['\\bgodot\\b']),
    }),
  }),
  Object.freeze({
    id: 'content-localization',
    description: 'Internationalization, multilingual adaptation, and structured content document output.',
    primaryTarget: 'workflows/i18n-multilingual-adaptation.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(i18n|internationalization|localization|translation|DOCX|short story)\\b',
        '多语言|国际化|本地化|翻译|短篇|文档',
      ]),
      pathPatterns: Object.freeze(['**/{locales,i18n,l10n,translations}/**']),
      commandPatterns: Object.freeze([]),
    }),
  }),
  Object.freeze({
    id: 'repeatable-automation',
    description: 'Proven repeated actions, batch manifests, resumable execution, and reconciliation.',
    primaryTarget: 'workflows/repeatable-task-automation.md',
    signals: Object.freeze({
      promptPatterns: Object.freeze([
        '\\b(batch|repeatable|recurring|resume|many items)\\b',
        '批量|重复|反复|固化|断点续跑|逐个',
      ]),
      pathPatterns: Object.freeze([]),
      commandPatterns: Object.freeze([]),
    }),
  }),
]);

export const ROUTING_OWNERSHIP_SCHEMA = Object.freeze({
  shared: 'Portable system owned by the canonical template. Ownership does not imply always-on activation.',
  seed: 'Reusable starter system. Template seeds projects, then project edits stay local unless the user requests promotion.',
  local: 'Project-owned system. Keep it in the project instance unless the user explicitly reclassifies it.',
});

export const HOOK_DOMAIN = Object.freeze({
  'session-start': 'core-engineering',
  'idle-resource-maintenance': 'operations-release',
  'multi-device-registry-handoff': 'devrules-system',
  'template-auto-update': 'devrules-system',
  'git-multi-device-sync': 'core-engineering',
  'before-edit-route': 'core-engineering',
  'code-health-change': 'core-engineering',
  'product-architecture-gate': 'product-design',
  'architecture-change-review': 'core-engineering',
  'ios-account-data-model-gate': 'apple-platform',
  'revenuecat-apple-suitability-decision': 'apple-platform',
  'game-development': 'game-development',
  'ios-build-error-triage': 'apple-platform',
  'ios-xcode-verification': 'apple-platform',
  'failure-root-cause': 'core-engineering',
  'terminal-popup-diagnostics': 'core-engineering',
  'macos-credential-prompts': 'apple-platform',
  'ios-simulator-ownership-handoff': 'apple-platform',
  'ios-live-preview-ui-iteration': 'apple-platform',
  'i18n-multilingual-adaptation': 'content-localization',
  'memory-distill': 'core-engineering',
  'post-task-feedback': 'core-engineering',
  'template-sync-propagation': 'devrules-system',
  'workspace-initialization': 'devrules-system',
  'devrules-script-automation': 'devrules-system',
  'devrules-system-change': 'devrules-system',
  'codex-browser-automation-health': 'browser-automation',
  'developer-service-configuration-governance': 'developer-services',
  'supabase-project-operations': 'developer-services',
  'cloudflare-project-operations': 'developer-services',
  'apple-developer-api-automation': 'developer-services',
  'apple-app-review-risk-audit': 'developer-services',
  'apple-app-store-launch': 'developer-services',
  'revenuecat-integration': 'developer-services',
  'production-change-governance': 'operations-release',
  'release-readiness': 'operations-release',
  'outbound-product-copy': 'product-design',
  'personal-voice-writing': 'content-localization',
  'landing-page': 'product-design',
  'reference-ui-reproduction': 'product-design',
  'short-story-docx-output': 'content-localization',
  'ui-design-standards': 'product-design',
  'repeatable-task-automation': 'repeatable-automation',
});

export const HOOK_KIND = Object.freeze({
  'session-start': 'policy',
  'git-multi-device-sync': 'policy',
  'before-edit-route': 'policy',
  'code-health-change': 'check',
  'product-architecture-gate': 'policy',
  'failure-root-cause': 'workflow',
  'memory-distill': 'policy',
  'post-task-feedback': 'policy',
  'developer-service-configuration-governance': 'policy',
  'production-change-governance': 'policy',
});

export const HOOK_REQUIRES = Object.freeze({
  'template-sync-propagation': Object.freeze(['git-multi-device-sync']),
  'landing-page': Object.freeze(['product-architecture-gate']),
  'ui-design-standards': Object.freeze(['product-architecture-gate']),
  'supabase-project-operations': Object.freeze(['developer-service-configuration-governance']),
  'cloudflare-project-operations': Object.freeze(['developer-service-configuration-governance']),
  'apple-developer-api-automation': Object.freeze(['developer-service-configuration-governance']),
  'apple-app-store-launch': Object.freeze([
    'developer-service-configuration-governance',
    'apple-developer-api-automation',
    'apple-app-review-risk-audit',
  ]),
  'revenuecat-integration': Object.freeze(['developer-service-configuration-governance']),
});

const BROAD_IMPACT = Object.freeze({
  'session-start': 'Defines the universal session entry and therefore affects every governed domain.',
  'git-multi-device-sync': 'Protects shared Git history and device handoff across all domains that write or publish.',
  'before-edit-route': 'Provides the universal executable-change gate before domain-local implementation.',
  'code-health-change': 'Verifies executable deltas across language and product domains.',
  'product-architecture-gate': 'Guards user-facing capability and ownership decisions consumed by several implementation domains.',
  'architecture-change-review': 'Coordinates structural changes that may cross established domain boundaries.',
  'failure-root-cause': 'Owns the shared diagnostic response to failures from every executable domain.',
  'memory-distill': 'Captures durable project context produced by otherwise independent domains.',
  'post-task-feedback': 'Routes reusable feedback and evolution evidence after tasks in every domain.',
  'template-sync-propagation': 'Publishes devrules-system changes through the shared Git release boundary.',
  'codex-browser-automation-health': 'Provides the mandatory browser execution lane used by product and service domains.',
  'developer-service-configuration-governance': 'Owns account, credential, and target identity prerequisites shared by provider coordinators.',
  'production-change-governance': 'Protects Production mutation regardless of the originating product or service domain.',
  'release-readiness': 'Coordinates the final release boundary across all releasable domains.',
  'repeatable-task-automation': 'Wraps repeated actions originating from otherwise independent task domains.',
});

export function bootstrapImpact(hookId) {
  const impactRationale = BROAD_IMPACT[hookId] || '';
  return {
    impactScope: impactRationale ? (hookId === 'session-start' ? 'global' : 'cross-domain') : 'local',
    ...(impactRationale ? { impactRationale } : {}),
  };
}
