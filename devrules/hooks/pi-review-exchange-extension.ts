import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { createPiReviewExchangeController } from './pi-review-exchange-controller.mjs';

function shellTokens(input: string) {
	const tokens: string[] = [];
	const pattern = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\S+)/g;
	for (const match of input.matchAll(pattern)) tokens.push((match[1] ?? match[2] ?? match[3]).replace(/\\([\\"'])/g, '$1'));
	return tokens;
}

function parseCreate(tokens: string[]) {
	const title: string[] = [];
	const decisionClasses: string[] = [];
	let explicitUserApproval = false;
	let repoRelativePath = '';
	for (let index = 0; index < tokens.length; index += 1) {
		const token = tokens[index];
		if (token === '--class') decisionClasses.push(tokens[++index] || '');
		else if (token.startsWith('--class=')) decisionClasses.push(token.slice('--class='.length));
		else if (token === '--require-user') explicitUserApproval = true;
		else if (token === '--file') repoRelativePath = tokens[++index] || '';
		else if (token.startsWith('--file=')) repoRelativePath = token.slice('--file='.length);
		else title.push(token);
	}
	return {
		title: title.join(' ') || 'Implementation plan review',
		decisionClasses: decisionClasses.length ? decisionClasses : ['routine-quality'],
		explicitUserApproval,
		repoRelativePath,
	};
}

function reviewId(tokens: string[]) {
	return tokens[0] || '';
}

export default function registerReviewExchangeExtension(pi: ExtensionAPI, options: Record<string, unknown> = {}) {
	const controller = createPiReviewExchangeController(pi, options);

	const announceRecovery = async (ctx: any, reason: string) => {
		try {
			const recovery = await controller.recover(ctx);
			pi.appendEntry('devrules-review-recovery', { state: recovery.state, reviewId: recovery.reviewId || '', reason });
		} catch (error) {
			pi.appendEntry('devrules-review-recovery', { state: 'unavailable', reason });
		}
	};

	pi.on('session_start', async (event, ctx) => announceRecovery(ctx, `session ${event.reason}`));
	pi.on('session_tree', async (_event, ctx) => announceRecovery(ctx, 'tree navigation'));

	pi.on('tool_call', async (event, ctx) => {
		const result = await controller.gateToolCall(event, ctx);
		if (!result || result.decision.allowed) return;
		pi.appendEntry('devrules-review-gate-audit', {
			schemaVersion: 1,
			reviewId: result.record?.reviewId || '',
			action: result.action ? {
				kind: result.action.kind,
				effectClass: result.action.effectClass,
				pathScope: result.action.pathScope,
				executionCwdScope: result.action.executionCwdScope,
				credentialUse: result.action.credentialUse,
			} : null,
			decision: result.decision,
			at: new Date().toISOString(),
		});
		return {
			block: true,
			reason: `DevRules planning gate blocked ${result.decision.reasonCode}: ${result.decision.detail}`,
		};
	});

	pi.registerCommand('devrules-review', {
		description: 'Create, annotate, revise, accept, recover, and digest-bind a durable plan review and execution handoff',
		handler: async (rawArgs, ctx) => {
			try {
				const [verb = 'status', ...tokens] = shellTokens(rawArgs.trim());
				let record: any = null;
				if (verb === 'create') {
					const parsed = parseCreate(tokens);
					const initial = typeof (ctx.ui as any).getEditorText === 'function' ? String((ctx.ui as any).getEditorText() || '') : '';
					const content = (await ctx.ui.editor('Draft DevRules review artifact', initial)).trim();
					if (!content) throw new Error('review artifact may not be empty');
					record = await controller.create(ctx, { ...parsed, content });
				} else if (verb === 'list' || verb === 'status') {
					ctx.ui.notify(await controller.summary(ctx), 'info');
					return;
				} else if (verb === 'show') {
					record = await controller.get(ctx, reviewId(tokens));
					await ctx.ui.editor(`DevRules review ${record.reviewId} (read-only copy)`, controller.render(record));
					return;
				} else if (verb === 'recover') {
					const result = await controller.recover(ctx, reviewId(tokens));
					ctx.ui.notify(JSON.stringify(result), result.state === 'stale' ? 'warning' : 'info');
					return;
				} else if (verb === 'request') {
					record = await controller.request(ctx, reviewId(tokens));
				} else if (verb === 'annotate') {
					const [start, end, severity, ...comment] = tokens;
					if (!start || !end || !severity || !comment.length) throw new Error('annotate requires <start-line> <end-line> <severity> <comment>');
					record = await controller.annotate(ctx, '', {
						anchor: { kind: 'line', startLine: Number(start), endLine: Number(end) },
						severity,
						comment: comment.join(' '),
					});
				} else if (verb === 'request-revision') {
					record = await controller.requestRevision(ctx, reviewId(tokens));
				} else if (verb === 'revise') {
					const current = await controller.get(ctx, reviewId(tokens));
					const content = (await ctx.ui.editor(`Revise ${current.reviewId} · r${current.artifact.revision}`, current.artifact.content)).trim();
					if (!content) throw new Error('review artifact may not be empty');
					record = await controller.revise(ctx, current.reviewId, content);
				} else if (verb === 'resolve') {
					const [annotationId, disposition = 'resolved', ...comment] = tokens;
					if (!annotationId) throw new Error('resolve requires <annotation-id> [resolved|dismissed|superseded] [comment]');
					record = await controller.resolve(ctx, '', { annotationId, disposition, comment: comment.join(' ') });
				} else if (verb === 'accept') {
					const current = await controller.get(ctx, reviewId(tokens));
					let asUser = false;
					if (current.approvalPolicy.mode === 'user-gate') {
						asUser = await ctx.ui.confirm(
							`Accept protected review ${current.reviewId}?`,
							`This plan requires user authority because: ${current.approvalPolicy.reasons.join(', ')}.`,
						);
						if (!asUser) throw new Error('protected review acceptance cancelled; no authority was inferred');
					}
					record = await controller.accept(ctx, current.reviewId, { asUser });
				} else if (verb === 'handoff') {
					const [ownerKind = 'external-executor', ownerId] = tokens;
					if (!ownerId) throw new Error('handoff requires <owner-kind> <owner-id>');
					record = await controller.handoff(ctx, '', { executionOwner: { kind: ownerKind, id: ownerId } });
					await ctx.ui.editor(`Digest-bound handoff ${record.handoff.handoffId}`, controller.renderHandoff(record));
				} else if (verb === 'claim') {
					const [id, handoffDigest, ownerKind = 'external-executor', ownerId] = tokens;
					if (!id || !handoffDigest || !ownerId) throw new Error('claim requires <review-id> <handoff-digest> <owner-kind> <owner-id>');
					record = await controller.claim(ctx, id, { handoffDigest, actor: { kind: ownerKind, id: ownerId } });
				} else if (verb === 'execute') {
					record = await controller.execute(ctx, reviewId(tokens));
				} else if (verb === 'close') {
					record = await controller.close(ctx, reviewId(tokens));
				} else if (verb === 'cancel') {
					record = await controller.cancel(ctx, '', tokens.join(' ') || 'cancelled by user');
				} else {
					throw new Error('/devrules-review accepts create, list, show, recover, request, annotate, request-revision, revise, resolve, accept, handoff, claim, execute, close, or cancel');
				}
				ctx.ui.notify(`${record.reviewId}: ${record.status} · r${record.artifact.revision} · ${record.artifact.digest}`, 'info');
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), 'error');
			}
		},
	});

	return controller;
}
