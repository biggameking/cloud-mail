/**
 * 连接风暴防护覆写 v1 —— storm-guard
 * 适用于: Clash Party / Mihomo Party (mihomo 内核 v1.18+)
 *
 * 核心目标
 *   防止 "一次网络抖动 -> 客户端无限重连 -> 连接表打满 -> 全部设备断网" 的雪崩。
 *
 * 原理(mihomo 官方语义)
 *   1) 代理组配置 interval 不为 0 才会启用定时健康检查/自动测速;
 *      置 0 后仅剩两类检测: 配置加载时的一次性初始检测, 以及真实流量
 *      连续失败 max-failed-times 次后触发的强制检查。
 *      => 后台不再周期性新建任何连接。
 *   2) timeout 放宽到 >=5000ms: 弱网/光猫 NAT 紧张时不再误判节点死亡,
 *      误判是切换风暴的第一推动力。
 *   3) lazy: true: 未被选中的组不做任何检测。
 *
 * 幂等与安全
 *   重复应用结果一致; 只修改已有自动组的检测参数,
 *   不创建组、不删除组、不改动任何节点/规则/DNS。
 */
function main(config) {
  var AUTO = { 'url-test': 1, 'fallback': 1, 'load-balance': 1 };
  var groups = config['proxy-groups'];
  if (Array.isArray(groups)) {
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (!g || typeof g !== 'object' || !AUTO[g.type]) continue;
      g.interval = 0;                                   // 关闭后台定时探测
      if (!g.timeout || g.timeout < 5000) g.timeout = 5000;
      g['max-failed-times'] = 5;                        // 流量驱动切换的阈值
      g.lazy = true;
    }
  }
  var providers = config['proxy-providers'];
  if (providers && typeof providers === 'object') {
    for (var k in providers) {
      var p = providers[k];
      if (p && typeof p === 'object' && p['health-check'] && typeof p['health-check'] === 'object') {
        p['health-check'].enable = false;
        p['health-check'].interval = 0;
      }
    }
  }
  return config;
}
