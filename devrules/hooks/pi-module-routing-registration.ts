import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerRoutingExtension from './pi-global-routing-extension.ts';

export default function registerRoutingModule(pi: ExtensionAPI) {
	return registerRoutingExtension(pi);
}
