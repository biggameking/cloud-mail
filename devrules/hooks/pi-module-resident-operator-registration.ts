import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerResidentHeartbeat from './pi-resident-heartbeat-extension.ts';

/**
 * Pi-side projection of the resident operator module: the presence heartbeat
 * bridge only. Discovery, eligibility, budgets and adoption stay in the
 * `devrules resident` CLI and its device-local scheduler.
 */
export default function registerResidentOperatorModule(pi: ExtensionAPI) {
  return registerResidentHeartbeat(pi);
}
