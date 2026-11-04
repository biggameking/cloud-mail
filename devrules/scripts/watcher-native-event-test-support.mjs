import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Import the actual non-UI native event constructors, not handwritten status
// or acceptance-profile fixtures. Unused UI/continuation dispatch is explicitly
// unavailable in this focused projection; accidentally calling it fails.
export async function nativeEventFixture(temporaryRoot) {
  const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devrules-lib', 'goal');
  const target = path.join(temporaryRoot, 'native-events');
  await fs.mkdir(target);
  for (const file of ['event-creators.mjs', 'state-machine-support.mjs', 'contract.mjs',
    'evidence-gate.mjs', 'strict-claims.mjs', 'managed-run.mjs', 'progress-guard.mjs']) {
    await fs.copyFile(path.join(source, file), path.join(target, file));
  }
  await fs.writeFile(path.join(target, 'continuation.mjs'), [
    "export const createGoalProgressObservedEvent = () => { throw new Error('fixture does not dispatch continuation'); };",
    "export const ticketIsCurrent = () => { throw new Error('fixture does not dispatch continuation'); };",
  ].join('\n') + '\n');
  await fs.writeFile(path.join(target, 'ui-acceptance.mjs'),
    "export const compileUiAcceptanceMatrix = () => { throw new Error('fixture does not supply UI evidence'); };\n");
  return import(pathToFileURL(path.join(target, 'event-creators.mjs')).href);
}
