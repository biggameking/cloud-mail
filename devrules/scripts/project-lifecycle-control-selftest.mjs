#!/usr/bin/env node
import { createSelftestHarness } from './devrules-lib/project-lifecycle-control/selftest-harness.mjs';
import { runCoreSelftest } from './devrules-lib/project-lifecycle-control/selftest-core.mjs';
import { runProtectedSelftest } from './devrules-lib/project-lifecycle-control/selftest-protected.mjs';

const harness = await createSelftestHarness();
try {
  const context = await runCoreSelftest(harness);
  await runProtectedSelftest(harness, context);
  console.log(`project lifecycle control selftest: pass (${harness.assertionCount()} assertions)`);
} finally {
  await harness.cleanup();
}
