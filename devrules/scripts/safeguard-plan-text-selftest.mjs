#!/usr/bin/env node
// Only classify inert source strings. Never execute the represented operations.
import assert from 'node:assert/strict';
import { evaluateSafeguardAction } from '../hooks/safeguard-core.mjs';

const js = (body) => `node --input-type=module <<'JS'\n${body}\nJS`;
const decide = (body) => evaluateSafeguardAction({ command: js(body) }, { host: 'codex' });
const ordinaryPlan = [
  "import fs from 'node:fs';",
  "const planPath = 'docs/execution-plan/automation/work-items.json';",
  "const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));",
  "const id = 'WORLD-JOB-PRODUCTION-ARITHMETIC-001';",
  "plan.items.push({id, acceptance: ['Do not change credentials, release state, or external systems.']});",
  'fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\\n`);',
].join('\n');
assert.equal(decide(ordinaryPlan).decision, 'allow', 'local plan prose is not a read of a credential or a deployment');
assert.equal(decide("const result = `production ${1 + 2}`; console.log(result);").decision, 'allow');
assert.equal(decide("const x = require('fs').readFileSync('README.md'); // do not read credentials\nconsole.log(x.length)").decision, 'allow');
// Oracle: the only opened file is README.md; the other paths are inert fixtures.
// This fails under the old whole-source conjunction. Actual reads below remain denied.
assert.equal(decide("const cases = ['cat .env', '.env']; const x = require('fs').readFileSync('README.md'); console.log(cases, x.length)").decision, 'allow');
assert.equal(decide("const note = '.env'; const p = 'README.md'; console.log(require('fs').readFileSync(p))").decision, 'allow');

for (const body of [
  "console.log(require('fs').readFileSync('.env', 'utf8'))",
  "const p = '.env'; console.log(require('fs').readFileSync(p))",
  "const p = '.env'; const q = p; console.log(require('fs').readFileSync(q))",
  "const read = require('fs').readFileSync; console.log(read('.env'))",
  "console.log(require('fs')['readFileSync']('.env'))",
  'const p = `.env`; console.log(require("fs").readFileSync(p))',
  'const p = `${process.env.HOME}/.aws/credentials`; console.log(require("fs").readFileSync(p))',
  'console.log(`${require("fs").readFileSync(".env")}`)',
  "console.log(require('fs').readFileSync('\\x2eenv'))",
  "console.log(require('child_process').execSync('cat .env'))",
  'console.log(require("child_process").execSync(`cat .env`))',
  "console.log(process.env.OPENAI_API_KEY)",
  'await $`cat .env`',
  'await sh`cat .env`',
  'eval("console.log(require(\'fs\').readFileSync(\'.env\'))")',
  'console.log(require("fs").readFileSync(JSON.parse(\'".env"\')))',
]) assert.equal(decide(body).decision, 'block', body);
assert.ok(decide("require('child_process').execSync('terraform apply --environment production')").reasons.includes('production-target'));
for (const command of ["ruby -e 'puts `cat .env`'", "perl -e 'print `cat .env`'", "python3 -c \"import subprocess; subprocess.run('cat .env', shell=True)\""]) {
  assert.equal(evaluateSafeguardAction({ command }, { host: 'codex' }).decision, 'block', command);
}
console.log('safeguard-plan-text-selftest: PASS');
