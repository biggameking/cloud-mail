// Quote-aware shell segmentation for the Safeguard kernel. Pattern checks run
// on what the shell will execute, not on raw command text: heredoc bodies fed
// to a non-executing program, interpreter code strings, and message arguments
// are data. Command substitutions, `sh -c` strings, shell heredocs and strings
// piped into a shell are parsed again as commands.

import { JAVASCRIPT_INTERPRETERS, javascriptHasTaggedTemplate } from './safeguard-javascript-literals.mjs';

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell']);
const INTERPRETERS = new Set(['node', 'python', 'python3', 'ruby', 'perl', 'php', 'deno', 'bun', 'osascript']);
const INTERPRETER_CODE_FLAGS = new Set(['-c', '-e', '--eval', '-p', '--print', '-r']);
const WRAPPERS = new Set(['sudo', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'timeout', 'xargs', 'stdbuf', 'caffeinate']);
// Programs that treat a quoted multi-word argument as text, never as a command.
const TEXT_ARGUMENT_PROGRAMS = new Set(['echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'git', 'gh', 'jq', 'yq', 'devrules', 'test', '[', '[[']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}', 'time']);
// Interpreter code that hands a string to a shell is shell text again.
const CODE_RUNS_SHELL = /\b(?:system|popen|exec(?:Sync|File|FileSync)?|spawn(?:Sync)?|subprocess|child_process|Open3|shell_exec|passthru|proc_open|Deno\.Command|Bun\.spawn|do shell script)\b|`/;
// JS backticks are template literals; Ruby/Perl/PHP backticks execute a shell.
const JAVASCRIPT_RUNS_SHELL = /\b(?:system|popen|exec(?:Sync|File|FileSync)?|spawn(?:Sync)?|subprocess|child_process|Deno\.Command|Bun\.spawn)\b/;
const MAX_DEPTH = 8;

function word() {
  return { value: '', raw: '', quoted: false, refs: [], substitutions: [] };
}

function variableRefs(text, into) {
  for (const match of text.matchAll(/\$\{?([A-Za-z_][A-Za-z0-9_]*)/g)) into.push(match[1]);
  for (const match of text.matchAll(/\$[eE][nN][vV]:([A-Za-z_][A-Za-z0-9_]*)/g)) into.push(`env:${match[1]}`);
  for (const match of text.matchAll(/%([A-Za-z_][A-Za-z0-9_]*)%/g)) into.push(`env:${match[1]}`);
}

// Returns the index just after the character that closes `open` at `start`.
function closingIndex(text, start, open, close) {
  let depth = 0;
  let quote = '';
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (character === '\\' && quote !== "'") {
      index += 1;
      continue;
    }
    if (quote) {
      if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === open) depth += 1;
    else if (character === close) {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

function tokenize(command) {
  const segments = [];
  const heredocs = [];
  let segment = { words: [], redirects: [], separator: '', heredocs: [] };
  let current = word();
  let pendingRedirect = '';
  let complete = true;

  const finishWord = () => {
    if (!current.raw) return;
    if (pendingRedirect) {
      segment.redirects.push({ op: pendingRedirect, target: current });
      pendingRedirect = '';
    } else {
      segment.words.push(current);
    }
    current = word();
  };
  const finishSegment = (separator) => {
    finishWord();
    segment.separator = separator;
    if (segment.words.length || segment.redirects.length || segment.heredocs.length) segments.push(segment);
    segment = { words: [], redirects: [], separator: '', heredocs: [] };
  };
  const substitution = (text) => {
    current.substitutions.push(text);
  };

  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    const next = command[index + 1];
    if (character === '\\') {
      if (index + 1 >= command.length) {
        complete = false;
        break;
      }
      if (next !== '\n') {
        current.value += next;
        current.raw += character + next;
      }
      index += 1;
      continue;
    }
    if (character === "'") {
      const end = command.indexOf("'", index + 1);
      if (end < 0) {
        complete = false;
        current.value += command.slice(index + 1);
        current.raw += command.slice(index);
        break;
      }
      current.value += command.slice(index + 1, end);
      current.raw += command.slice(index, end + 1);
      current.quoted = true;
      index = end;
      continue;
    }
    if (character === '"') {
      let end = index + 1;
      let inner = '';
      for (; end < command.length && command[end] !== '"'; end += 1) {
        if (command[end] === '\\' && end + 1 < command.length) {
          inner += command[end + 1];
          end += 1;
        } else if (command[end] === '$' && command[end + 1] === '(') {
          const close = closingIndex(command, end + 1, '(', ')');
          if (close < 0) break;
          substitution(command.slice(end + 2, close - 1));
          inner += command.slice(end, close);
          end = close - 1;
        } else if (command[end] === '`') {
          const close = command.indexOf('`', end + 1);
          if (close < 0) break;
          substitution(command.slice(end + 1, close));
          inner += command.slice(end, close + 1);
          end = close;
        } else {
          inner += command[end];
        }
      }
      if (end >= command.length) complete = false;
      variableRefs(inner, current.refs);
      current.value += inner;
      current.raw += command.slice(index, end + 1);
      current.quoted = true;
      index = end;
      continue;
    }
    if ((character === '$' || character === '<' || character === '>') && next === '(') {
      if (character !== '$' && current.raw) finishWord();
      const close = closingIndex(command, index + 1, '(', ')');
      if (close < 0) {
        complete = false;
        break;
      }
      const inner = command.slice(index + 2, close - 1);
      substitution(inner.startsWith('(') ? inner.slice(1, -1) : inner);
      current.value += command.slice(index, close);
      current.raw += command.slice(index, close);
      index = close - 1;
      continue;
    }
    if (character === '`') {
      const close = command.indexOf('`', index + 1);
      if (close < 0) {
        complete = false;
        break;
      }
      substitution(command.slice(index + 1, close));
      current.value += command.slice(index, close + 1);
      current.raw += command.slice(index, close + 1);
      index = close;
      continue;
    }
    if (character === '#' && !current.raw) {
      const end = command.indexOf('\n', index);
      index = end < 0 ? command.length : end - 1;
      continue;
    }
    if (character === '<' && next === '<' && command[index + 2] !== '<') {
      finishWord();
      let cursor = index + 2;
      const stripTabs = command[cursor] === '-';
      if (stripTabs) cursor += 1;
      while (command[cursor] === ' ' || command[cursor] === '\t') cursor += 1;
      const match = /^(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|<>()]+))/.exec(command.slice(cursor));
      if (!match) {
        complete = false;
        break;
      }
      const delimiter = match[1] ?? match[2] ?? match[3];
      const heredoc = { delimiter, stripTabs, literal: match[1] !== undefined || match[2] !== undefined || match[0].startsWith('\\'), body: null };
      segment.heredocs.push(heredoc);
      heredocs.push(heredoc);
      index = cursor + match[0].length - 1;
      continue;
    }
    if (character === '\n') {
      // Heredoc bodies start on the line after their operator.
      finishWord();
      let cursor = index + 1;
      for (const heredoc of heredocs.filter((entry) => entry.body === null)) {
        const lines = [];
        let closed = false;
        while (cursor <= command.length) {
          const end = command.indexOf('\n', cursor);
          const line = command.slice(cursor, end < 0 ? command.length : end);
          cursor = end < 0 ? command.length + 1 : end + 1;
          if ((heredoc.stripTabs ? line.replace(/^\t+/, '') : line) === heredoc.delimiter) {
            closed = true;
            break;
          }
          lines.push(line);
        }
        heredoc.body = lines.join('\n');
        if (!closed) complete = false;
      }
      if (cursor !== index + 1) index = Math.min(cursor, command.length) - 1;
      finishSegment('\n');
      continue;
    }
    if (character === '|' || character === '&' || character === ';') {
      if (character === '&' && next === '>') {
        finishWord();
        pendingRedirect = '&>';
        index += 1;
        if (command[index + 1] === '>') index += 1;
        continue;
      }
      if (character === '&' && current.raw && /^\d*>$/.test(current.raw)) {
        current.raw += character;
        continue;
      }
      const pair = character + (next || '');
      const separator = ['||', '&&', ';;', '|&'].includes(pair) ? pair : character;
      if (separator.length === 2) index += 1;
      finishSegment(separator);
      continue;
    }
    if (character === '(' || character === ')') {
      finishSegment(character);
      continue;
    }
    if (character === '<' || character === '>') {
      const fd = /^\d+$/.test(current.raw) && !current.quoted ? current.raw : '';
      if (fd) current = word();
      else finishWord();
      let op = character;
      if (next === '>' || next === '&' || (character === '<' && next === '<')) {
        op += next;
        index += 1;
      }
      if (command[index + 1] === '|') index += 1;
      if (op === '<<') op = '<<<';
      if (op.endsWith('&')) {
        // `2>&1` duplicates a descriptor; it names no file.
        const target = /^\s*(\d+|-)/.exec(command.slice(index + 1));
        if (target) index += target[0].length;
        continue;
      }
      pendingRedirect = fd + op;
      continue;
    }
    if (/\s/.test(character)) {
      finishWord();
      continue;
    }
    if (character === '$') {
      const match = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)|^\$[eE][nN][vV]:([A-Za-z_][A-Za-z0-9_]*)/.exec(command.slice(index));
      if (match) current.refs.push(match[1] || `env:${match[2]}`);
    }
    if (character === '%') {
      const match = /^%([A-Za-z_][A-Za-z0-9_]*)%/.exec(command.slice(index));
      if (match) current.refs.push(`env:${match[1]}`);
    }
    current.value += character;
    current.raw += character;
  }
  if (heredocs.some((entry) => entry.body === null)) complete = false;
  finishSegment('');
  return { segments, complete };
}

function basename(value) {
  return String(value || '').split(/[\\/]/).pop().toLowerCase();
}

// Separates the executed program from wrappers, keywords and assignments.
function resolveProgram(words) {
  const assignments = [];
  let index = 0;
  while (index < words.length) {
    const text = words[index].value;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index].raw)) {
      assignments.push(words[index]);
      index += 1;
    } else if (KEYWORDS.has(text)) {
      index += 1;
    } else if (WRAPPERS.has(basename(text))) {
      const wrapper = basename(text);
      index += 1;
      while (index < words.length && (words[index].value.startsWith('-')
        || (wrapper === 'timeout' && /^\d/.test(words[index].value))
        || (wrapper === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index].raw)))) {
        if (wrapper === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index].raw)) assignments.push(words[index]);
        index += 1;
      }
    } else {
      break;
    }
  }
  return { assignments, programWord: words[index] || null, args: words.slice(index + 1) };
}

function codeFlagValue(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (INTERPRETER_CODE_FLAGS.has(args[index].value) && args[index + 1]) return { flagIndex: index, code: args[index + 1] };
    const inline = /^--(?:eval|print)=(.*)$/s.exec(args[index].value);
    if (inline) return { flagIndex: index, code: { ...args[index], value: inline[1] } };
  }
  return null;
}

// Message arguments are prose for a commit, tag, PR or issue.
function messageArgIndexes(program, args) {
  const indexes = new Set();
  const operation = args.find((arg) => !arg.value.startsWith('-'))?.value || '';
  const flags = program === 'git' && ['commit', 'tag', 'notes', 'stash', 'merge'].includes(operation)
    ? new Set(['-m', '--message'])
    : program === 'gh' ? new Set(['-t', '--title', '-b', '--body']) : null;
  if (!flags) return indexes;
  args.forEach((arg, index) => {
    if (flags.has(arg.value) && args[index + 1]) indexes.add(index + 1);
    if (/^--(?:message|title|body)=/.test(arg.value)) indexes.add(index);
  });
  return indexes;
}

export function parseShellCommand(command, depth = 0) {
  const text = String(command || '');
  const { segments: rawSegments, complete } = tokenize(text);
  const segments = [];
  let incomplete = !complete;
  const nested = (source, origin) => {
    if (!source || depth >= MAX_DEPTH) {
      if (source) incomplete = true;
      return;
    }
    const inner = parseShellCommand(source, depth + 1);
    if (!inner.complete) incomplete = true;
    for (const entry of inner.segments) segments.push({ ...entry, origin: entry.origin === 'command' ? origin : entry.origin });
  };

  rawSegments.forEach((raw, position) => {
    const { assignments, programWord, args } = resolveProgram(raw.words);
    const program = basename(programWord?.value);
    // `printf '...' | sh` runs the printed text; a shell given a script file
    // or `-c` string does not read commands from the pipe.
    const receiver = raw.separator === '|' && rawSegments[position + 1]
      ? resolveProgram(rawSegments[position + 1].words) : null;
    const feedsShell = Boolean(receiver) && SHELLS.has(basename(receiver.programWord?.value))
      && !receiver.args.some((arg) => !arg.value.startsWith('-') || /^-[a-z]*c/i.test(arg.value));

    const dataWords = new Set();
    const codeStrings = [];
    let shellString = '';
    const safeguardRun = program === 'devrules'
      && args[0]?.value === 'safeguard'
      && args[1]?.value === 'run';
    const credentialExec = program === 'devrules'
      && args[0]?.value === 'services'
      && args[1]?.value === 'credential'
      && args[2]?.value === 'exec';
    if (safeguardRun) {
      // The wrapper executes one explicit child after `--`; analyze that child
      // as code instead of treating its argv as filesystem operands.
      for (const arg of args.slice(0, 2)) dataWords.add(arg);
      const separatorIndex = args.findIndex((arg) => arg.value === '--');
      if (separatorIndex >= 0) {
        const childArgs = args.slice(separatorIndex + 1);
        for (const arg of args.slice(separatorIndex)) dataWords.add(arg);
        if (childArgs.length) nested(childArgs.map((arg) => arg.raw).join(' '), 'safeguard-run-child');
      }
    } else if (credentialExec) {
      // These are DevRules subcommand words, not filesystem operands. Keep
      // path-valued options visible to the normal path checks, and parse the
      // child only when --apply means the wrapper will actually execute it.
      for (const arg of args.slice(0, 3)) dataWords.add(arg);
      const separatorIndex = args.findIndex((arg) => arg.value === '--');
      if (separatorIndex >= 0) {
        const parentOptions = args.slice(0, separatorIndex);
        const childArgs = args.slice(separatorIndex + 1);
        for (const arg of args.slice(separatorIndex)) dataWords.add(arg);
        if (parentOptions.some((arg) => arg.value === '--apply') && childArgs.length) {
          nested(childArgs.map((arg) => arg.raw).join(' '), 'credential-exec-child');
        }
      }
    }
    if (SHELLS.has(program)) {
      const flag = args.findIndex((arg) => /^-[a-z]*c[a-z]*$/i.test(arg.value) || arg.value === '-Command');
      if (flag >= 0 && args[flag + 1]) {
        shellString = args[flag + 1].value;
        dataWords.add(args[flag + 1]);
      }
    } else if (program === 'eval') {
      shellString = args.map((arg) => arg.value).join(' ');
      args.forEach((arg) => dataWords.add(arg));
    } else if (INTERPRETERS.has(program)) {
      const code = codeFlagValue(args);
      if (code) {
        codeStrings.push(code.code.value);
        dataWords.add(code.code);
        if (code.code !== args[code.flagIndex]) dataWords.add(args[code.flagIndex + 1]);
      }
    }
    for (const index of messageArgIndexes(program, args)) dataWords.add(args[index]);
    if (feedsShell) {
      for (const arg of args) if (arg.quoted) nested(arg.value, 'piped-shell');
    } else if (TEXT_ARGUMENT_PROGRAMS.has(program)
      || (INTERPRETERS.has(program) && !codeStrings.length && args.some((arg) => !arg.value.startsWith('-')))) {
      // Arguments of a script run from a file are data for that script.
      for (const arg of args) if (arg.quoted && /\s/.test(arg.value)) dataWords.add(arg);
    }

    const heredocBodies = [];
    for (const heredoc of raw.heredocs) {
      if (heredoc.body === null) continue;
      if (SHELLS.has(program) && !shellString) nested(heredoc.body, 'shell-heredoc');
      else if (INTERPRETERS.has(program) && !codeStrings.length) codeStrings.push(heredoc.body);
      else heredocBodies.push(heredoc);
      if (!heredoc.literal) {
        const substitutions = [];
        for (const match of heredoc.body.matchAll(/\$\(/g)) {
          const close = closingIndex(heredoc.body, match.index + 1, '(', ')');
          if (close > 0) substitutions.push(heredoc.body.slice(match.index + 2, close - 1));
        }
        for (const match of heredoc.body.matchAll(/`([^`]*)`/g)) substitutions.push(match[1]);
        substitutions.forEach((source) => nested(source, 'substitution'));
      }
    }
    for (const redirect of raw.redirects) {
      if (redirect.op.endsWith('<<<')) {
        if (SHELLS.has(program)) nested(redirect.target.value, 'shell-heredoc');
        else if (INTERPRETERS.has(program)) codeStrings.push(redirect.target.value);
      }
    }
    if (shellString) nested(shellString, 'shell-string');
    const shellCalls = JAVASCRIPT_INTERPRETERS.has(program) ? JAVASCRIPT_RUNS_SHELL : CODE_RUNS_SHELL;
    for (const code of codeStrings) {
      if (shellCalls.test(code) || (JAVASCRIPT_INTERPRETERS.has(program) && javascriptHasTaggedTemplate(code))) {
        nested(code, 'interpreter-shell');
      }
    }

    const visible = raw.words.filter((entry) => !dataWords.has(entry)).map((entry) => entry.raw);
    segments.push({
      origin: 'command',
      program,
      programWord,
      assignments,
      args,
      redirects: raw.redirects,
      separator: raw.separator,
      dataWords,
      codeStrings,
      heredocs: heredocBodies,
      // What the shell executes, with data arguments removed.
      text: [...visible, ...raw.redirects.map((redirect) => `${redirect.op} ${redirect.target.raw}`)].join(' '),
    });
    for (const entry of [...raw.words, ...raw.redirects.map((redirect) => redirect.target)]) {
      for (const source of entry.substitutions) nested(source, 'substitution');
    }
  });
  return { segments, complete: !incomplete };
}

// Joins executed segments back into one line for lexical policy patterns.
export function executedCommandText(parsed) {
  return parsed.segments.map((segment) => `${segment.text} ${['', '\n', '(', ')'].includes(segment.separator) ? ';' : segment.separator}`).join(' ');
}
