import path from 'node:path';

import {
  currentRuntimeDeviceId,
  projectActiveDeviceId,
  resolveDeviceProfile,
} from '../../hooks/project-portfolio-core.mjs';
import { scanHostedAutomation } from './hosted-automation-scan.mjs';

export async function auditProjectPortfolioActivation(portfolio, options = {}) {
  const runtimeDeviceId = options.runtimeDeviceId || currentRuntimeDeviceId();
  const runtime = resolveDeviceProfile(portfolio, runtimeDeviceId);
  const repositoryPaths = [...new Set(runtime ? portfolio.projects.flatMap((record) => {
    if (record.project.maintenanceStatus !== 'maintained'
      || projectActiveDeviceId(record.project) !== runtime.recordId) return [];
    return (record.project.locations || []).flatMap((location) => (
      location.deviceId === runtime.recordId && location.status === 'active' && path.isAbsolute(location.path)
        ? [path.resolve(location.path)]
        : []
    ));
  }) : [])];
  const repositoryAudits = await Promise.all(repositoryPaths.map(scanHostedAutomation));
  const violations = repositoryAudits.flatMap((audit) => audit.files.map((file) => ({
    repo: audit.repo,
    path: file,
  })));
  return {
    status: violations.length ? 'fail' : runtime ? 'pass' : 'unbound',
    runtimeDeviceId,
    deviceId: runtime?.recordId || '',
    repositoryCount: repositoryAudits.length,
    violationCount: violations.length,
    violations,
  };
}
