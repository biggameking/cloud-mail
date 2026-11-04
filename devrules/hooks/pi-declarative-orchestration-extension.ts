import {
	SessionManager,
	SettingsManager,
	createAgentSession,
	createExtensionRuntime,
	type ExtensionAPI,
} from '@earendil-works/pi-coding-agent';

import { orchestrationErrorArtifact } from './orchestration/index.mjs';
import {
	CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA,
	createPiCleanRoomDiagnosticRunner,
} from './pi-clean-room-diagnostic-runner.mjs';
import { createPiDeclarativeOrchestrationController } from './pi-declarative-orchestration-controller.mjs';

export const PI_ORCHESTRATION_TOOL = 'devrules_orchestration';

function textResult(value: unknown, isError = false) {
	return {
		content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
		details: value,
		...(isError ? { isError: true } : {}),
	};
}

function publicResult(value: any) {
	if (Array.isArray(value)) return value.map((run) => ({
		runId: run.runId, graphId: run.graphId, graphDigest: run.graphDigest, status: run.status,
		revision: run.revision, attempt: run.attempt, updatedAt: run.updatedAt,
	}));
	return value;
}

const graphSchema = {
	type: 'object', additionalProperties: false,
	required: ['schemaVersion', 'graphId', 'title', 'task', 'budget', 'nodes'],
	properties: {
		schemaVersion: { type: 'integer', enum: [1] },
		graphId: { type: 'string', minLength: 1, maxLength: 128 },
		title: { type: 'string', minLength: 1, maxLength: 300 },
		task: {
			type: 'object', additionalProperties: false, required: ['taskId', 'acceptanceOwner'],
			properties: {
				taskId: { type: 'string', minLength: 1, maxLength: 128 },
				acceptanceOwner: {
					type: 'object', additionalProperties: false, required: ['kind', 'id'],
					properties: {
						kind: { type: 'string', enum: ['user', 'project-owner', 'agent'] },
						id: { type: 'string', minLength: 1, maxLength: 128 },
					},
				},
			},
		},
		input: { type: 'object' },
		budget: {
			type: 'object', additionalProperties: false,
			required: ['maxConcurrency', 'maxNodes', 'maxDurationMs', 'maxTokens'],
			properties: {
				maxConcurrency: { type: 'integer', minimum: 1, maximum: 64 },
				maxNodes: { type: 'integer', minimum: 1, maximum: 512 },
				maxDurationMs: { type: 'integer', minimum: 100, maximum: 86400000 },
				maxTokens: { type: 'integer', minimum: 1, maximum: 100000000 },
			},
		},
		nodes: {
			type: 'array', minItems: 1, maxItems: 512,
			items: {
				type: 'object', additionalProperties: false,
				required: ['id', 'kind', 'dependsOn', 'effect', 'requiredCapabilities', 'requiredTools', 'allowedPaths', 'input', 'budget'],
				properties: {
					id: { type: 'string', minLength: 1, maxLength: 128 },
					kind: { type: 'string', enum: ['agent', 'synthesize', 'verify', 'checkpoint'] },
					dependsOn: { type: 'array', maxItems: 512, items: { type: 'string' } },
					effect: { type: 'string', enum: ['read-only', 'workspace-write'] },
					prompt: { type: 'string', minLength: 1, maxLength: 32000 },
					modelRole: { type: 'string', enum: ['worker', 'synthesizer', 'verifier'] },
					requiredCapabilities: { type: 'array', maxItems: 64, items: { type: 'string' } },
					requiredTools: { type: 'array', maxItems: 64, items: { type: 'string' } },
					allowedPaths: { type: 'array', maxItems: 64, items: { type: 'string' } },
					input: { type: 'object' },
					outputSchema: { type: 'object' },
					budget: {
						type: 'object', additionalProperties: false, required: ['timeoutMs', 'maxTokens'],
						properties: {
							timeoutMs: { type: 'integer', minimum: 100, maximum: 86400000 },
							maxTokens: { type: 'integer', minimum: 1, maximum: 100000000 },
						},
					},
				},
			},
		},
	},
};

export default function registerDeclarativeOrchestrationExtension(pi: ExtensionAPI, options: Record<string, any> = {}) {
	const sdk = { SessionManager, SettingsManager, createAgentSession, createExtensionRuntime };
	const controller = createPiDeclarativeOrchestrationController(pi, {
		sdk,
		...options,
	});
	const cleanRoom = createPiCleanRoomDiagnosticRunner({ sdk, ...options });
	for (const eventName of ['session_before_switch', 'session_before_fork', 'session_before_tree', 'session_shutdown']) {
		pi.on(eventName as any, async () => controller.abortAll(`orchestration aborted on ${eventName}`));
	}
	pi.registerTool({
		name: PI_ORCHESTRATION_TOOL,
		label: 'DevRules Governed Orchestration',
		description: 'Run or control a bounded declarative DAG, or dispatch one synchronous D1/D2 clean-room diagnosis from an exact Git revision. The public contract executes no JavaScript/source/Function fields; clean-room diagnosis is fresh, read-only, non-resumable, device-profiled, and pending primary-Agent acceptance.',
		parameters: {
			type: 'object', additionalProperties: false, required: ['action'],
			properties: {
				action: { type: 'string', enum: ['start', 'resume', 'status', 'wait', 'abort', 'list', 'diagnose'] },
				graph: graphSchema,
				diagnostic: CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA,
				runId: { type: 'string', pattern: '^orch-run-[0-9a-f]{24}$' },
				expectedGraphDigest: { type: 'string', pattern: '^sha256:[0-9a-f]{64}$' },
				allowRevision: { type: 'boolean', default: false },
				background: { type: 'boolean', default: false },
				reason: { type: 'string', minLength: 1, maxLength: 500 },
			},
		},
		execute: async (_id: string, params: any, signal: AbortSignal, _onUpdate: any, ctx: any) => {
			try {
				let result;
				if (params.action === 'diagnose') {
					if (!params.diagnostic) throw new Error('orchestration diagnose requires diagnostic');
					if (params.background || params.graph || params.runId || params.expectedGraphDigest || params.allowRevision || params.reason) {
						throw new Error('clean-room diagnosis is synchronous and cannot use graph, background, runId, resume, revision, or abort-reason fields');
					}
					result = await cleanRoom.diagnose(ctx, params.diagnostic, signal);
				} else if (params.action === 'start') {
					if (!params.graph) throw new Error('orchestration start requires graph');
					result = await controller.start(ctx, params.graph, { background: params.background });
				} else if (params.action === 'resume') {
					if (!params.graph || !params.runId || !params.expectedGraphDigest) throw new Error('orchestration resume requires graph, runId, and expectedGraphDigest');
					result = await controller.resume(ctx, params.runId, params.graph, params);
				} else if (params.action === 'status') result = await controller.status(params.runId);
				else if (params.action === 'wait') result = await controller.wait(params.runId);
				else if (params.action === 'abort') result = await controller.abort(params.runId, params.reason || 'aborted by Pi tool caller');
				else result = publicResult(await controller.list());
				return textResult(publicResult(result));
			} catch (error) {
				return textResult(orchestrationErrorArtifact(error, { action: params.action, runId: params.runId || null }), true);
			}
		},
	});
	return Object.freeze({ controller, cleanRoom, toolName: PI_ORCHESTRATION_TOOL });
}
