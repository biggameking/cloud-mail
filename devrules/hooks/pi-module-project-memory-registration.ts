import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerProjectMemoryExtension from './pi-project-memory-extension.ts';

export default function registerProjectMemoryModule(pi: ExtensionAPI) {
  return registerProjectMemoryExtension(pi);
}
