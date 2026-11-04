import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

interface ExecResult {
	stdout: string;
	stderr: string;
	code: number;
	killed: boolean;
}

function devrulesCommand(): string {
	return process.env.DEVRULES_CLI || 'devrules';
}

function textResult(value: unknown, isError = false) {
	return {
		content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
		details: value,
		...(isError ? { isError: true } : {}),
	};
}

function parseJson(result: ExecResult): unknown | null {
	if (!result.stdout.trim()) return null;
	try { return JSON.parse(result.stdout); }
	catch { return null; }
}

export default function registerPluginExtension(pi: ExtensionAPI) {
	// Native pi command to manage project-local plugins without leaving the session.
	pi.registerCommand('devrules-plugin', {
		description: 'Inspect project-local pi plugins: /devrules-plugin list|search <query>|why <source>',
		handler: async (rawArgs, ctx) => {
			const args = rawArgs.trim();
			if (!args) {
				const result = await pi.exec(devrulesCommand(), ['pi-plugin', 'list', '--repo', ctx.cwd, '--json'], { cwd: ctx.cwd, timeout: 20000 });
				const payload = parseJson(result);
				const project = (payload as any)?.project?.length ? (payload as any).project.join(', ') : '(none)';
				ctx.ui.notify(`Project pi plugins: ${project}`, 'info');
				return;
			}
			const [action, ...rest] = args.split(/\s+/);
			const list = rest.join(' ');
			if (action === 'list') {
				const result = await pi.exec(devrulesCommand(), ['pi-plugin', 'list', '--repo', ctx.cwd, '--json'], { cwd: ctx.cwd, timeout: 20000 });
				const payload = parseJson(result);
				const project = Array.isArray((payload as any)?.project) ? (payload as any).project.map((p) => `  ${p}`).join('\n') || '  (none)' : '  (none)';
				ctx.ui.notify(`Project: \n${project}`, 'info');
				return;
			}
			if (action === 'search' && list) {
				const result = await pi.exec(devrulesCommand(), ['pi-plugin', 'search', '--query', list, '--json'], { cwd: ctx.cwd, timeout: 20000 });
				const payload = parseJson(result);
				const matches = Array.isArray((payload as any)?.matches) ? (payload as any).matches : [];
				const lines = matches.length
					? matches.slice(0, 8).map((m: any) => `  ${m.name}@${m.version} — ${(m.description || '').slice(0, 80)}`).join('\n')
					: '  (no matches)';
				ctx.ui.notify(`pi.dev/packages matches: \n${lines}`, 'info');
				return;
			}
			if (action === 'why' && list) {
				const result = await pi.exec(devrulesCommand(), ['pi-plugin', 'audit', '--repo', ctx.cwd, '--json'], { cwd: ctx.cwd, timeout: 20000 });
				const payload = parseJson(result);
				const project = Array.isArray((payload as any)?.project) ? (payload as any).project : [];
				const found = project.find((p: unknown) => String(p).includes(list));
				ctx.ui.notify(found ? `Installed: ${found} (project scope)` : `"${list}" is not in the project plugin set`, found ? 'info' : 'warning');
				ctx.ui.notify(`Review the official gallery at https://pi.dev/packages for alternatives before installing anything new.`, 'warning');
				return;
			}
			ctx.ui.notify('Usage: /devrules-plugin list | search <query> | why <source>', 'warning');
		},
	});

	// LLM-callable tool: inspect, search, or plan project-local pi plugin changes.
	pi.registerTool({
		name: 'pi_plugin', label: 'Pi Plugin Manager', description: 'Inspect, search, plan, install, or remove project-local Pi packages. Mutations require apply; cross-scope Pi update is fail-closed.',
		parameters: {
			type: 'object',
			additionalProperties: false,
			required: ['action'],
			properties: {
				action: { type: 'string', enum: ['search', 'list', 'plan', 'install', 'remove', 'update', 'audit'], description: 'What to do with Pi packages for the current project.' },
				operation: { type: 'string', enum: ['install', 'remove', 'update'], description: 'Required for plan. Install/remove plan exact project settings deltas; update reports the cross-scope blocker.' },
				query: { type: 'string', maxLength: 200, description: 'Search keywords. Required only for search.' },
				source: { type: 'string', maxLength: 300, description: 'Canonical source argument: an exact npm version, git URL/ref, or local path. Required for install/remove and their plans.' },
				capabilities: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 120 }, description: 'Versioned devrules capability IDs supplied by the reviewed adoption decision. Required for a first install.' },
				expectedUseCases: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 160 }, description: 'Bounded use-case categories, never raw prompts.' },
				reason: { type: 'string', maxLength: 500, description: 'Reviewed rationale for retaining the external dependency. Required for a first install.' },
				apply: { type: 'boolean', description: 'Only install/remove may mutate project settings. Defaults to false. Pi update never applies because it spans user and project scope.', default: false },
			},
		},
		execute: async (_id, params, _signal, _onUpdate, ctx) => {
			const payload = params as { action: string; operation?: string; query?: string; source?: string; capabilities?: string[]; expectedUseCases?: string[]; reason?: string; apply?: boolean };
			const repo = ctx.cwd;
			const args = ['pi-plugin', payload.action, '--repo', repo, '--json'];
			if (payload.query) args.push('--query', payload.query);
			if (payload.operation) args.push('--operation', payload.operation);
			if (payload.source) args.push('--source', payload.source);
			for (const capability of payload.capabilities || []) args.push('--capability', capability);
			for (const useCase of payload.expectedUseCases || []) args.push('--expected-use-case', useCase);
			if (payload.reason) args.push('--reason', payload.reason);
			if (payload.apply) args.push('--apply');
			const result = await pi.exec(devrulesCommand(), args, { cwd: repo, timeout: 120000 });
			const parsed = parseJson(result);
			return textResult(
				parsed ?? { command: 'pi_plugin', status: result.code === 0 ? 'ok' : 'error', stdout: result.stdout, stderr: result.stderr },
				result.code !== 0,
			);
		},
	});
}
