// Shared, host-neutral contract for DevRules browser and desktop automation.
// Every Agent adapter (CLI, Pi tools, Skills) consumes these values; none of them
// redefines limits, operation names, or the irreversible-action boundary.

export const COMPUTER_USE_SCHEMA_VERSION = 1;

export const BROWSER_OPERATIONS = Object.freeze([
  'status', 'open', 'navigate', 'snapshot', 'click', 'type', 'select', 'press', 'scroll',
  'screenshot', 'text', 'evaluate', 'back', 'forward', 'reload', 'wait', 'tabs', 'tab', 'close-tab', 'stop',
]);

export const DESKTOP_OPERATIONS = Object.freeze([
  'status', 'apps', 'focus', 'snapshot', 'press', 'set-value', 'click', 'type', 'key', 'scroll', 'screenshot',
]);

export const GOAL_OPERATIONS = Object.freeze([
  'CLICK', 'TYPE_TEXT', 'SELECT', 'PRESS_ENTER', 'SCROLL_DOWN', 'SCROLL_UP', 'WAIT', 'DONE', 'BLOCKED',
]);

export const LIMITS = Object.freeze({
  maxGoalSteps: 60,
  defaultGoalSteps: 25,
  maxDecisionTargets: 80,
  maxSnapshotElements: 400,
  defaultSnapshotElements: 150,
  maxTextChars: 40_000,
  defaultTextChars: 4_000,
  maxTypeChars: 20_000,
  navigationTimeoutMs: 30_000,
});

// App identities whose UI holds credentials or system security state. The desktop
// kernel refuses to drive them; the user operates them directly.
export const DESKTOP_DENIED_APPS = Object.freeze([
  'com.apple.keychainaccess',
  'com.apple.Passwords',
  'com.apple.systempreferences',
  'com.apple.SecurityAgent',
  'com.1password.1password',
  'com.agilebits.onepassword7',
  'com.bitwarden.desktop',
  'com.lastpass.lastpassmacdesktop',
  'com.dashlane.dashlanephonefinal',
]);

// A fast goal loop runs without per-step review by the calling Agent, so it stops
// before a target whose visible name signals an irreversible or outward effect.
const IRREVERSIBLE_PATTERN = new RegExp([
  '\\b(pay|payment|purchase|buy|checkout|place order|order now|subscribe|donate|transfer|withdraw)\\b',
  '\\b(send|post|publish|tweet|share|submit|confirm|delete|remove|erase|destroy|uninstall|revoke|merge|deploy)\\b',
  '\\b(sign up|create account|accept terms|agree)\\b',
  '(付款|支付|购买|下单|结算|订阅|转账|提现|发送|发布|发表|提交|确认|删除|移除|清空|注销|卸载|合并|部署|注册|同意)',
].join('|'), 'i');

export class ComputerUseError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ComputerUseError';
    this.code = code;
    this.details = details;
  }
}

export function fail(code, message, details) {
  throw new ComputerUseError(code, message, details);
}

export function isIrreversibleLabel(label) {
  return IRREVERSIBLE_PATTERN.test(String(label || ''));
}

export function boundedInteger(value, { name, min, max, fallback }) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    fail('invalid-argument', `${name} must be an integer between ${min} and ${max}`);
  }
  return number;
}

export function requiredString(value, name, max = 4_096) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    fail('invalid-argument', `${name} must be a non-empty string of at most ${max} characters`);
  }
  return value;
}

export function errorResult(error, operation) {
  if (error instanceof ComputerUseError) {
    return { schemaVersion: COMPUTER_USE_SCHEMA_VERSION, status: 'error', operation, code: error.code, message: error.message, ...error.details };
  }
  return {
    schemaVersion: COMPUTER_USE_SCHEMA_VERSION,
    status: 'error',
    operation,
    code: 'unexpected',
    message: error instanceof Error ? error.message : String(error),
  };
}

export function okResult(operation, value) {
  return { schemaVersion: COMPUTER_USE_SCHEMA_VERSION, status: 'ok', operation, ...value };
}
