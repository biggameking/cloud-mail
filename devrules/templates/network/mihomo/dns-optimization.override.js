/**
 * Conservative Mihomo DNS/transport scaffold.
 * Apply only after the network workflow has captured the current final DNS
 * behavior. It preserves existing values where possible and removes the
 * dangerous fake-IP wildcard instead of replacing the whole configuration.
 */
function main(config) {
  config.dns = config.dns && typeof config.dns === "object" ? config.dns : {};
  config.dns.enable = true;
  config.dns["enhanced-mode"] = config.dns["enhanced-mode"] || "fake-ip";
  config.dns["fake-ip-range"] = config.dns["fake-ip-range"] || "198.18.0.1/16";
  config.dns["fake-ip-filter"] = Array.isArray(config.dns["fake-ip-filter"])
    ? config.dns["fake-ip-filter"].filter(function (entry) { return entry !== "*"; })
    : [];
  [
    "+.lan",
    "+.local",
    "time.*.com",
    "ntp.*.com",
    "+.msftconnecttest.com",
    "+.msftncsi.com",
    "+.push.apple.com"
  ].forEach(function (entry) {
    if (config.dns["fake-ip-filter"].indexOf(entry) === -1) {
      config.dns["fake-ip-filter"].push(entry);
    }
  });

  // Keep IPv6 disabled only when the current device has not been verified for
  // a complete IPv6 route. Change this deliberately, not as a blind default.
  if (config.dns.ipv6 === undefined) config.dns.ipv6 = false;
  config["tcp-concurrent"] = true;
  if (!Array.isArray(config.rules)) config.rules = [];

  // Set true only when captured evidence shows Google UDP/QUIC instability.
  var rejectGoogleQuic = false;
  if (rejectGoogleQuic) {
    [
      "AND,((NETWORK,udp),(DOMAIN-SUFFIX,googlevideo.com)),REJECT",
      "AND,((NETWORK,udp),(DOMAIN-SUFFIX,google.com)),REJECT",
      "AND,((NETWORK,udp),(DOMAIN-SUFFIX,googleapis.com)),REJECT",
      "AND,((NETWORK,udp),(DOMAIN-SUFFIX,gstatic.com)),REJECT"
    ].forEach(function (rule) { config.rules.unshift(rule); });
  }
  return config;
}
