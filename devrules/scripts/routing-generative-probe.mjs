#!/usr/bin/env node
// routing-generative-probe.mjs
//
// Combinatorial generative probe for routing activation quality.
// For each probed node, expands an explicitly in-scope concept matrix through
// sentence templates, checks eligible-prompt recall, and checks a bounded set
// of nearby out-of-scope prompts for false activation.
//
// Unlike the static benchmark corpus (which tests the same fixed prompts every
// run), the probe exercises a combinatorial input space derived from realistic
// synonym groups. Every generated positive is required to contain the route's
// scope discriminator; deliberately ambiguous and neighboring-domain phrases
// belong in negativePrompts instead of being counted as recall failures.
//
// Usage:
//   node scripts/routing-generative-probe.mjs [--root <devrules>] [--node <id>]
//   node scripts/routing-generative-probe.mjs --json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// Concept synonym matrix.
//
// Each entry maps a routing node ID to:
//   concepts:       { slotName: [synonyms...] }
//   templates:      [in-scope sentence patterns with {slot} placeholders]
//   expect:         [node IDs that MUST be selected]
//   reject:         [node IDs that must NOT be selected on positive prompts]
//   negativePrompts:[nearby out-of-scope prompts that must not select expect]
//
// The synonym lists are broader than the node's promptPatterns but remain
// inside its declared `when` boundary. Add entries here to extend coverage;
// the framework auto-generates all combinations.
// ---------------------------------------------------------------------------
const PROBE_MATRIX = {
  'ui-design-standards': {
    concepts: {
      action: ['优化', '改进', '调整', 'polish', 'improve'],
      surface: ['设置页', '页面', '界面', 'screen', 'page'],
      goal: ['更专业', '层级更清晰', '交互更易用', 'professional', 'clear hierarchy'],
      add: ['加一个', '添加', '实现', 'add', 'implement'],
      empty: ['空状态', '引导文案', 'empty state'],
      control: ['通知开关', '按钮', '表单', 'toggle', 'form'],
    },
    templates: [
      '{action}这个{surface}，让它{goal}',
      '{add} {empty}',
      '{add} {surface}里的{control}',
    ],
    expect: ['ui-design-standards'],
    reject: [],
    negativePrompts: [
      '优化后端分页性能',
      '添加信用卡支付能力',
      'improve the database migration',
    ],
  },
  'macos-credential-prompts': {
    concepts: {
      platform:  ['macOS', 'Mac', '苹果系统'],
      signing:   ['签名', 'codesign', 'notarize', '公证', 'signing', 'code sign', '签署'],
      credential:['密码', 'Keychain', '钥匙串', 'password', '授权请求', '凭证请求'],
      popup:     ['弹窗', '提示框', 'prompt', 'dialog'],
    },
    templates: [
      '{platform} {signing}时反复出现{credential}{popup}',
      '{platform} {signing}时{credential}{popup}',
      '{platform} {credential}{popup}影响{signing}',
      '为什么{platform} {signing}总是要{credential}',
    ],
    expect: ['macos-credential-prompts'],
    reject: [],
    negativePrompts: [
      'Windows 安装包签名时弹出凭证框',
      '网页登录密码弹窗一直出现',
      'Android signing credential dialog keeps appearing',
    ],
  },
  'git-multi-device-sync': {
    concepts: {
      action:   ['换', '切换', '迁移', '搬', 'switch', 'move', 'transfer'],
      device:   ['设备', '电脑', '机器', 'device', 'machine', 'computer', 'Mac'],
      context:  ['继续开发', '同步仓库', '继续写代码', 'sync the repo', 'continue development'],
    },
    templates: [
      '我要{action}到另一台{device} {context}',
      '{action} {device}后{context}',
      '在另一台{device}上{context}',
      '换了一台{device}怎么{context}',
    ],
    expect: ['git-multi-device-sync'],
    reject: [],
    negativePrompts: [
      '把照片搬到另一台电脑',
      '换电脑继续写小说',
      'move my music to another device',
    ],
  },
  'ios-live-preview-ui-iteration': {
    concepts: {
      tool:    ['Xcode', 'SwiftUI', 'iOS', 'iPhone', 'iPad'],
      action:  ['预览', 'preview', 'Canvas', '画布'],
      target:  ['界面', '样式', 'UI', '视图', 'view', '屏幕', '组件'],
      verb:    ['迭代', '调整', '修改', 'iterate', 'adjust', 'tweak', '改'],
    },
    templates: [
      '用{tool} {verb}这个{target}的{action}',
      '{tool} {action}里{verb}{target}',
      '在{tool}里{verb}{target}并查看{action}',
    ],
    expect: ['ios-live-preview-ui-iteration'],
    reject: [],
    negativePrompts: [
      '在 HTML Canvas 里修改游戏界面',
      '制作 App Preview 商店预览视频',
      'adjust the website UI preview',
    ],
  },
  'idle-resource-maintenance': {
    concepts: {
      resource: ['模拟器', 'Simulator', 'DerivedData', '编译产物', '构建缓存', 'dist', 'coverage'],
      action:   ['清理', '清掉', '删除', '释放', '回收', 'clean', 'free', 'purge'],
      target:   ['磁盘', '空间', '内存', 'disk', 'space', 'memory', ''],
    },
    templates: [
      '{action}闲置的{resource}释放{target}',
      '{resource}太多了{action}一下释放{target}',
      '{action}{resource}腾出{target}',
      '闲置{resource}{action}掉',
    ],
    expect: ['idle-resource-maintenance'],
    reject: [],
    negativePrompts: [
      '删除用户文档释放磁盘空间',
      '清理相册释放手机内存',
      'delete archived invoices to free space',
    ],
  },
  'web-payment-integration': {
    concepts: {
      surface:  ['网站', 'Web app', 'SaaS', '网页应用'],
      action:   ['修复', '调试', '排查', 'fix', 'debug', '解决'],
      payment:  ['支付', '付款', '收款', 'payment', 'checkout', 'billing', '结算'],
      issue:    ['回调', '报错', '失败', '出错', '异常', '故障', 'callback', 'webhook', 'error'],
    },
    templates: [
      '{action} {surface}的{payment}{issue}',
      '{surface}的{payment}{issue}需要{action}',
      '{surface} {payment}{issue}了',
      '{action} {surface} {payment}{issue}的问题',
    ],
    expect: ['web-payment-integration'],
    reject: [],
    negativePrompts: [
      '修复 iOS StoreKit 内购失败',
      'RevenueCat payment callback failed',
      'Android 应用商店付款报错',
    ],
  },
  'short-story-docx-output': {
    concepts: {
      content:  ['短篇故事', '短篇小说', '故事', '小说', 'short story', 'short web novel', 'fiction manuscript'],
      format:   ['docx', 'Word', 'word文档'],
      action:   ['导出', '输出', '生成', '保存', 'export', 'save'],
    },
    templates: [
      '把这篇{content} {action}成{format}',
      '{action} {content}为{format}',
      '{content} 转{format}',
      '帮我{action} {content}到{format}',
    ],
    expect: ['short-story-docx-output'],
    reject: [],
    negativePrompts: [
      '把产品需求文档保存成 Word',
      'export the user story to Word',
      '把品牌故事整理成网页',
    ],
  },
};

// ---------------------------------------------------------------------------
// Combinatorial expansion
// ---------------------------------------------------------------------------
function expandTemplate(template, concepts) {
  const slots = [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (slots.length === 0) return [template];
  let results = [''];
  for (const slot of slots) {
    const synonyms = concepts[slot];
    if (!synonyms) throw new Error(`Unknown slot {${slot}} in template: ${template}`);
    const next = [];
    for (const prefix of results) {
      for (const syn of synonyms) {
        next.push(prefix + syn);
      }
    }
    results = next;
  }
  // Reassemble: we need to substitute slots in order
  const final = [];
  for (const combo of combineSlots(slots, concepts)) {
    let s = template;
    for (let i = 0; i < slots.length; i++) {
      s = s.replace(`{${slots[i]}}`, combo[i]);
    }
    final.push(s);
  }
  return final;
}

function combineSlots(slots, concepts) {
  let combos = [[]];
  for (const slot of slots) {
    const syns = concepts[slot];
    const next = [];
    for (const c of combos) {
      for (const s of syns) {
        next.push([...c, s]);
      }
    }
    combos = next;
  }
  return combos;
}

// ---------------------------------------------------------------------------
// Probe execution
// ---------------------------------------------------------------------------
function runProbe(root, nodeIds) {
  const results = [];
  const ids = nodeIds || Object.keys(PROBE_MATRIX);
  for (const nodeId of ids) {
    const config = PROBE_MATRIX[nodeId];
    if (!config) {
      results.push({ nodeId, error: `no probe matrix entry for ${nodeId}` });
      continue;
    }
    const prompts = new Set();
    for (const tmpl of config.templates) {
      for (const p of expandTemplate(tmpl, config.concepts)) {
        // Skip prompts that are just connectors with no content
        if (p.replace(/\s/g, '').length < 3) continue;
        // Insert space at English-Chinese boundaries for realistic phrasing
        const cleaned = p
          .replace(/([a-zA-Z])([\u4e00-\u9fff])/g, '$1 $2')
          .replace(/([\u4e00-\u9fff])([a-zA-Z])/g, '$1 $2')
          .trim();
        // Skip prompts with duplicate adverbs (e.g. "一直弹...一直弹")
        const adverbs = (cleaned.match(/一直弹|老是弹|不断弹|反复弹/g) || []);
        if (new Set(adverbs).size < adverbs.length) continue;
        prompts.add(cleaned);
      }
    }
    const promptList = [...prompts];
    const matched = [];
    const missed = [];
    const falsePositives = [];
    for (const prompt of promptList) {
      const result = routeFractalContext(root, { prompt });
      const routeIds = result.routes.map((r) => r.id);
      const isExpected = config.expect.length === 0 || config.expect.every((id) => routeIds.includes(id));
      const hasRejected = config.reject.length > 0 && config.reject.some((id) => routeIds.includes(id));
      if (hasRejected) {
        falsePositives.push({ prompt, routes: routeIds });
      } else if (isExpected) {
        matched.push(prompt);
      } else {
        missed.push({ prompt, routes: routeIds });
      }
    }
    const negativeFailures = [];
    const negativePassed = [];
    for (const prompt of config.negativePrompts || []) {
      const result = routeFractalContext(root, { prompt });
      const routeIds = result.routes.map((r) => r.id);
      if (config.expect.some((id) => routeIds.includes(id))) {
        negativeFailures.push({ prompt, routes: routeIds });
      } else {
        negativePassed.push(prompt);
      }
    }
    results.push({
      nodeId,
      totalPrompts: promptList.length,
      eligiblePrompts: promptList.length,
      matched: matched.length,
      missed: missed,
      falsePositives,
      negativePrompts: (config.negativePrompts || []).length,
      negativePassed: negativePassed.length,
      negativeFailures,
      matchRate: promptList.length > 0 ? matched.length / promptList.length : 0,
      eligibleRecall: promptList.length > 0 ? matched.length / promptList.length : 0,
      negativeSpecificity: (config.negativePrompts || []).length > 0
        ? negativePassed.length / config.negativePrompts.length
        : 1,
    });
  }
  return results;
}

function parseArgs(argv) {
  const args = { root: defaultRoot, json: false, node: null };
  const values = [...argv];
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--root') args.root = path.resolve(values.shift());
    else if (token === '--json') args.json = true;
    else if (token === '--node') args.node = values.shift();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function usage() {
  return `routing-generative-probe.mjs

Usage:
  node scripts/routing-generative-probe.mjs [--root <devrules>] [--node <id>] [--json]

Combinatorial generative probe for routing activation quality. Expands an
in-scope synonym matrix into eligible positive prompts, reports recall misses,
and checks nearby out-of-scope prompts for false activation.

Unlike the static benchmark corpus, the probe exercises a combinatorial input
space wider than the node's declared promptPatterns while preserving each
route's scope boundary. Ambiguous phrases are measured as negatives instead
of being mislabeled as recall failures.
`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage() + '\n');
    return;
  }
  const nodeIds = args.node ? [args.node] : null;
  const results = runProbe(args.root, nodeIds);
  if (args.json) {
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
    return;
  }
  for (const r of results) {
    if (r.error) {
      process.stdout.write(`[${r.nodeId}] ERROR: ${r.error}\n`);
      continue;
    }
    const pct = (r.matchRate * 100).toFixed(0);
    process.stdout.write(
      `\n[${r.nodeId}] ${r.matched}/${r.totalPrompts} matched (${pct}%)\n`,
    );
    if (r.missed.length > 0) {
      process.stdout.write(`  MISSED (${r.missed.length}):\n`);
      for (const m of r.missed) {
        process.stdout.write(`    "${m.prompt}" -> [${m.routes.join(', ')}]\n`);
      }
    }
    if (r.falsePositives.length > 0) {
      process.stdout.write(`  FALSE POSITIVES (${r.falsePositives.length}):\n`);
      for (const f of r.falsePositives) {
        process.stdout.write(`    "${f.prompt}" -> [${f.routes.join(', ')}]\n`);
      }
    }
    const specificity = (r.negativeSpecificity * 100).toFixed(0);
    process.stdout.write(
      `  NEGATIVE SPECIFICITY: ${r.negativePassed}/${r.negativePrompts} (${specificity}%)\n`,
    );
    if (r.negativeFailures.length > 0) {
      for (const f of r.negativeFailures) {
        process.stdout.write(`    FALSE ACTIVATION: "${f.prompt}" -> [${f.routes.join(', ')}]\n`);
      }
    }
  }
}

export { runProbe, PROBE_MATRIX };

// Only run main when executed directly, not when imported by selftest
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
