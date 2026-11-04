import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import registerReviewExchangeExtension from './pi-review-exchange-extension.ts';

export default function registerReviewExchangeModule(pi: ExtensionAPI) {
	return registerReviewExchangeExtension(pi);
}
