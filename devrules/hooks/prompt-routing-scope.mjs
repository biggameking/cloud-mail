// Lexical routing sees current task evidence, not explicitly excluded work or
// quoted examples. This is deliberately not a general natural-language parser.
// Keep the original prompt for authority, outcome interpretation and tool gates.
// A period ends a sentence only before whitespace/end, not inside a filename,
// URL or version. Keep delimiters separate to preserve receipt offsets.
const CLAUSE = /(?:\.(?!\s|$)|[^，,。；;！？!?\n.])+|[，,。；;！？!?\n]+|\.(?=\s|$)/gu;
const EXCLUSION = /^(?:(?:请(?:帮我)?|帮我|麻烦(?:你|帮我|看下)?|这次|本次|目前|现在|暂时|先|也|并且|而且|另外|但|但是|不过|然而|please|(?:could|can|would) you help(?::)?|help me(?::)?)[，,:：\s]*)*(?:暂不|先不|先别|先不要|不要|无需|无须|不需要|不必|禁止|请勿|别|不涉及|不包含|不进行|不修改|不改变|不改动|不修复|不实施|不编辑|不写入|不执行|不做|不使用|不是(?:要|在|做|让)|并非(?:要|在|做))|^(?:(?:please|for now|this time|also|(?:could|can|would) you help(?::)?|help me(?::)?)\s*)*(?:do not|don't|no need to|without|never|not (?:doing|asking for|working on))\b/iu;
const NEGATED_LIMIT = /^(?:(?:请(?:帮我)?|帮我|麻烦(?:你|帮我|看下)?|这次|本次|目前|现在|暂时|先|please|(?:could|can|would) you help(?::)?|help me(?::)?)[，,:：\s]*)*(?:不要|别|不需要)(?:只|仅|跳过|忽略|省略|漏掉)|^(?:(?:please|(?:could|can|would) you help(?::)?|help me(?::)?)\s*)*(?:do not|don't|never)\s+(?:just|only|skip|omit|ignore)\b/iu;
const OBJECT_EXCLUSION = /(?:不需要|无需|无须|不用|不必)(?:改|修改|改动|调整|重新设计|重做|处理)(?:了|动)?$|不在(?:本次|这次|当前|本任务)?范围(?:内)?$|\b(?:is|are)\s+(?:out of scope|not (?:needed|requested|required))(?:\s+(?:for now|this time))?$/iu;
const HISTORICAL_MISROUTE = /(?:之前|上次|此前|过去|曾经|previously|last time|earlier).{0,100}(?:误路由|误触发|误判|被路由|路由到了|错误地.{0,12}(?:选择|进入)|misrout|wrongly routed|incorrectly selected)/iu;
const EXAMPLE_QUOTE = /(?:错误信息|报错信息|日志内容|error message(?: is)?|log message(?: is)?|例如|比如|举例|示例|测试输入|输入(?:是|为)|原话(?:是|为)|曾(?:经)?说|上次说|example|test input|previously said)\s*[:：]?\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|“[^”]*”|「[^」]*」|『[^』]*』)/giu;

export function scopeRoutingPrompt(prompt, { preserveExclusions = false } = {}) {
  const raw = String(prompt || '');
  const excluded = [];
  const examplesRemoved = raw.replace(EXAMPLE_QUOTE, (whole, offset) => {
    excluded.push({ reason: 'quoted-example', start: offset, end: offset + whole.length });
    return ' '.repeat(whole.length);
  });
  const activePrompt = examplesRemoved.replace(CLAUSE, (clause, offset) => {
    const text = clause.trim();
    const contrast = clause.search(/(?:而是|但是|但要|但请|\bbut(?: instead)?\b)/iu);
    const subject = (contrast >= 0 ? clause.slice(0, contrast) : clause).trim();
    const reason = !preserveExclusions && (EXCLUSION.test(text) || OBJECT_EXCLUSION.test(subject)) && !NEGATED_LIMIT.test(text)
      ? 'explicit-exclusion'
      : HISTORICAL_MISROUTE.test(text) ? 'historical-misroute' : '';
    if (!reason) return clause;
    const pivot = reason === 'explicit-exclusion' ? contrast : -1;
    const end = pivot >= 0 ? pivot : clause.length;
    excluded.push({ reason, start: offset, end: offset + end });
    return ' '.repeat(end) + clause.slice(end);
  });
  return { activePrompt, excluded };
}
