import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerWebCapabilityExtension from './pi-web-capability-extension.ts';

export default function registerWebAcquisitionModule(pi: ExtensionAPI) {
	return registerWebCapabilityExtension(pi, { compatibilityAliases: false });
}
