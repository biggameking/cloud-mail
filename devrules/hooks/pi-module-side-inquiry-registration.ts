import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerSideInquiryExtension from './pi-side-inquiry-extension.ts';

export default function registerSideInquiryModule(pi: ExtensionAPI) {
	return registerSideInquiryExtension(pi);
}
