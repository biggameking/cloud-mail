/**
 * Provider-neutral Mihomo override scaffold.
 *
 * Fill CHANGE_ME_* only at execution time from the user's authorized
 * credential source. Never commit or log the filled file.
 *
 * Design:
 *   device -> dynamic current-subscription front group
 *          -> OpenAI-only static residential proxy
 *          -> separate static residential proxy for other former
 *             residential/AI/IP-check classes
 *
 * The policy is independent of the subscription data: the front group is
 * rebuilt from the current subscription, while the traffic classes and the
 * two static-egress contracts remain stable. Both static groups deliberately
 * have no front-group fallback; an unavailable static endpoint must be
 * reported as unverified rather than silently downgraded.
 * A static endpoint without verified UDP support also needs explicit UDP
 * rejection for its protected hosts: Mihomo otherwise continues matching
 * lower rules when that endpoint cannot carry UDP.
 *
 * This template deliberately fails when it cannot identify a real front
 * candidate. It must not silently fall back to DIRECT and claim residential
 * egress.
 */
function main(config) {
  var RESIDENTIAL_NAME = "RESIDENTIAL_AI_EGRESS";
  var RESIDENTIAL_GROUP = "RESIDENTIAL_AI_GROUP";
  var GENERAL_NAME = "RESIDENTIAL_GENERAL_EGRESS";
  var GENERAL_GROUP = "RESIDENTIAL_GENERAL_GROUP";
  var FRONT_GROUP = "AI_FRONT_PROXY_GROUP";

  var residential = {
    name: RESIDENTIAL_NAME,
    type: "http",
    server: "CHANGE_ME_FROM_CREDENTIAL_AUTHORITY",
    port: CHANGE_ME_PORT,
    username: "CHANGE_ME_FROM_CREDENTIAL_AUTHORITY",
    password: "CHANGE_ME_FROM_CREDENTIAL_AUTHORITY",
    tls: false,
    "dialer-proxy": FRONT_GROUP
  };
  var generalResidential = {
    name: GENERAL_NAME,
    type: "http",
    server: "CHANGE_ME_GENERAL_FROM_CREDENTIAL_AUTHORITY",
    port: CHANGE_ME_GENERAL_PORT,
    username: "CHANGE_ME_GENERAL_FROM_CREDENTIAL_AUTHORITY",
    password: "CHANGE_ME_GENERAL_FROM_CREDENTIAL_AUTHORITY",
    tls: false,
    "dialer-proxy": FRONT_GROUP
  };

  config.proxies = Array.isArray(config.proxies) ? config.proxies : [];
  config["proxy-groups"] = Array.isArray(config["proxy-groups"])
    ? config["proxy-groups"]
    : [];
  config.rules = Array.isArray(config.rules) ? config.rules : [];

  var managedGroups = [FRONT_GROUP, RESIDENTIAL_GROUP, GENERAL_GROUP];
  config.proxies = config.proxies.filter(function (proxy) {
    return proxy && proxy.name !== RESIDENTIAL_NAME && proxy.name !== GENERAL_NAME;
  });
  config["proxy-groups"] = config["proxy-groups"].filter(function (group) {
    return group && managedGroups.indexOf(group.name) === -1;
  });

  var groupCandidates = config["proxy-groups"]
    .filter(function (group) {
      return group && group.name
        && /(?:proxy|proxies|节点|代理|选择|手动|自动|国外|境外)/i.test(group.name)
        && !/(?:openai|chatgpt|claude|gemini|youtube|netflix|final)/i.test(group.name);
    })
    .map(function (group) { return group.name; });
  var nodeCandidates = config.proxies
    .filter(function (proxy) {
      return proxy && proxy.name
        && !/(?:traffic|expire|reset|流量|剩余|到期|过期|套餐|官网|网址|重置)/i.test(proxy.name);
    })
    .map(function (proxy) { return proxy.name; });
  var frontCandidates = groupCandidates.concat(nodeCandidates).filter(function (name, index, all) {
    return all.indexOf(name) === index;
  });
  if (!frontCandidates.length) {
    throw new Error("network module: no real airport/front candidate found");
  }

  config["proxy-groups"].push({
    name: FRONT_GROUP,
    type: "select",
    proxies: frontCandidates
  });
  residential["dialer-proxy"] = FRONT_GROUP;
  config.proxies.push(residential);
  config["proxy-groups"].push({
    name: RESIDENTIAL_GROUP,
    type: "select",
    // Keep the OpenAI class fail-closed. The residential proxy itself dials
    // through FRONT_GROUP; adding FRONT_GROUP here would silently turn a
    // static-egress failure into an ordinary airport route.
    proxies: [RESIDENTIAL_NAME]
  });
  config.proxies.push(generalResidential);
  config["proxy-groups"].push({
    name: GENERAL_GROUP,
    type: "select",
    // Keep the non-OpenAI former residential classes fail-closed for the
    // same reason as RESIDENTIAL_GROUP.
    proxies: [GENERAL_NAME]
  });

  var domesticDirect = [
    "DOMAIN,openspeech.bytedance.com,DIRECT",
    "DOMAIN,api.shandianshuo.cn,DIRECT",
    "GEOSITE,cn,DIRECT",
    "GEOIP,CN,DIRECT,no-resolve"
  ];
  var largeAssets = [
    "DOMAIN,persistent.oaistatic.com," + FRONT_GROUP
  ];
  var identitySensitive = [
    "DOMAIN-SUFFIX,openai.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,chatgpt.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,chatgpt.livekit.cloud," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,host.livekit.cloud," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,turn.livekit.cloud," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,oaistatic.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,oaiusercontent.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,openaiapi-site.azureedge.net," + RESIDENTIAL_GROUP,
    "DOMAIN-KEYWORD,openai," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,algolia.net," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,arkoselabs.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,statsig.com," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,statsigapi.net," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,events.statsigapi.net," + RESIDENTIAL_GROUP,
    "DOMAIN-SUFFIX,auth0.com," + RESIDENTIAL_GROUP
  ];
  var generalSensitive = [
    "DOMAIN-SUFFIX,anthropic.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,claude.ai," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,claude.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,claudeusercontent.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,claudemcpclient.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,claudemcpcontent.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,muse.ai," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,gemini.google.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,generativelanguage.googleapis.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,aistudio.google.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,cloudcode-pa.googleapis.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,daily-cloudcode-pa.googleapis.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,aisandbox-pa.googleapis.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,grok.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,x.ai," + GENERAL_GROUP,
    "AND,((NETWORK,TCP),(DOMAIN-SUFFIX,googleusercontent.com))," + GENERAL_GROUP,
    "AND,((NETWORK,TCP),(DOMAIN-SUFFIX,gstatic.com))," + GENERAL_GROUP,
    "AND,((NETWORK,TCP),(DOMAIN-SUFFIX,google.com))," + GENERAL_GROUP,
    "AND,((NETWORK,TCP),(DOMAIN-SUFFIX,googleapis.com))," + GENERAL_GROUP,
    "AND,((NETWORK,TCP),(GEOSITE,google))," + GENERAL_GROUP
  ];
  var ipChecks = [
    "DOMAIN-SUFFIX,cip.cc," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ip.cip.cc," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ipaddress.my," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ipinfo.io," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ip.sb," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ipcheck.ing," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ping0.cc," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,whoer.net," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,browserleaks.com," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,ip.net.coffee," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,speed.hetzner.de," + GENERAL_GROUP,
    "DOMAIN-SUFFIX,proof.ovh.net," + GENERAL_GROUP
  ];

  function unsupportedUdpGuards(rules, proxy) {
    if (proxy.udp === true) return [];
    return rules.filter(function (rule) {
      return /^(?:DOMAIN|DOMAIN-SUFFIX|DOMAIN-KEYWORD),/.test(rule);
    }).map(function (rule) {
      var parts = rule.split(",");
      return "AND,((NETWORK,UDP),(" + parts[0] + "," + parts[1] + ")),REJECT";
    });
  }

  // Exact exceptions must be ahead of broad identity-sensitive rules.
  // For a static proxy without verified UDP support, reject protected UDP
  // before it can continue into an ordinary airport rule. The browser can
  // retry over TCP. Set udp: true only after verifying the upstream transport.
  config.rules = domesticDirect.concat(
    largeAssets,
    unsupportedUdpGuards(identitySensitive, residential),
    identitySensitive,
    unsupportedUdpGuards(generalSensitive.concat(ipChecks), generalResidential),
    generalSensitive,
    ipChecks,
    config.rules
  );
  return config;
}
