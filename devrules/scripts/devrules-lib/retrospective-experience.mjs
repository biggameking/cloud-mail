import { stableRef } from './retrospective-privacy.mjs';

const CAUSE_RULES = [
  {
    cause: 'vpn',
    pattern: /\bvpn\b|虚拟专用网/iu,
    intervention: /\b(?:disable|disabled|disconnect|disconnected|turn(?:ed)? off|without) (?:the )?vpn\b|关闭\s*VPN|断开\s*VPN|不用\s*VPN/iu,
    firstCheck: 'Check whether a VPN is active, then repeat the same failing operation once with only the VPN state changed.',
    recovery: 'Repeat the same operation after disabling or changing the VPN route.',
  },
  {
    cause: 'dns',
    pattern: /\bdns\b|域名解析|解析失败/iu,
    intervention: /\b(?:flush|change|changed|switch|switched).{0,24}\bdns\b|刷新.{0,12}DNS|更换.{0,12}DNS/iu,
    firstCheck: 'Resolve the same hostname through the current DNS configuration before changing code or credentials.',
    recovery: 'Retry after correcting or changing the DNS resolver.',
  },
  {
    cause: 'proxy',
    pattern: /\bproxy\b|代理(?:设置|配置|服务器)?/iu,
    intervention: /\b(?:disable|disabled|change|changed|bypass).{0,24}\bproxy\b|关闭.{0,12}代理|更换.{0,12}代理/iu,
    firstCheck: 'Inspect the active proxy configuration and repeat the same operation with only that route changed.',
    recovery: 'Retry after disabling, bypassing, or correcting the proxy.',
  },
];

function timestampValue(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function causeForSignals(signals) {
  const text = signals.map((signal) => signal.text || '').join('\n');
  return CAUSE_RULES.find((rule) => rule.pattern.test(text)) || null;
}

function hasRecoveryAfterFailure(signals, failureAt) {
  return signals.some((signal) => (
    signal.category === 'verification-evidence'
    && timestampValue(signal.timestamp) >= failureAt
  ));
}

function causalStatus(signals, cause, failureAt) {
  if (!cause) return 'unresolved';
  const text = signals.map((signal) => signal.text || '').join('\n');
  const interventionObserved = cause.intervention.test(text);
  const repeatedSameOperation = /\b(?:same|identical) (?:command|operation|request|test)\b|同一(?:命令|操作|请求|测试)|相同(?:命令|操作|请求|测试)/iu.test(text);
  if (interventionObserved && repeatedSameOperation && hasRecoveryAfterFailure(signals, failureAt)) return 'confirmed';
  if (interventionObserved || signals.some((signal) => signal.category === 'causal-constraint')) return 'probable';
  return 'unresolved';
}

function environmentTags(signals, cause) {
  const text = signals.map((signal) => signal.text || '').join('\n');
  const tags = new Set();
  if (cause) tags.add(cause.cause);
  if (/\bnetwork|connection|remote|tls\b|网络|连接|远端/iu.test(text)) tags.add('network');
  if (/\b(?:macos|windows|linux|ios|android)\b|设备|系统/iu.test(text)) tags.add('device');
  if (/\b(?:git|npm|node|xcode|browser|chrome)\b|浏览器|命令/iu.test(text)) tags.add('tool');
  return [...tags].sort();
}

function candidateSignals(family, failure) {
  const failureAt = timestampValue(failure.timestamp);
  return (family.signals || []).filter((signal) => {
    const at = timestampValue(signal.timestamp);
    return !failureAt || !at || Math.abs(at - failureAt) <= 45 * 60 * 1000;
  });
}

export function buildExperienceEpisodes(families) {
  const episodes = [];
  for (const family of families) {
    for (const failure of (family.signals || []).filter((signal) => signal.category === 'failure')) {
      const signals = candidateSignals(family, failure);
      const cause = causeForSignals(signals);
      const status = causalStatus(signals, cause, timestampValue(failure.timestamp));
      const signature = cause && failure.signature === 'network-remote'
        ? `network-${cause.cause}`
        : failure.signature || 'other-failure';
      const problemFingerprint = stableRef('problem', `failure:${failure.theme}:${signature}`);
      const evidenceRefs = [...new Set(signals.map((signal) => signal.evidenceRef).filter(Boolean))].sort();
      episodes.push({
        episodeId: stableRef('episode', `${family.familyRef}:${failure.signalRef}:${problemFingerprint}`),
        failureSignalRef: failure.signalRef,
        problemFingerprint,
        category: 'failure',
        theme: failure.theme,
        signature,
        symptom: `Observed ${signature} failure in the ${failure.theme} boundary.`,
        environment: environmentTags(signals, cause),
        causalStatus: status,
        rootCause: status === 'confirmed' ? cause.cause : '',
        hypotheses: status === 'probable' && cause ? [cause.cause] : [],
        recovery: status === 'confirmed' ? cause.recovery : '',
        betterFirstCheck: cause?.firstCheck || 'Repeat the smallest failing operation and compare environment state before changing implementation.',
        counterexamples: cause?.cause === 'vpn'
          ? ['A DNS-specific failure is a separate problem fingerprint and does not confirm a VPN cause.']
          : cause?.cause === 'dns'
            ? ['A VPN-specific failure is a separate problem fingerprint and does not confirm a DNS cause.']
            : [],
        evidenceRefs,
        familyRef: family.familyRef,
        projectRefs: [...(family.projectRefs || [])],
        observedAt: failure.timestamp || family.lastAt || '',
        devrulesRuntime: failure.devrulesRuntime || null,
      });
    }
  }
  return episodes.sort((left, right) => timestampValue(right.observedAt) - timestampValue(left.observedAt));
}
