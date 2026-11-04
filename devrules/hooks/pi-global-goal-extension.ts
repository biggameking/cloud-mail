import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import crypto from 'node:crypto';

import {
	createBranchEpochEvent,
	compileUiAcceptanceMatrix,
	createContinuationConsumedEvent,
	createGoalCheckpointEvent,
	createGoalClearedEvent,
	createGoalCreatedEvent,
	createGoalEditedEvent,
	createGoalStatusEvent,
	createGoalWaitStartedEvent,
	createManagedRunCancelledEvent,
	createManagedRunErrorEvent,
	createManagedRunPolicyEvent,
	createManagedRunStartedEvent,
	createManagedRunStateEvent,
	createEvidenceStaleEvent,
	createStrictEvidenceStaleEvent,
	createProofObservedEvent,
	currentGoalWaitTicket,
	evaluateGoalCompletion,
	parseContinuationMarker,
	usageEventForTurn,
} from './goal/index.mjs';
import {
	__setGoalStallLimitForTests,
	__setGoalVisibleStallLimitForTests,
	conciseToolContent,
	createGoalController,
	GOAL_TOOL_NAMES,
	goalSystemContext,
	isGoalResumeMessage,
	nowSeconds,
	renderGoalSummary,
	textResult,
} from './pi-goal-controller.mjs';
import { createPiGoalOrchestrationBridge } from './pi-goal-orchestration-controller.mjs';
import { createPiGoalWatcherService } from './pi-goal-watcher-service.mjs';
import {
	CheckpointParams,
	ConfigureGoalAcceptanceParams,
	CreateGoalParams,
	GetGoalParams,
	ManagedRunParams,
	RunGoalRoundParams,
	UpdateGoalParams,
	WaitGoalParams,
	WakeGoalParams,
} from './pi-goal-surface.mjs';

export { __setGoalStallLimitForTests, __setGoalVisibleStallLimitForTests };

const MUTATION_TOOL_NAMES = new Set(['edit', 'write']);

// A managed extension update can pair this extension with a controller built by
// an older projection. Missing methods are reported once instead of aborting the
// settled handler, which would otherwise stop the goal continuation loop.
const warnedControllerSkew = new Set<string>();
function warnControllerSkew(method: string): void {
	if (warnedControllerSkew.has(method)) return;
	warnedControllerSkew.add(method);
	console.warn(`[devrules] goal controller skew: ${method} is unavailable in the loaded controller; settled processing continues without it`);
}

function mutationImpact(input: any) {
	const candidate = input?.path || input?.file_path || input?.filePath || input?.target;
	if (typeof candidate !== 'string') return { mode: 'unknown', paths: [], identities: [] };
	const normalized = candidate.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
	if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)
		|| normalized.split('/').some((segment: string) => !segment || segment === '.' || segment === '..')) {
		return { mode: 'unknown', paths: [], identities: [] };
	}
	return { mode: 'known', paths: [normalized], identities: [] };
}

function parseAbsoluteDeadline(value: string) {
	if (/^\d+$/.test(value)) return Number(value);
	const milliseconds = Date.parse(value);
	if (!Number.isFinite(milliseconds)) throw new Error('wait deadline must be absolute epoch seconds or an ISO-8601 timestamp');
	return Math.trunc(milliseconds / 1000);
}

export default function registerGoalExtension(pi: ExtensionAPI, options: {
	continuationContext?: (objective: string) => string;
	compatibilityAliases?: boolean;
	orchestrationController?: any;
	getOrchestrationController?: () => any;
} = {}) {
	const controller = createGoalController(pi, options);
	// Read-only native control-plane probe. It never creates/resumes a Goal and
	// stores its result only in this owned session, outside model context.
	pi.registerCommand('devrules-goal-runtime-readback', {
		description: 'Read the current Goal carrier for an exact native handoff receipt.',
		handler: async (args, ctx) => {
			if (!/^[a-f0-9]{64}$/.test(args.trim())) throw new Error('Goal readback requires a bounded request digest');
			controller.setLastContext(ctx);
			pi.appendEntry('devrules-goal-runtime-readback', { schemaVersion: 1, requestKey: args.trim(), state: controller.getState() });
		},
	});
	let orchestrationBridge = options.orchestrationController
		? createPiGoalOrchestrationBridge(pi, { goalController: controller, orchestrationController: options.orchestrationController })
		: null;
	const orchestrationAvailable = Boolean(options.orchestrationController || options.getOrchestrationController);
	const requireOrchestrationBridge = () => {
		if (orchestrationBridge) return orchestrationBridge;
		const orchestrationController = options.getOrchestrationController?.();
		if (!orchestrationController) throw new Error('strict Goal execution requires the governed-orchestration service');
		orchestrationBridge = createPiGoalOrchestrationBridge(pi, { goalController: controller, orchestrationController });
		return orchestrationBridge;
	};

	const supervision = createPiGoalWatcherService({ controller, getBridge: requireOrchestrationBridge,
		native: { evaluateGoalCompletion, createManagedRunPolicyEvent, createManagedRunStartedEvent,
			createManagedRunStateEvent, createManagedRunCancelledEvent, createGoalStatusEvent } });
	for (const event of ['session_before_switch', 'session_before_fork', 'session_before_tree', 'session_shutdown']) {
		pi.on(event as any, async () => supervision.cancel());
	}

	pi.on('session_start', async (event, ctx) => {
		controller.reconstruct(ctx);
		await controller.primeWorkspace(ctx);
		let state = controller.getState();
		if (event.reason === 'fork' && state.goal?.status === 'active') {
			controller.persist(createGoalStatusEvent(state, {
				status: 'paused', source: 'runtime', reason: 'forked goals start paused to prevent double execution', at: nowSeconds(),
			}), ctx);
			if (ctx.hasUI) ctx.ui.notify('Fork inherited the goal in paused state; use /devrules-goal resume to claim this branch.', 'warning');
			return;
		}
		state = controller.getState();
		if (state.goal?.status === 'active' && ['startup', 'reload', 'resume'].includes(event.reason)) {
			const session = controller.refreshSessionGeneration(ctx, `session ${event.reason}`);
			state = controller.getState();
			if (session.replaced || state.goal?.status !== 'active') {
				if (ctx.hasUI) ctx.ui.notify('Goal paused because the durable session identity changed; explicitly resume one lineage.', 'warning');
				return;
			}
			controller.persist(createBranchEpochEvent(state, { reason: `session ${event.reason}`, at: nowSeconds() }), ctx);
			controller.maybeQueueContinuation(ctx);
		}
	});

	pi.on('session_before_fork', async (_event, ctx) => {
		const state = controller.getState();
		if (state.goal?.status !== 'active') return;
		controller.persist(createGoalStatusEvent(state, {
			status: 'paused', source: 'runtime', reason: 'paused before fork to prevent two active lineages', at: nowSeconds(),
		}), ctx);
		if (ctx.hasUI) ctx.ui.notify('Active goal paused before fork; explicitly resume exactly one lineage.', 'warning');
	});

	pi.on('session_tree', async (_event, ctx) => {
		controller.reconstruct(ctx);
		await controller.primeWorkspace(ctx);
		const state = controller.getState();
		if (state.goal?.status === 'active') {
			controller.markLifecycleReady();
			controller.persist(createBranchEpochEvent(state, { reason: 'session tree navigation', at: nowSeconds() }), ctx);
			controller.maybeQueueContinuation(ctx);
		}
	});

	pi.on('before_agent_start', async (event, ctx) => {
		supervision.cancel();
		controller.setLastContext(ctx);
		let state = controller.getState();
		const observed = parseContinuationMarker(event.prompt);
		if (observed) {
			try {
				controller.persist(createContinuationConsumedEvent(state, { observed, at: nowSeconds() }), ctx);
				state = controller.getState();
			} catch {
				return { systemPrompt: `${event.systemPrompt}\n\n## Stale DevRules Goal continuation\n\nThis continuation ticket is stale. Perform no tool calls or goal mutations for it; allow any newer queued ticket to run.` };
			}
		}
		controller.beginRun({ continuation: Boolean(observed), prompt: observed ? '' : event.prompt });
		// A direct "continue" is the user's resume; it must not need a second step.
		if (!observed && state.goal && ['paused', 'blocked', 'usage_limited', 'budget_limited'].includes(state.goal.status)
			&& isGoalResumeMessage(event.prompt)) {
			try {
				controller.resumeFromUser(ctx, 'direct user continue message');
				state = controller.getState();
			} catch (error) {
				if (ctx.hasUI) ctx.ui.notify(`Goal not resumed: ${error instanceof Error ? error.message : String(error)}`, 'warning');
			}
		}
		const context = goalSystemContext(state, { directiveView: controller.directiveView() });
		if (context) return { systemPrompt: `${event.systemPrompt}\n\n${context}` };
	});

	pi.on('turn_start', (_event, ctx) => {
		controller.setLastContext(ctx);
		controller.startTurn(Date.now());
	});

	pi.on('turn_end', async (event, ctx) => {
		const state = controller.getState();
		const startedAt = controller.getTurnStartedAt();
		const usageEvent = usageEventForTurn(state, {
			usage: (event.message as any)?.usage || {},
			elapsedSeconds: startedAt ? (Date.now() - startedAt) / 1000 : 0,
			turnStartedAt: startedAt ? startedAt / 1000 : null,
			at: nowSeconds(),
		});
		if (usageEvent) controller.persist(usageEvent, ctx);
		await controller.observeTurnEnd(event.message, ctx);
	});

	pi.on('tool_call', async () => {
		controller.markToolAttempt();
	});

	pi.on('tool_result', async (event, ctx) => {
		controller.markToolAttempt();
		if (GOAL_TOOL_NAMES.has(event.toolName)) return;
		const state = controller.getState();
		if (!state.goal || !['active', 'blocked'].includes(state.goal.status)) return;
		const receiptId = `tool-${crypto.createHash('sha256').update(`${state.goal.id}:${event.toolCallId}`).digest('hex').slice(0, 20)}`;
		try {
			controller.persist(createProofObservedEvent(state, {
				receiptId, kind: `tool:${event.toolName}`, summary: conciseToolContent(event.content),
				artifact: event.toolName, success: !event.isError, at: nowSeconds(),
			}), ctx);
			if (!event.isError && MUTATION_TOOL_NAMES.has(event.toolName)) {
				const current = controller.getState();
				controller.persist(current.strict
					? createStrictEvidenceStaleEvent(current, {
						reason: `evidence invalidated by ${event.toolName} mutation`,
						impact: mutationImpact((event as any).input),
						at: nowSeconds(),
					})
					: createEvidenceStaleEvent(current, {
						reason: `evidence invalidated by ${event.toolName} mutation`, at: nowSeconds(),
					}), ctx);
				await controller.syncWorkspaceSignature(ctx);
			}
			if (!event.isError) return { content: [...event.content, { type: 'text', text: `DevRules proof receipt: ${receiptId} (success)` }] };
		} catch {
			return;
		}
	});

	pi.on('after_provider_response', (event, ctx) => {
		const state = controller.getState();
		if (event.status === 429 && state.goal?.status === 'active') {
			controller.persist(createGoalStatusEvent(state, {
				status: 'usage_limited', source: 'runtime', reason: 'provider returned HTTP 429', at: nowSeconds(),
			}), ctx);
		}
	});

	pi.on('agent_settled', async (_event, ctx) => {
		try {
			// A managed extension update can leave this handler running against a
			// controller built by an older projection (the two files are loaded
			// separately, so a reload can pair new code with the old controller).
			// A missing method must never abort settled processing: report it once
			// and keep the session moving.
			if (typeof controller.settleRun === 'function') controller.settleRun();
			else warnControllerSkew('settleRun');
			if (typeof controller.handleAgentSettled === 'function') await controller.handleAgentSettled(ctx);
			else warnControllerSkew('handleAgentSettled');
		} catch (error) {
			// A shutdown or session-replacement race can mark the settled ctx stale
			// while a scheduled continuation turn fires at process exit. Goal state
			// lives in session entries and is replayed on the next session, so only
			// that race is swallowed here; every other error keeps propagating.
			if (!(error instanceof Error) || !/stale after session/i.test(error.message)) throw error;
		}
	});

	pi.on('session_compact', async (_event, ctx) => {
		// Any completed compaction — manual /compact, threshold, or overflow —
		// reclaims the window a held context-pressure continuation is waiting on.
		// Compaction is not an agent run, so no agent_settled fires afterwards;
		// without this listener a held goal stayed parked until the user typed
		// another message. maybeQueueContinuation re-checks corruption, idling,
		// pending messages, waiting, session claim, and pressure, so this is a
		// safe no-op mid-run and without an active goal.
		const state = controller.getState();
		if (!state.goal || state.goal.status !== 'active') return;
		controller.maybeQueueContinuation(ctx);
	});

	const goalCommand = {
		description: 'Create, inspect, edit, wait, wake, pause, resume, budget, manage a run, or clear a durable DevRules goal',
		handler: async (rawArgs, ctx) => {
			controller.setLastContext(ctx);
			const args = rawArgs.trim();
			let state = controller.getState();
			try {
				if (!args) {
					ctx.ui.notify(renderGoalSummary(state), state.corrupt ? 'error' : 'info');
					return;
				}
				const [verb, ...rest] = args.split(/\s+/);
				if (['pause', 'clear', 'edit', 'wait'].includes(verb)) supervision.cancel();
				if (verb === 'pause') {
					controller.persist(createGoalStatusEvent(state, { status: 'paused', source: 'user', at: nowSeconds() }), ctx);
				} else if (verb === 'resume') {
					controller.resumeFromUser(ctx, 'user resume command');
					controller.maybeQueueContinuation(ctx);
				} else if (verb === 'clear') {
					controller.persist(createGoalClearedEvent(state, { source: 'user', at: nowSeconds() }), ctx);
				} else if (verb === 'wait') {
					if (rest.length < 2) throw new Error('/devrules-goal wait requires <absolute-deadline> <reason>');
					if (!controller.ensureSessionClaim(ctx, 'external wait session claim')) throw new Error('goal session cannot be claimed');
					state = controller.getState();
					controller.persist(createGoalWaitStartedEvent(state, {
						waitId: crypto.randomUUID(), ownerId: crypto.randomUUID(),
						reason: rest.slice(1).join(' '), deadlineAt: parseAbsoluteDeadline(rest[0]),
						sessionId: ctx.sessionManager.getSessionId(), at: nowSeconds(),
					}), ctx);
				} else if (verb === 'wake') {
					controller.wakeWaitingGoal(ctx, { source: 'user', observed: currentGoalWaitTicket(state), at: nowSeconds() });
				} else if (verb === 'managed-run') {
					const operation = rest[0] || 'status';
					if (operation === 'on' || operation === 'off') {
						controller.persist(createManagedRunPolicyEvent(state, { enabled: operation === 'on', source: 'user', at: nowSeconds() }), ctx);
					} else if (operation === 'cancel') {
						if (!state.managedRun) throw new Error('no managed run exists');
						controller.persist(createManagedRunCancelledEvent(state, {
							runId: state.managedRun.id, sessionGeneration: state.sessionGeneration,
							source: 'user', reason: rest.slice(1).join(' ') || 'user cancelled managed run', at: nowSeconds(),
						}), ctx);
						controller.maybeQueueContinuation(ctx);
					} else if (operation !== 'status') {
						throw new Error('/devrules-goal managed-run accepts on, off, status, or cancel');
					}
				} else if (verb === 'edit') {
					let objective = rest.join(' ').trim();
					if (!objective && ctx.mode === 'tui') objective = (await ctx.ui.editor('Edit goal objective', state.goal?.objective || '')).trim();
					if (!objective) {
						ctx.ui.notify(state.goal ? `Current objective: ${state.goal.objective}` : 'No goal is set; use /devrules-goal <objective>.', 'info');
						return;
					}
					controller.persist(createGoalEditedEvent(state, { objective, at: nowSeconds() }), ctx);
					controller.maybeQueueContinuation(ctx);
				} else if (verb === 'budget') {
					const value = rest.join('').toLowerCase();
					if (!value) {
						const budget = state.goal?.tokenBudget == null ? `${state.goal?.tokensUsed ?? 0} tokens (no budget)` : `${state.goal.tokensUsed}/${state.goal.tokenBudget} tokens`;
						ctx.ui.notify(`Current budget: ${budget}`, 'info');
						return;
					}
					const tokenBudget = ['off', 'none', 'null'].includes(value) ? null : Number(value);
					controller.persist(createGoalEditedEvent(state, { tokenBudget, at: nowSeconds() }), ctx);
					controller.maybeQueueContinuation(ctx);
				} else {
					controller.persist(createGoalCreatedEvent(state, {
						id: crypto.randomUUID(), objective: args, tokenBudget: null, at: nowSeconds(),
					}), ctx);
					controller.maybeQueueContinuation(ctx);
				}
				state = controller.getState();
				ctx.ui.notify(renderGoalSummary(state), 'info');
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), 'error');
			}
		},
	};
	pi.registerCommand('devrules-goal', goalCommand);
	if (options.compatibilityAliases !== false) pi.registerCommand('goal', goalCommand);

	pi.registerTool({
		name: 'get_goal', label: 'Get Goal', description: 'Return the current durable goal, waiting/run state, acceptance evidence, blocker audit, and usage.',
		parameters: GetGoalParams, execute: async () => textResult(controller.getState()),
	});

	pi.registerTool({
		name: 'create_goal', label: 'Create Goal',
		description: 'Create a durable goal only when the user explicitly requests a goal. Never infer one from an ordinary task. token_budget is allowed only when explicitly requested.',
		parameters: CreateGoalParams,
			execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => {
			if (params.strict_claims && params.ui_acceptance) throw new Error('create_goal accepts strict_claims or ui_acceptance, not both');
			if (/\b(?:clone|reproduce)\b.*\bui\b|\bui\b.*\b(?:screenshot|reference)\b|(?:像素级|复刻|照着图|截图还原|设计稿还原)/i.test(params.objective)
				&& !params.ui_acceptance) {
				throw new Error('reference UI goals require ui_acceptance with exact viewport/state/interaction cases before execution');
			}
			if ((params.strict_claims || params.ui_acceptance) && !orchestrationAvailable) {
				throw new Error('strict Goal creation requires the governed-orchestration service');
			}
			const uiMatrix = params.ui_acceptance ? compileUiAcceptanceMatrix(params.ui_acceptance) : null;
			const strictCriteria = params.strict_claims?.map((claim: any) => claim.statement);
			const acceptanceCriteria = uiMatrix?.acceptanceCriteria || strictCriteria || params.acceptance_criteria;
			if (!Array.isArray(acceptanceCriteria) || acceptanceCriteria.length === 0) {
				throw new Error('durable Goal creation requires explicit acceptance_criteria, strict_claims, or ui_acceptance; an objective-only Goal has no verifiable stopping contract');
			}
			const plain = (value: unknown) => String(value || '').replace(/\s+/g, ' ').trim();
			if (acceptanceCriteria.every((criterion: unknown) => plain(criterion) === plain(params.objective))) {
				throw new Error('acceptance_criteria restate the objective; list the separate observable outcomes (features, checks, phase exits) that prove it, so progress can be measured before the end');
			}
			if (params.acceptance_criteria && (uiMatrix || strictCriteria)
				&& JSON.stringify(params.acceptance_criteria) !== JSON.stringify(acceptanceCriteria)) {
				throw new Error('acceptance_criteria must exactly match the structured strict/UI acceptance contract');
			}
			controller.persist(createGoalCreatedEvent(controller.getState(), {
				id: crypto.randomUUID(), objective: params.objective, acceptanceCriteria,
				tokenBudget: params.token_budget, at: nowSeconds(),
			}), ctx);
			if (uiMatrix) requireOrchestrationBridge().configureAcceptance({ profile: 'ui-reference', ui_acceptance: uiMatrix.specification }, ctx);
			else if (params.strict_claims) requireOrchestrationBridge().configureAcceptance({ profile: 'strict', strict_claims: params.strict_claims }, ctx);
			controller.maybeQueueContinuation(ctx);
			return controller.getState();
		}),
	});

	if (orchestrationAvailable) {
		pi.registerTool({
			name: 'configure_goal_acceptance', label: 'Configure strict Goal acceptance',
			description: 'Replace free-text completion authority with a closed strict claim contract or compiled UI viewport/state/interaction matrix. This invalidates older evidence.',
			parameters: ConfigureGoalAcceptanceParams,
			execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => requireOrchestrationBridge().configureAcceptance(params, ctx)),
		});
		pi.registerTool({
			name: 'run_goal_round', label: 'Run independent Goal roles',
			description: 'Run one bounded Manager–Executor–Evaluator–Gate round with fresh role sessions, an isolated candidate, blind read-only evaluation, exact patch promotion, and deterministic strict completion readback.',
			parameters: RunGoalRoundParams,
			execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => requireOrchestrationBridge().runRound(params, ctx, { signal: _signal })),
		});
	}

	pi.registerTool({
		name: 'record_goal_checkpoint', label: 'Goal Checkpoint',
		description: 'Record meaningful goal progress only with a current objective digest, phase, acceptance-criterion mapping, bounded planned action, and scope-delta receipt. Cite observed proof receipt IDs for acceptance evidence. Unchanged attempt keys are rejected.',
		parameters: CheckpointParams,
		execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(async () => {
			await controller.reconcileWorkspaceEvidence(ctx);
			controller.persist(createGoalCheckpointEvent(controller.getState(), {
				turnId: controller.getTurnId(), phase: params.phase, summary: params.summary,
				alignment: params.alignment ? {
					objectiveDigest: params.alignment.objective_digest,
					phaseId: params.alignment.phase_id,
					criterionIds: params.alignment.criterion_ids,
					plannedAction: params.alignment.planned_action,
					scopeDelta: params.alignment.scope_delta,
				} : undefined,
				acceptanceEvidence: (params.acceptance_evidence || []).map((item: any) => ({
					criterionId: item.criterion_id, receiptId: item.receipt_id, summary: item.summary,
					verifier: item.verifier, artifact: item.artifact, current: item.current,
				})),
				attempt: params.attempt ? {
					key: params.attempt.key, outcome: params.attempt.outcome, blockerKind: params.attempt.blocker_kind,
					blockerKey: params.attempt.blocker_key, reason: params.attempt.reason,
					runnableIndependentWork: params.attempt.runnable_independent_work,
					obstacle: params.attempt.obstacle,
				} : undefined,
				at: nowSeconds(),
			}), ctx);
			return { checkpoint: 'recorded', completion: evaluateGoalCompletion(controller.getState()), goal: controller.getState() };
		}),
	});

	pi.registerTool({
		name: 'update_goal', label: 'Update Goal',
		description: 'Set complete only with current receipt-backed evidence for every criterion. Set blocked only after the same blocker is observed in three goal turns and independent work plus alternatives are exhausted. Pause/resume/clear remain user-controlled.',
		parameters: UpdateGoalParams,
		execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(async () => {
			if (params.status === 'complete') await controller.reconcileWorkspaceEvidence(ctx);
			controller.persist(createGoalStatusEvent(controller.getState(), {
				status: params.status, source: 'model', reason: params.reason,
				blockerAudit: params.blocker_audit ? {
					independentWorkExhausted: params.blocker_audit.independent_work_exhausted,
					alternativesExhausted: params.blocker_audit.alternatives_exhausted,
				} : undefined,
				at: nowSeconds(),
			}), ctx);
			return controller.getState();
		}),
	});

	pi.registerTool({
		name: 'wait_goal', label: 'Wait Goal',
		description: 'Enter a non-terminal external wait with an absolute deadline. Waiting pauses continuation and active elapsed; it is not blocker or completion evidence.',
		parameters: WaitGoalParams,
		execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => {
			if (!controller.ensureSessionClaim(ctx, 'external wait session claim')) throw new Error('goal session cannot be claimed');
			controller.persist(createGoalWaitStartedEvent(controller.getState(), {
				waitId: crypto.randomUUID(), ownerId: crypto.randomUUID(), reason: params.reason,
				deadlineAt: params.deadline_at, sessionId: ctx.sessionManager.getSessionId(), at: nowSeconds(),
			}), ctx);
			return controller.getState();
		}),
	});

	pi.registerTool({
		name: 'wake_goal', label: 'Wake Goal',
		description: 'Wake only the exact current wait after an externally observed event. wait_id and owner_id are single-flight ownership fields, not authorization to perform protected actions.',
		parameters: WakeGoalParams,
		execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => {
			const state = controller.getState();
			const observed = {
				goalId: state.goal?.id,
				waitId: params.wait_id,
				sequence: params.wait_sequence,
				branchEpoch: params.branch_epoch,
				sessionGeneration: params.session_generation,
				sessionId: params.session_id,
				ownerId: params.owner_id,
			};
			controller.wakeWaitingGoal(ctx, { source: 'external', observed, ownerId: params.owner_id, at: nowSeconds() });
			return controller.getState();
		}),
	});

	pi.registerTool({
		name: 'manage_goal_run', label: 'Manage Goal Run',
		description: 'Record an optional managed-run adapter event after the user enables managed-run. Run state and summaries never satisfy Goal acceptance evidence or broaden authority.',
		parameters: ManagedRunParams,
		execute: async (_id, params, _signal, _update, ctx) => controller.executeSafely(() => {
			let state = controller.getState();
			if (params.operation === 'start') {
				controller.persist(createManagedRunStartedEvent(state, {
					runId: params.run_id, adapterId: params.adapter_id,
					sessionGeneration: params.session_generation, at: nowSeconds(),
				}), ctx);
			} else if (params.operation === 'state') {
				controller.persist(createManagedRunStateEvent(state, {
					runId: params.run_id, sessionGeneration: params.session_generation,
					status: params.status, summary: params.summary, at: nowSeconds(),
				}), ctx);
			} else if (params.operation === 'cancel') {
				controller.persist(createManagedRunCancelledEvent(state, {
					runId: params.run_id, sessionGeneration: params.session_generation,
					source: 'runtime', reason: params.reason, at: nowSeconds(),
				}), ctx);
			} else {
				controller.persist(createManagedRunErrorEvent(state, {
					runId: params.run_id, sessionGeneration: params.session_generation,
					error: params.error, at: nowSeconds(),
				}), ctx);
			}
			state = controller.getState();
			if (!state.managedRun || !['running', 'cancelling'].includes(state.managedRun.status)) controller.maybeQueueContinuation(ctx);
			return state;
		}),
	});
	// Narrow native service for host-owned supervisors, not a new model tool.
	return Object.freeze({ supervision });
}
