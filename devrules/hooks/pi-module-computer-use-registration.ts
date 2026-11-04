import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerComputerUseExtension from './pi-computer-use-extension.ts';

export default function registerComputerUseModule(pi: ExtensionAPI) {
	return registerComputerUseExtension(pi);
}
