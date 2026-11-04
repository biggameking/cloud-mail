import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerPluginExtension from './pi-plugin-extension.ts';

export default function registerPluginManagementModule(pi: ExtensionAPI) {
	return registerPluginExtension(pi);
}
