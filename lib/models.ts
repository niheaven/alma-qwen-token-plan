/**
 * The plan's model catalog. `GET /models` returns ids only, so capabilities come
 * from the verified table below, then from conservative family heuristics.
 *
 * Only ids that answer on the OpenAI Responses wire are offered: the plan's
 * Anthropic-compatible models (`glm-5`, `glm-5.1`, `kimi-k2.*`, `MiniMax-*`)
 * need a different SDK than a plugin provider can own, so they are filtered out
 * rather than listed and failing.
 */
export interface ProviderModel {
	id: string;
	name: string;
	contextWindow: number;
	maxOutputTokens: number;
	capabilities: {
		streaming: boolean;
		reasoning: boolean;
		functionCalling: boolean;
		vision: boolean;
		imageOutput: boolean;
	};
}

const NON_CHAT =
	/(image|audio|video|tts|asr|embed|rerank|wan|omni|livetranslate|realtime)/i;
const RESPONSES_FAMILY = /^(qwen|deepseek)/i;
/** Verified on /responses: glm-5.2, glm-5.3 and glm-5.4; glm-5 and glm-5.1 are agent-disabled. */
const RESPONSES_GLM = /^glm-(?:5\.[2-9]|[6-9])/i;
/** kimi-k3 and kimi-k3.1-pro speak the Responses wire; kimi-k2.* does not. */
const RESPONSES_KIMI = /^kimi-k3/i;
const TEXT_ONLY_FAMILY = /^(deepseek|glm|auto)/i;
const EFFORTS = new Set(["low", "medium", "high", "xhigh"]);

/** Whether an id is a chat model the Responses wire can serve. */
export function isResponsesModel(id: string): boolean {
	if (NON_CHAT.test(id)) return false;
	return (
		/^auto$/i.test(id) ||
		RESPONSES_FAMILY.test(id) ||
		RESPONSES_GLM.test(id) ||
		RESPONSES_KIMI.test(id)
	);
}

interface Known {
	contextWindow: number;
	maxTokens: number;
	vision: boolean;
}

const KNOWN: Record<string, Known> = {
	auto: { contextWindow: 1_000_000, maxTokens: 262_144, vision: true },
	"qwen4-max": { contextWindow: 1_000_000, maxTokens: 262_144, vision: true },
	"qwen4-max-preview": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: true,
	},
	"qwen3.8-max": { contextWindow: 1_000_000, maxTokens: 131_072, vision: true },
	"qwen3.8-flash": {
		contextWindow: 1_000_000,
		maxTokens: 131_072,
		vision: true,
	},
	"qwen3.7-max": {
		contextWindow: 1_000_000,
		maxTokens: 131_072,
		vision: false,
	},
	"qwen3.7-plus": {
		contextWindow: 1_000_000,
		maxTokens: 131_072,
		vision: true,
	},
	"qwen3.6-plus": { contextWindow: 1_000_000, maxTokens: 65_536, vision: true },
	"qwen3.6-flash": {
		contextWindow: 1_000_000,
		maxTokens: 65_536,
		vision: true,
	},
	"deepseek-v4-pro": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: false,
	},
	"deepseek-v4-pro-0813": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: false,
	},
	"deepseek-v4-flash-0731": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: false,
	},
	"deepseek-v4.1-flash": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: true,
	},
	"deepseek-v4.1-flash-1017": {
		contextWindow: 1_000_000,
		maxTokens: 393_216,
		vision: true,
	},
	"glm-5.2": { contextWindow: 1_048_576, maxTokens: 131_072, vision: false },
	"glm-5.3": { contextWindow: 1_048_576, maxTokens: 131_072, vision: false },
	// The first glm on the plan that takes images; earlier ones reject them with
	// "The current model only supports text modality".
	"glm-5.4": { contextWindow: 1_048_576, maxTokens: 131_072, vision: true },
	// kimi-k3.1-pro answers every effort value (probed: `none` returns no reasoning
	// item and 0 reasoning tokens, the rest think); window and output are both 1M.
	"kimi-k3.1-pro": {
		contextWindow: 1_048_576,
		maxTokens: 1_048_576,
		vision: true,
	},
};

/**
 * Thinking levels the plan accepts per family, verified on the endpoint. A model
 * absent from this table takes every level Alma sends except `max`, which
 * collapses onto `xhigh`. glm-5.3 and older reject `medium`/`xhigh`, and
 * glm-5.4 rejects `none`/`minimal`/`medium`/`xhigh`, so a wrong level is a 400.
 */
const EFFORT_MAP: { test: RegExp; levels: Record<string, string | null> }[] = [
	{
		test: /^glm-5\.[34]/i,
		levels: {
			none: null,
			minimal: "low",
			low: "low",
			medium: "high",
			high: "high",
			xhigh: "max",
			max: "max",
		},
	},
	{
		test: /^glm-5\.2/i,
		levels: {
			none: null,
			minimal: "high",
			low: "high",
			medium: "high",
			high: "high",
			xhigh: "max",
			max: "max",
		},
	},
];

/**
 * Clamps a thinking effort to a level the model accepts: `undefined` means "send
 * no `reasoning` field at all", so the provider default applies.
 */
export function clampEffort(model: string, value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const effort = value.trim().toLowerCase();
	const mapped = EFFORT_MAP.find((entry) => entry.test.test(model))?.levels[
		effort
	];
	if (mapped !== undefined) return mapped ?? undefined;
	if (effort === "none") return undefined;
	if (effort === "minimal") return "low";
	if (effort === "max") return "xhigh";
	return EFFORTS.has(effort) ? effort : "medium";
}

function prettyName(id: string): string {
	return id
		.replace(/^qwen/i, "Qwen ")
		.replace(/^deepseek/i, "DeepSeek ")
		.replace(/^glm/i, "GLM ")
		.replace(/^kimi/i, "Kimi ")
		.replace(/^minimax/i, "MiniMax ")
		.replace(/-/g, " ")
		.replace(/\b([a-z])/g, (s) => s.toUpperCase())
		.replace(/\s+/g, " ")
		.trim();
}

function buildModel(id: string): ProviderModel {
	const known = KNOWN[id];
	return {
		id,
		name: prettyName(id),
		contextWindow: known?.contextWindow ?? 1_000_000,
		maxOutputTokens:
			known?.maxTokens ?? (/^deepseek/i.test(id) ? 393_216 : 65_536),
		capabilities: {
			streaming: true,
			reasoning: true,
			functionCalling: true,
			vision: known?.vision ?? !TEXT_ONLY_FAMILY.test(id),
			imageOutput: false,
		},
	};
}

/** Catalog for the Responses wire, from the live ids (or the fallback snapshot). */
export function modelsFor(ids: readonly string[]): ProviderModel[] {
	const seen = new Set<string>();
	const models: ProviderModel[] = [];
	for (const id of ids) {
		if (seen.has(id) || !isResponsesModel(id)) continue;
		seen.add(id);
		models.push(buildModel(id));
	}
	return models;
}

/** Cold-start snapshot, used until a live catalog has ever been fetched. */
export const FALLBACK_IDS: readonly string[] = Object.keys(KNOWN);

/** Reads ids out of `GET /models`; ids are the only field the plan fills in. */
export function idsFromCatalog(payload: unknown): string[] {
	const data = (payload as { data?: unknown })?.data;
	if (!Array.isArray(data)) return [];
	const ids: string[] = [];
	for (const entry of data) {
		const id = (entry as { id?: unknown })?.id;
		if (typeof id === "string" && id) ids.push(id);
	}
	return ids;
}
