import {
	SessionManager,
	SettingsManager,
	createAgentSession,
	createExtensionRuntime,
	type ExtensionAPI,
} from '@earendil-works/pi-coding-agent';

import { createPiSideInquiryController } from './pi-side-inquiry-controller.mjs';

function shellTokens(input: string) {
	const tokens: string[] = [];
	const pattern = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\S+)/g;
	for (const match of input.matchAll(pattern)) tokens.push((match[1] ?? match[2] ?? match[3]).replace(/\\([\\"'])/g, '$1'));
	return tokens;
}

function parseAsk(input: string) {
	const tokens = shellTokens(input);
	let requestedModel = '';
	let requestedEffort = '';
	let fallback = 'cancel';
	const question: string[] = [];
	for (let index = 0; index < tokens.length; index += 1) {
		const token = tokens[index];
		if (token === '--model') requestedModel = tokens[++index] || '';
		else if (token.startsWith('--model=')) requestedModel = token.slice('--model='.length);
		else if (token === '--effort') requestedEffort = tokens[++index] || '';
		else if (token.startsWith('--effort=')) requestedEffort = token.slice('--effort='.length);
		else if (token === '--fallback') fallback = tokens[++index] || '';
		else if (token.startsWith('--fallback=')) fallback = token.slice('--fallback='.length);
		else question.push(token);
	}
	if (!question.length) throw new Error('/devrules-side ask requires a question');
	return { question: question.join(' '), requestedModel, requestedEffort, fallback };
}

function parseTransfer(tokens: string[]) {
	const kind = tokens.shift() || 'latest';
	const selection: Record<string, unknown> = { kind };
	if (kind === 'suffix') selection.count = Number(tokens.shift() || '1');
	else if (kind === 'line-range' || kind === 'text-range') {
		selection.start = Number(tokens.shift());
		selection.end = Number(tokens.shift());
	}
	const operation = tokens.shift() || 'append';
	if (tokens.length) throw new Error('unexpected /devrules-side transfer arguments');
	return { selection, operation };
}

export default function registerSideInquiryExtension(pi: ExtensionAPI, options: Record<string, unknown> = {}) {
	const controller = createPiSideInquiryController(pi, {
		sdk: { SessionManager, SettingsManager, createAgentSession, createExtensionRuntime },
		...options,
	});
	const clear = async (reason: string) => controller.clear(reason);

	pi.on('session_start', async (event) => clear(`ephemeral side inquiry cleared on session ${event.reason}`));
	pi.on('session_before_switch', async () => clear('ephemeral side inquiry cleared before session switch'));
	pi.on('session_before_fork', async () => clear('ephemeral side inquiry cleared before fork'));
	pi.on('session_before_tree', async () => clear('ephemeral side inquiry cleared before tree navigation'));
	pi.on('session_tree', async () => clear('ephemeral side inquiry cleared after tree navigation'));
	pi.on('session_compact', async () => clear('ephemeral side inquiry cleared after main transcript compaction'));
	pi.on('session_shutdown', async () => clear('ephemeral side inquiry cleared on shutdown'));

	pi.registerCommand('devrules-side', {
		description: 'Run an isolated read-only side inquiry and explicitly transfer selected discussion context to the editor',
		handler: async (rawArgs, ctx) => {
			try {
				const args = rawArgs.trim();
				if (!args) {
					ctx.ui.notify(controller.summary(), 'info');
					return;
				}
				const [verb, ...tail] = shellTokens(args);
				if (verb === 'ask') {
					const result = await controller.ask(ctx, parseAsk(args.slice(args.indexOf(verb) + verb.length)));
					const fallback = result.selection.fallbackUsed
						? ` Explicit fallback used: ${result.selection.fallbackReason}; resolved ${result.selection.resolved.model}.`
						: '';
					ctx.ui.notify(`Started isolated side inquiry ${result.thread.threadId}.${fallback}`, result.selection.fallbackUsed ? 'warning' : 'info');
				} else if (verb === 'follow') {
					if (!tail.length) throw new Error('/devrules-side follow requires text');
					await controller.followUp(ctx, tail.join(' '));
					ctx.ui.notify('Queued side inquiry follow-up.', 'info');
				} else if (verb === 'steer') {
					if (!tail.length) throw new Error('/devrules-side steer requires text');
					await controller.steer(ctx, tail.join(' '));
					ctx.ui.notify('Applied side inquiry steering.', 'info');
				} else if (verb === 'show') {
					await ctx.ui.editor('DevRules side inquiry transcript (read-only copy)', controller.transcript(ctx));
				} else if (verb === 'transfer') {
					const transfer = parseTransfer([...tail]);
					const preview = controller.previewTransfer(ctx, transfer);
					await ctx.ui.editor(
						`Side inquiry transfer preview · ${preview.estimatedSize.bytes} bytes`,
						preview.payload,
					);
					const confirmed = await ctx.ui.confirm(
						preview.operation === 'replace' ? 'Replace editor text?' : 'Append selected side context?',
						`${preview.sourceLabel}; ${preview.estimatedSize.characters} characters from ${preview.threadId}.`,
					);
					if (!confirmed) {
						ctx.ui.notify('Side inquiry transfer cancelled; editor unchanged.', 'info');
						return;
					}
					controller.commitTransfer(ctx, preview, { confirmed });
					ctx.ui.notify('Selected discussion context transferred to the editor; it is not completed work or Goal proof.', 'info');
				} else if (verb === 'abort') {
					await controller.abort(ctx, tail.join(' ') || 'aborted by user');
					ctx.ui.notify('Side inquiry aborted; no content was transferred.', 'info');
				} else if (verb === 'clear') {
					await controller.clear('cleared by user');
					ctx.ui.notify('Ephemeral side inquiry cleared.', 'info');
				} else {
					throw new Error('/devrules-side accepts ask, follow, steer, show, transfer, abort, or clear');
				}
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), 'error');
			}
		},
	});

	return controller;
}
