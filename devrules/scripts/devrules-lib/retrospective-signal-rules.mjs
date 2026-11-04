export const PRODUCT_INTENT_SIGNAL_RULE = {
  category: 'product-intent',
  owner: 'project-truth-ledger',
  strength: 'direct',
  candidate: false,
  roles: new Set(['user']),
  pattern: /\b(?:i (?:need|want|expect|require)|we (?:need|want|expect|require)|product (?:goal|intent|must|should|needs?)|core requirement|real requirement|intended users?|non-goal|acceptance (?:criterion|expectation)|the goal is)\b|我(?:需要|希望|要求|想要)|我们(?:需要|希望|要求)|产品(?:目标|意图|必须|应该|需要)|核心需求|真实需求|目标是|面向用户|非目标|验收(?:标准|预期)/iu,
};

export const PROJECT_TRUTH_SIGNAL_RULES = [
  {
    category: 'external-fact',
    owner: 'project-truth-ledger',
    strength: 'direct',
    candidate: false,
    roles: new Set(['user']),
    pattern: /\b(?:the fact is|in reality|actually|we no longer have access|account (?:is|was) (?:gone|unavailable)|local(?:ly)? (?:has|contains|keeps?).*data|only i (?:know|can confirm))\b|实际情况(?:是)?|事实上|真实情况(?:是)?|账号.*(?:不在|没了|不可用|没法用|无法使用)|本地.*(?:还有|额外|保留).*数据|只有我.*(?:知道|能确认)/iu,
  },
  {
    category: 'causal-constraint',
    owner: 'project-truth-ledger',
    strength: 'direct',
    candidate: false,
    roles: new Set(['user']),
    pattern: /\b(?:because|due to|the reason (?:is|was)|which means|therefore|so that)\b|因为|原因(?:是|在于)|由于|之所以|这意味着|所以才/iu,
  },
  {
    category: 'user-preference',
    owner: 'project-truth-ledger',
    strength: 'direct',
    candidate: false,
    roles: new Set(['user']),
    pattern: /\b(?:i prefer|we prefer|my preference|our preference|i like .* better|default for me)\b|我(?:更)?偏好|我更喜欢|我的习惯|对我来说默认|我们(?:更)?偏好/iu,
  },
  PRODUCT_INTENT_SIGNAL_RULE,
];

export const USER_GOVERNANCE_SIGNAL_CATEGORIES = new Set([
  'external-fact',
  'causal-constraint',
  'user-preference',
  'product-intent',
  'user-correction',
  'durable-priority',
  'scope-feedback',
  'repeated-manual-work',
]);
