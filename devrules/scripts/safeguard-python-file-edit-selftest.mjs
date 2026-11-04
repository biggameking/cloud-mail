import assert from 'node:assert/strict';
import { evaluateSafeguardAction } from '../hooks/safeguard-core.mjs';
import { pythonFileEditMentionsSensitivePath } from '../hooks/safeguard-python-file-edit.mjs';

const edit = (file) => `from pathlib import Path; p=Path("${file}"); text=p.read_text(); text=text.replace("target.device.key", "device"); p.write_text(text)`;
const publicEdit = edit('src/mobile.rs');
assert.equal(pythonFileEditMentionsSensitivePath(publicEdit), false);
assert.equal(pythonFileEditMentionsSensitivePath(publicEdit.replace('"target.device.key"', "'''let x = target.device.key;\nlet y = x;'''")), false);
const evaluated = evaluateSafeguardAction({ kind: 'shell-command', command: `python3 -c '${publicEdit}'` });
assert.equal(evaluated.decision, 'allow');
for (const code of [
  edit('target.device.key'),
  edit('.env.local'),
  'from pathlib import Path; p=Path("target.device.key"); q=p; text=q.read_text()',
  'from pathlib import Path; text=Path("target.device.key").read_text()',
  publicEdit + '; text=Path("target.device.key").read_text()',
  publicEdit + '; eval("target.device.key")',
  publicEdit.replace('Path("src/mobile.rs")', 'Path(dynamic)'),
  publicEdit + '; unfinished = "target.device.key',
  'from pathlib import Path; Path=custom; text=Path("target.device.key").read_text()',
  'from pathlib import Path; p=Path("target.device.key"); p.replace("src/mobile.rs")',
  'from pathlib import Path; text=Path("target\\u002edevice.key").read_text()',
]) assert.equal(pythonFileEditMentionsSensitivePath(code), true, code);
console.log('PASS: static public-source edits avoid false paths; sensitive, dynamic and incomplete neighbours remain blocked');
