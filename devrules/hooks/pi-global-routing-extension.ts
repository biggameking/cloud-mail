import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import path from "node:path";
import { normalizeHostAction } from "./action-envelope.mjs";
import { createSkillDispatchReceipt, explicitOnlySkill, renderSkillDispatchContext, routeSkillDispatch, skillQueryDigest } from "./skill-dispatch.mjs";
import { createPiEvidenceRoutingAdapter } from "./pi-evidence-routing-adapter.mjs";
import {
	compactLegacyRoutingResult,
	latestSkillReceipt,
	loadFastIndexForRepo,
	loadGateGuardForRepo,
	renderRoutingContext,
	renderStickyContext,
	resolveRepoRoot,
} from "./pi-routing-extension-support.mjs";

export { renderRoutingContext };
type ExecResult = { stdout: string; stderr: string; code: number; killed: boolean };
type RoutingPayload = {
	schemaVersion: number; status: string;
	compatibilityMode?: "legacy-script"; assessment?: { status?: string; reason?: string } | null;
	routes?: Array<{
		id: string; target: string; dependency?: boolean;
		activation?: { requiredSkills?: string[]; requiredEvidence?: string[] } | null;
	}>;
	requiredReads?: string[]; unresolved?: string[]; receiptId?: string; interpretation?: { status?: string; ambiguities?: unknown[] };
};
type SkillDispatchIndex = {
	schemaVersion: number; status: "ready";
	catalogDigest: string; sealedCatalogDigest: string; profileDigest: string;
	activeProfiles: string[]; activeSkillCount: number;
	coldSkillCount?: number; hintsSources?: { sidecar?: number; frontmatter?: number; builtin?: number; none?: number };
	profiles?: Array<{ name: string; description: string; activation: "hot" | "cold"; skills: string[] }>;
	skills: Array<{
		skillId: string; name: string; description: string; instructionPath: string;
		trust: { status: string; reason?: string }; activation?: "hot" | "cold"; profiles?: string[];
		route?: Record<string, string[]> | null;
		hintsSource?: "sidecar" | "frontmatter" | "builtin" | "none";
		closureDigest?: string; skillMdDigest?: string;
	}>;
};
type SkillDispatchReceipt = ReturnType<typeof routeSkillDispatch>;
export type DevRulesRoutingService = {
	continuationContext(prompt?: string): string;
	lastSkillReceipt(): SkillDispatchReceipt;
	workflowDescriptor(): { planId: string; routeIds: string[]; criterionIds: string[] };
};
const SKILL_ROUTING_EVENT_TYPE = "devrules-skill-routing";
const HEALTH_CHECKS = [
	{ id: "skills-consistency", args: ["skills", "consistency", "--json"] },
	{ id: "skills-profile", args: ["skills", "profile", "audit", "--json"], fallbackArgs: ["skills", "profile", "status", "--json"] },
	{ id: "device-baseline", args: ["device", "baseline", "status", "--json"] }, { id: "speech-preferences", args: ["preferences", "speech", "audit", "--json"] },
	// `idle status` is a full maintenance report (5×30s memory sampling plus
	// workspace-wide tree walks, minutes in practice), so it can never fit the
	// 10s health-probe timeout. Observe scheduler health with the fast
	// `agent-status` probe instead; older runtimes fall back to the legacy call.
	{ id: "idle-scheduler", args: ["idle", "agent-status", "--json"], fallbackArgs: ["idle", "status", "--json"] },
] as const;
function devrulesCommand(): string { return process.env.DEVRULES_CLI || "devrules"; }
async function execDevrules(pi: ExtensionAPI, args: string[], cwd: string, timeout = 10000): Promise<ExecResult> {
	return pi.exec(devrulesCommand(), args, { cwd, timeout });
}
function parseJson(result: ExecResult): unknown | null {
	if (!result.stdout.trim()) return null;
	try { return JSON.parse(result.stdout); }
	catch { return null; }
}
function conciseFailure(result: ExecResult): string {
	return (result.stderr || result.stdout || `exit ${result.code}`).trim().replace(/\s+/g, " ").slice(0, 240);
}
function commandIsUnsupported(result: ExecResult, command: string): boolean {
	const output = `${result.stderr}\n${result.stdout}`;
	if (new RegExp(`Unknown command: ${command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(output)) return true;
	return result.code !== 0 && /(?:^|\n)Usage:\s*(?:\n|$)/.test(output) && !output.includes(`devrules ${command}`);
}

function metadataId(value: unknown, fallback: string): string {
	const normalized = String(value || "").toLowerCase()
		.replace(/^sha256:/, "sha256-")
		.replace(/[^a-z0-9._:-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 160);
	return normalized || fallback;
}

async function queryRouting(
	pi: ExtensionAPI,
	repo: string,
	prompt: string,
	evidence: { relPaths?: string[]; command?: string; events?: string[] } = {},
): Promise<{ payload: RoutingPayload | null; result: ExecResult }> {
	const evidenceArgs: string[] = [];
	for (const relPath of evidence.relPaths || []) evidenceArgs.push("--path", relPath);
	if (evidence.command) evidenceArgs.push("--command", evidence.command);
	for (const event of evidence.events || []) evidenceArgs.push("--event", event);
	const result = await execDevrules(pi, [
		"routing", "query", "--repo", repo, "--prompt", prompt, ...evidenceArgs, "--json",
	], repo);
	const parsed = parseJson(result) as RoutingPayload | null;
	if (parsed?.schemaVersion === 1) return { payload: parsed, result };
	if (!/Unknown command: routing query/.test(conciseFailure(result))) {
		return { payload: null, result };
	}

	const locationResult = await execDevrules(pi, ["location", "show", "--json"], repo);
	const location = parseJson(locationResult) as { templateRoot?: string } | null;
	if (locationResult.code !== 0 || !location?.templateRoot || !path.isAbsolute(location.templateRoot)) {
		throw new Error(`legacy routing runtime could not be resolved: ${conciseFailure(locationResult)}`);
	}
	const legacyScript = path.join(location.templateRoot, "scripts", "routing-query.mjs");
	const legacyResult = await pi.exec(process.execPath, [
		legacyScript, "--repo", repo, "--prompt", prompt, ...evidenceArgs, "--json",
	], { cwd: repo, timeout: 10000 });
	const legacy = parseJson(legacyResult) as Parameters<typeof compactLegacyRoutingResult>[0] | null;
	if (!legacy || !Array.isArray(legacy.routes)) return { payload: null, result: legacyResult };
	return { payload: compactLegacyRoutingResult(legacy), result: legacyResult };
}

async function loadSkillDispatchIndex(pi: ExtensionAPI, cwd: string): Promise<{ parsed: SkillDispatchIndex | null; result: ExecResult; mode?: string }> {
	const args = ["skills", "dispatch", "index", "--json"];
	const result = await execDevrules(pi, args, cwd);
	const parsed = parseJson(result) as SkillDispatchIndex | null;
	if (result.code === 0 && parsed?.schemaVersion === 1 && parsed.status === "ready") return { parsed, result };
	if (!commandIsUnsupported(result, "skills dispatch index")) return { parsed: null, result };

	// Production adapters must stay on the installed runtime. An older runtime
	// may degrade this optional capability, but it must never discover and
	// execute a mutable source checkout implicitly.
	return { parsed: null, result, mode: "stable-runtime-unsupported" };
}

async function resolveDispatchSkill(pi: ExtensionAPI, cwd: string, skillId: string): Promise<any | null> {
	const args = ["skills", "dispatch", "resolve", "--skill", skillId, "--json"];
	let result = await execDevrules(pi, args, cwd);
	let parsed = parseJson(result) as any;
	if (result.code === 0 && parsed?.schemaVersion === 1 && parsed.status === "ready") return parsed;
	if (!commandIsUnsupported(result, "skills dispatch resolve")) return null;
	return null;
}

async function lazyCatalogReceipt(pi: ExtensionAPI, cwd: string, index: SkillDispatchIndex, query: string): Promise<SkillDispatchReceipt> {
	const result = await execDevrules(pi, ["skills", "recommend", "--query", query, "--json"], cwd);
	const parsed = parseJson(result) as { recommendations?: Array<any> } | null;
	if (result.code !== 0 || !Array.isArray(parsed?.recommendations)) return null;
	const normalizedQuery = query.normalize("NFKC").toLowerCase();
	const resolved = [];
	for (const recommendation of parsed.recommendations) {
		if (resolved.length >= 2 || Number(recommendation.score || 0) < 12) break;
		const skillId = String(recommendation.skillId || "");
		const exactName = skillId && normalizedQuery.includes(skillId.toLowerCase());
		if (!exactName && explicitOnlySkill(String(recommendation.description || ""))) continue;
		const skill = await resolveDispatchSkill(pi, cwd, skillId);
		if (!skill) continue;
		resolved.push({
			...skill,
			score: Number(recommendation.score || 0),
			reasons: ["lazy-catalog", ...(recommendation.reasons || []).slice(0, 3)],
		});
	}
	if (!resolved.length) return null;
	const exact = resolved.length === 1 && normalizedQuery.includes(String(resolved[0].skillId).toLowerCase());
	return createSkillDispatchReceipt(index, query, resolved, exact ? "selected" : "candidates");
}


export default function devrulesPiExtension(pi: ExtensionAPI) {
	let healthSnapshot: Array<{ id: string; status: string; detail?: string; mode?: string }> = [];
	let lastRoute: RoutingPayload | null = null;
	let skillIndex: SkillDispatchIndex | null = null;
	let lastSkillRoute: SkillDispatchReceipt = null;
	let routeFailureNotified = false;
	// Execution-guarantee M3: compiled gate guard (observe by default).
	let gateGuard: any | null = null;
	let gateGuardRepo = "";
	let gateGuardLoaded = false;
	// Lazy catalog dispatches cost real CLI spawns (~1-3 processes per miss), so
	// results are cached per (catalogDigest, queryDigest) — including negative
	// results — and invalidated when the dispatch index reloads with a new
	// catalog digest. Bounded LRU so long sessions stay flat.
	const LAZY_CACHE_LIMIT = 32;
	let lazySkillCache = new Map<string, SkillDispatchReceipt | null>();
	const lazyReceiptCached = async (cwd: string, query: string): Promise<SkillDispatchReceipt> => {
		if (!skillIndex) return null;
		const key = `${skillIndex.sealedCatalogDigest}:${skillIndex.catalogDigest}:${skillQueryDigest(query)}`;
		if (lazySkillCache.has(key)) {
			const hit = lazySkillCache.get(key);
			lazySkillCache.delete(key);
			lazySkillCache.set(key, hit);
			return hit;
		}
		const receipt = await lazyCatalogReceipt(pi, cwd, skillIndex, query);
		if (lazySkillCache.size >= LAZY_CACHE_LIMIT) {
			lazySkillCache.delete(lazySkillCache.keys().next().value);
		}
		lazySkillCache.set(key, receipt);
		return receipt;
	};
	const rememberSkillReceipt = (next: SkillDispatchReceipt) => {
		if (next?.receiptId !== lastSkillRoute?.receiptId) {
			lastSkillRoute = next;
			if (next) pi.appendEntry(SKILL_ROUTING_EVENT_TYPE, next);
		} else {
			lastSkillRoute = next;
		}
	};
	const skillContextForPrompt = (prompt: string) => {
		const next = skillIndex ? routeSkillDispatch(skillIndex, prompt, { limit: 2 }) : null;
		if (next?.selected?.length && next.selected.every((skill: any) => skill.activation !== "cold")) {
			// Hot Skills are exposed through Pi's native discovery; nothing to inject.
			// Keep the last receipt memory so /devrules-status and goal continuations
			// still see the most recent cold route.
			return "";
		}
		rememberSkillReceipt(next);
		return next ? renderSkillDispatchContext(next) : "";
	};
	const skillContextForTurn = async (prompt: string, cwd: string, allowLazy: boolean) => {
		if (!skillIndex) return "";
		const profiled = routeSkillDispatch(skillIndex, prompt, { limit: 2 });
		if (profiled) return skillContextForPrompt(prompt);
		if (!allowLazy) return "";
		const lazy = await lazyReceiptCached(cwd, prompt);
		rememberSkillReceipt(lazy);
		return lazy ? renderSkillDispatchContext(lazy) : "";
	};
	const skillContextForRequiredIds = (skillIds: string[], prompt: string) => {
		if (!skillIndex || !skillIds.length) return { context: "", missing: skillIds, deferred: [] };
		const selected = [];
		const missing = [];
		const uniqueIds = [...new Set(skillIds)];
		const deferred = uniqueIds.slice(4);
		for (const skillId of uniqueIds.slice(0, 4)) {
			const skill = skillIndex.skills.find((candidate) => candidate.skillId === skillId);
			if (!skill) {
				missing.push(skillId);
				continue;
			}
			selected.push({ ...skill, score: 120, reasons: ["workflow-required"] });
		}
		const receipt = selected.length
			? createSkillDispatchReceipt(skillIndex, prompt, selected, "selected")
			: null;
		rememberSkillReceipt(receipt);
		return { context: receipt ? renderSkillDispatchContext(receipt) : "", missing, deferred };
	};

	const evidenceRouting = createPiEvidenceRoutingAdapter({
		resolveRepoRoot: (cwd: string) => resolveRepoRoot(pi, cwd),
		loadRegistry: (repo: string) => loadFastIndexForRepo(repo),
		render: renderStickyContext,
		query: async (repo: string, evidence: { prompt: string; relPaths: string[]; command: string; events: string[] }) => {
			const { payload } = await queryRouting(pi, repo, evidence.prompt, evidence);
			return payload;
		},
		onReceipt: (payload: RoutingPayload) => {
			pi.appendEntry("devrules-routing", { ...payload, via: "evidence" });
			const workflowRoutes = (payload.routes || []).filter((route) => route.activation);
			if (workflowRoutes.length) {
				pi.appendEntry("devrules-workflow-plan", {
					schemaVersion: 1,
					planId: payload.receiptId || "",
					status: "detected",
					compatibilityMode: "route-closure",
					via: "evidence",
					routes: workflowRoutes.map((route) => ({ id: route.id, activation: route.activation })),
				});
			}
		},
	});
	const initEvidenceRouting = async (cwd: string, { reset = false } = {}) => {
		const state = await evidenceRouting.ensure(cwd, { reset });
		// Also load outside a Git repository: the installed registry is the floor.
		if (!gateGuardLoaded || state.repoRoot !== gateGuardRepo) {
			gateGuard = await loadGateGuardForRepo(pi, state.repoRoot, { execDevrules, parseJson }).catch(() => null);
			gateGuardRepo = state.repoRoot;
			gateGuardLoaded = true;
		}
	};

	pi.on("session_start", async (_event, ctx) => {
		const [results, dispatchHealth] = await Promise.all([
			Promise.all(HEALTH_CHECKS.map(async (check) => {
			try {
				let result = await execDevrules(pi, [...check.args], ctx.cwd);
				let parsed = parseJson(result) as { status?: string } | null;
				let mode: string | undefined;
				if (
					!parsed
					&& "fallbackArgs" in check
					&& check.fallbackArgs
					&& commandIsUnsupported(result, check.args.slice(0, 3).join(" "))
				) {
					result = await execDevrules(pi, [...check.fallbackArgs], ctx.cwd);
					parsed = parseJson(result) as { status?: string } | null;
					mode = parsed ? "legacy-status" : undefined;
				}
				return {
					id: check.id,
					status: parsed?.status || (result.code === 0 ? "observed" : "failed"),
					...(mode ? { mode } : {}),
					...(result.code === 0 ? {} : { detail: conciseFailure(result) }),
				};
			} catch (error) {
				return { id: check.id, status: "failed", detail: error instanceof Error ? error.message : String(error) };
			}
			})),
			(async () => {
				try {
					const { parsed, result, mode } = await loadSkillDispatchIndex(pi, ctx.cwd);
					if (!parsed) {
						skillIndex = null;
						lastSkillRoute = null;
						lazySkillCache = new Map();
						return {
							id: "skill-dispatch",
							status: mode === "stable-runtime-unsupported" ? "degraded" : "failed",
							detail: `${conciseFailure(result) || "invalid dispatch index"}${mode ? `; ${mode}` : ""}`,
						};
					}
					if (parsed.catalogDigest !== skillIndex?.catalogDigest || parsed.sealedCatalogDigest !== skillIndex?.sealedCatalogDigest) lazySkillCache = new Map();
					skillIndex = parsed;
					lastSkillRoute = latestSkillReceipt(ctx.sessionManager.getBranch(), parsed.catalogDigest, parsed.sealedCatalogDigest);
					const hints = parsed.hintsSources
						? `; hints sidecar=${parsed.hintsSources.sidecar ?? 0} legacy=${parsed.hintsSources.frontmatter ?? 0} builtin=${parsed.hintsSources.builtin ?? 0} none=${parsed.hintsSources.none ?? 0}`
						: "";
					return { id: "skill-dispatch", status: "ready", detail: `${parsed.activeSkillCount} hot + ${parsed.coldSkillCount || 0} cold skill(s)${mode ? `@${mode}` : ""}${hints}` };
				} catch (error) {
					skillIndex = null;
					lastSkillRoute = null;
					return { id: "skill-dispatch", status: "failed", detail: error instanceof Error ? error.message : String(error) };
				}
			})(),
		]);
		healthSnapshot = [...results, dispatchHealth];
		pi.appendEntry("devrules-health", { schemaVersion: 1, observedAt: new Date().toISOString(), checks: healthSnapshot });
		await initEvidenceRouting(ctx.cwd, { reset: true }).catch(() => {});
	});

	// The broad ~/.agents mirror remains excluded. Only the small active-profile
	// hot set is exposed through Pi's native Skill mechanism; inactive profile
	// skills stay cold and are selected from the session-cached dispatch index.
	pi.on("resources_discover", async (_event, ctx) => {
		try {
			const result = await execDevrules(pi, ["skills", "profile", "status", "--json"], ctx.cwd);
			const parsed = parseJson(result) as {
				status?: string;
				authorityRoot?: string;
				activeSkills?: string[];
			} | null;
			if (
				!parsed
				|| !["active", "drifted"].includes(parsed.status || "")
				|| !parsed.authorityRoot
				|| !path.isAbsolute(parsed.authorityRoot)
			) return;
			const skillPaths = (parsed.activeSkills || [])
				.filter((skill) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill))
				.map((skill) => path.join(parsed.authorityRoot as string, skill));
			return skillPaths.length ? { skillPaths } : undefined;
		} catch (error) {
			if (ctx.hasUI) {
				const detail = error instanceof Error ? error.message : String(error);
				ctx.ui.notify(`devrules hot Skill discovery unavailable: ${detail.slice(0, 180)}`, "warning");
			}
			return;
		}
	});

	// G1 trigger guarantee: mutation/read tool calls and bash commands feed
	// path/command evidence into the routing state machine. The handler is
	// read-only (never blocks) and returns immediately; the authoritative CLI
	// requery runs concurrently with tool execution.
	// G3 execution guarantee: compiled gate rules evaluate before any other
	// tool_call logic. Observe mode records an audit entry only; enforce mode
	// blocks with a remediation reason the Agent can act on. The guard is
	// conservative by construction: unknown tools, malformed input, and unmatched
	// scopes never block. The installed registry is the floor; without any valid
	// registry the core Safeguard kernel still runs over an empty rule set.
	pi.on("tool_call", async (event, ctx) => {
		if (gateGuard) {
			const action = normalizeHostAction(String(event.toolName || ""), (event as any).input, {
				repoRoot: gateGuardRepo,
				cwd: ctx?.cwd,
			});
			const hit = gateGuard.evaluateAction(action, { cwd: ctx?.cwd });
			if (hit) {
				pi.appendEntry("devrules-gate-audit", {
					schemaVersion: 1,
					ruleId: hit.ruleId,
					rulePath: hit.rulePath,
					mode: hit.mode,
					kind: hit.kind,
					tool: hit.tool,
					action: {
						kind: action.kind,
						effectClass: action.effectClass,
						authorityBoundary: action.authorityBoundary,
						credentialUse: action.credentialUse,
						recoverability: action.recoverability,
					},
					coverage: hit.coverage,
					action: hit.mode === "enforce" ? "blocked" : "observed",
						detail: hit.detail,
					at: new Date().toISOString(),
				});
				if (hit.mode === "enforce") {
					return { block: true, reason: hit.reason };
				}
			}
		}
		evidenceRouting.observeToolCall(event as any, ctx?.cwd);
	});

	// Catalog lifecycle events derived from turn outcomes. after_code_change
	// fires only after a successful mutation result; on_failure when anything
	// errored.
	pi.on("turn_end", async (event) => {
		evidenceRouting.observeTurnEnd(event as any);
		const finalization = await evidenceRouting.flush({ timeoutMs: 1500 });
		pi.appendEntry("devrules-routing-finalization", {
			schemaVersion: 1,
			...finalization,
			at: new Date().toISOString(),
		});
	});

	// Re-attach the sticky evidence-routing block on every LLM call. Live
	// compaction acceptance remains a separate integration proof.
	pi.on("context", async (event) => {
		return evidenceRouting.messagesPatch((event as any).messages);
	});

	pi.on("before_agent_start", async (event, ctx) => {
		let repo = ctx.cwd;
		try {
			const git = await pi.exec("git", ["-C", ctx.cwd, "rev-parse", "--show-toplevel"], { cwd: ctx.cwd, timeout: 5000 });
			if (git.code === 0 && git.stdout.trim()) repo = git.stdout.trim();
		} catch {
			// A non-Git directory may still contain a direct devrules authority.
		}
		await initEvidenceRouting(ctx.cwd).catch(() => {});
		const additions: string[] = [];
		let hasRuleRoute = false;
		let requiredSkillIds: string[] = [];
		try {
			const { payload: parsed, result } = await queryRouting(pi, repo, event.prompt);
			if (!parsed) {
				const detail = conciseFailure(result);
				if (!/No devrules routing authority found/.test(detail)) throw new Error(detail || "invalid routing response");
			} else {
				lastRoute = parsed;
				pi.appendEntry("devrules-routing", parsed);
				const workflowRoutes = (parsed.routes || []).filter((route) => route.activation);
				if (workflowRoutes.length) {
					pi.appendEntry("devrules-workflow-plan", {
						schemaVersion: 1,
						planId: parsed.receiptId || "",
						status: "detected",
						compatibilityMode: "route-closure",
						routes: workflowRoutes.map((route) => ({ id: route.id, activation: route.activation })),
					});
				}
				evidenceRouting.noteTurnReceipt(event.prompt, parsed);
				if (parsed.routes?.length || parsed.requiredReads?.length || parsed.interpretation?.status === "ambiguous") {
					hasRuleRoute = Boolean(parsed.routes?.length || parsed.requiredReads?.length);
					requiredSkillIds = [...new Set((parsed.routes || [])
						.flatMap((route) => route.activation?.requiredSkills || []))];
					additions.push(renderRoutingContext(parsed));
				}
			}
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			if (!routeFailureNotified && ctx.hasUI) {
				ctx.ui.notify(`devrules routing unavailable: ${detail.slice(0, 180)}`, "warning");
				routeFailureNotified = true;
			}
			additions.push(`## DevRules adapter diagnostic\n\nRouting was unavailable for this turn: ${detail.slice(0, 240)}. Do not claim DevRules route compliance; continue from trusted project context without weakening any safety gate.`);
		}
		const requiredSkills = skillContextForRequiredIds(requiredSkillIds, event.prompt);
		if (requiredSkills.missing.length) {
			additions.push(`## DevRules workflow dispatch diagnostic\n\nRequired governed Skills are unavailable from the current sealed profile: ${requiredSkills.missing.join(", ")}. Do not claim workflow fulfillment; repair Skill governance or use a declared alternative before implementation.`);
		}
		if (requiredSkills.deferred.length) {
			additions.push(`## DevRules workflow dispatch budget\n\nRequired governed Skills exceed this turn's bounded injection budget: ${requiredSkills.deferred.join(", ")}. Dispatch them in the next bounded step before implementation; do not claim workflow fulfillment yet.`);
		}
		const skillContext = requiredSkills.context
			|| await skillContextForTurn(event.prompt, repo, !hasRuleRoute);
		if (skillContext) additions.push(skillContext);
		if (!additions.length) return;
		return { systemPrompt: `${event.systemPrompt}\n\n${additions.join("\n\n")}` };
	});

	pi.registerCommand("devroutes", {
		description: "Show the evidence-routing state machine status (execution guarantee M1)",
		handler: async (_args, ctx) => {
			if (!evidenceRouting.active()) {
				ctx.ui.notify("Evidence routing is not active in this session (no compiled registry or init failure).", "warning");
				return;
			}
			const status = evidenceRouting.status();
			const sticky = status.stickyActive
				? `sticky routes: ${status.stickyRoutes.join(", ")}`
				: "no sticky evidence route yet";
			ctx.ui.notify(
				`evidence routing: ${status.selectedCount} selected, ${status.requeryCount} requerie(s), ${status.evidenceLogged} evidence entries, fast index ${status.fastIndexNodes} node(s); ${sticky}`,
				"info",
			);
		},
	});

	pi.registerCommand("devrules-skill", {
		description: "Route a task through governed DevRules Skill discovery",
		handler: async (rawArgs, ctx) => {
			const query = rawArgs.trim();
			if (!skillIndex) {
				ctx.ui.notify("DevRules skill dispatch is unavailable; inspect /devrules-status and the manifest before routing.", "warning");
				return;
			}
			if (!query) {
				ctx.ui.notify(`DevRules skill dispatch is ready with ${skillIndex.activeSkillCount} hot + ${skillIndex.coldSkillCount || 0} cold skill(s). Usage: /devrules-skill <task>`, "info");
				return;
			}
			const receipt = routeSkillDispatch(skillIndex, query, { limit: 2 })
				|| await lazyReceiptCached(ctx.cwd, query);
			if (!receipt) {
				ctx.ui.notify("No governed Skill matched this task.", "info");
				return;
			}
			rememberSkillReceipt(receipt);
			const selected = receipt.selected.map((skill: any) => `${skill.skillId} (${skill.instructionPath})`).join(", ");
			const instruction = receipt.status === "candidates"
				? `Consider the low-confidence DevRules candidates ${receipt.receiptId}: ${selected}. Choose at most one from semantic intent; read its SKILL.md only if it truly applies.`
				: `Apply the governed DevRules skill route ${receipt.receiptId}: ${selected}. Read at most one selected SKILL.md before acting.`;
			pi.sendUserMessage(`${instruction} Original task: ${query}`);
		},
	});

	pi.registerCommand("devrules-status", {
		description: "Show the read-only DevRules health snapshot and last routing receipt",
		handler: async (_args, ctx) => {
			const health = healthSnapshot.length
				? healthSnapshot.map((check) => {
					const mode = check.mode ? `@${check.mode}` : "";
					const detail = check.id === "skill-dispatch" && check.detail ? `(${check.detail})` : "";
					return `${check.id}=${check.status}${mode}${detail}`;
				}).join(", ")
				: "health checks have not completed";
			const route = lastRoute?.receiptId
				? `last route ${lastRoute.receiptId}${lastRoute.compatibilityMode ? `@${lastRoute.compatibilityMode}` : ""}`
				: "no route receipt yet";
			const skillRoute = lastSkillRoute?.receiptId ? `last skill ${lastSkillRoute.receiptId}` : "no skill receipt yet";
			ctx.ui.notify(`${health}; ${route}; ${skillRoute}`, healthSnapshot.some((check) => check.status === "failed") ? "warning" : "info");
		},
	});

	return {
		continuationContext(prompt = "") {
			if (prompt) {
				const profiled = skillIndex ? routeSkillDispatch(skillIndex, prompt, { limit: 2 }) : null;
				if (profiled) return skillContextForPrompt(prompt);
				return lastSkillRoute?.queryDigest === skillQueryDigest(prompt) ? renderSkillDispatchContext(lastSkillRoute) : "";
			}
			if (!skillIndex || lastSkillRoute?.catalogDigest !== skillIndex.catalogDigest || lastSkillRoute?.sealedCatalogDigest !== skillIndex.sealedCatalogDigest) return "";
			return renderSkillDispatchContext(lastSkillRoute);
		},
		lastSkillReceipt() {
			return lastSkillRoute;
		},
		workflowDescriptor() {
			const routeIds = [...new Set((lastRoute?.routes || []).map((route) => metadataId(route.id, "route")))];
			const evidenceIds = [...new Set((lastRoute?.routes || [])
				.flatMap((route) => route.activation?.requiredEvidence || [])
				.map((id) => metadataId(id, "evidence")))];
			return {
				planId: metadataId(lastRoute?.receiptId, "pi-route-plan"),
				routeIds,
				criterionIds: [...new Set([
					"requested-outcome",
					...routeIds.map((id) => `route:${id}`),
					...evidenceIds.map((id) => `evidence:${id}`),
					"verification",
				])],
			};
		},
	} satisfies DevRulesRoutingService;
}
