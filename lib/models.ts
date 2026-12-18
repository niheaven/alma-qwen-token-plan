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
		/** Offered thinking levels in Alma's composer vocabulary (no `off`). */
		reasoningLevels: string[];
	};
}

const NON_CHAT =
	/(image|audio|video|tts|asr|embed|rerank|wan|omni|livetranslate|realtime)/i;
const RESPONSES_FAMILY = /^(qwen|deepseek)/i;
/** Verified on /responses: glm-5.2, glm-5.3 and glm-5.4; glm-5 and glm-5.1 are agent-disabled. */
const RESPONSES_GLM = /^glm-(?:5\.[2-9]|[6-9])/i;
/** kimi-k3 and kimi-k3.1-pro speak the Responses wire; kimi-k2.* does not. */
const RESPONSES_KIMI = /^kimi-k3/i;
// Same text-only heuristic as pi: deepseek v4.1-flash takes images, so the
// v4-pro / v4-flash prefixes are the text-only ones.
const TEXT_ONLY_FAMILY =
	/^deepseek-v4-pro|^deepseek-v4-flash|^glm|^auto|^minimax/i;
const LEVEL_ORDER = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
] as const;
type Level = (typeof LEVEL_ORDER)[number];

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
 * Thinking levels the plan accepts per family, verified on the endpoint. A
 * level mapped to `null` is not offered at all; a missing one above is offered
 * with the same name. The shapes are copied from pi's per-model
 * `thinkingLevelMap`, so `clampEffort` lands on the same effort pi does for
 * every level.
 */
const EFFORT_MAP: {
	test: RegExp;
	levels: Partial<Record<Level, string | null>>;
}[] = [
	{
		// glm-5.3 / glm-5.4: low, high and max only.
		test: /^glm-5\.[34]/i,
		levels: {
			off: null,
			minimal: null,
			low: "low",
			medium: null,
			high: "high",
			xhigh: null,
			max: "max",
		},
	},
	{
		// glm-5.2: high and max only.
		test: /^glm-5\.2/i,
		levels: {
			off: null,
			minimal: null,
			low: null,
			medium: null,
			high: "high",
			xhigh: null,
			max: "max",
		},
	},
	{
		// qwen4-max documents only low/high/xhigh, with minimal→low and max→xhigh.
		test: /^qwen4-max/i,
		levels: {
			off: null,
			minimal: "low",
			low: "low",
			medium: "high",
			high: "high",
			xhigh: "xhigh",
			max: "xhigh",
		},
	},
	{
		// Qwen 3.8 offers low, medium and xhigh only.
		test: /^qwen3\.8/i,
		levels: {
			off: null,
			minimal: null,
			low: "low",
			medium: "medium",
			high: null,
			xhigh: "xhigh",
			max: null,
		},
	},
	{
		// deepseek offers low, high and max only.
		test: /^deepseek/i,
		levels: {
			off: null,
			minimal: null,
			low: "low",
			medium: null,
			high: "high",
			xhigh: null,
			max: "max",
		},
	},
];

/** What every other model takes: every level but `off` and `minimal`.
 * `off` is `null` so the effort is dropped and the provider default applies. */
const DEFAULT_LEVELS: Partial<Record<Level, string | null>> = {
	off: null,
	minimal: null,
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "xhigh",
	max: "max",
};

/** Alma's composer thinking-level vocabulary, in its own order. */
const COMPOSER_ORDER: Level[] = ["low", "medium", "high", "xhigh", "max"];

/** Offered levels: `null` is not offered, and xhigh/max need an explicit name. */
function offeredLevels(levels: Partial<Record<Level, string | null>>): Level[] {
	return LEVEL_ORDER.filter((level) => {
		const mapped = levels[level];
		if (mapped === null) return false;
		if (level === "xhigh" || level === "max") return mapped !== undefined;
		return true;
	});
}

/** The per-family thinking-level table for an id. */
function levelsFor(model: string): Partial<Record<Level, string | null>> {
	return (
		EFFORT_MAP.find((entry) => entry.test.test(model))?.levels ?? DEFAULT_LEVELS
	);
}

/**
 * The levels Alma's composer can offer for this model. Alma's vocabulary has no
 * `minimal` (pi collapses it onto `low`) and `off` is handled by the composer
 * itself, so only the offered levels among low..max are listed.
 */
export function reasoningLevelsFor(model: string): string[] {
	const present = new Set<string>(
		offeredLevels(levelsFor(model)).map((level) =>
			level === "minimal" ? "low" : level,
		),
	);
	return COMPOSER_ORDER.filter((level) => present.has(level));
}

/**
 * Clamps a thinking effort to a level the model accepts, the way pi's
 * `clampThinkingLevel` does: the requested level if offered, else the nearest
 * offered one (upwards first, then downwards, like pi). `undefined` means "send
 * no `reasoning` field at all", which is what `off` means on every model here
 * because none of them offers it.
 */
export function clampEffort(model: string, value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const raw = value.trim().toLowerCase();
	const wanted = raw === "none" ? "off" : raw;
	const levels = levelsFor(model);
	const offered = offeredLevels(levels);
	if (offered.length === 0) return undefined;

	let chosen: Level;
	if ((offered as string[]).includes(wanted)) {
		chosen = wanted as Level;
	} else {
		const index = (LEVEL_ORDER as readonly string[]).indexOf(wanted);
		if (index === -1) {
			chosen = offered[0];
		} else {
			chosen =
				LEVEL_ORDER.slice(index).find((level) => offered.includes(level)) ??
				LEVEL_ORDER.slice(0, index)
					.toReversed()
					.find((level) => offered.includes(level)) ??
				offered[0];
		}
	}

	if (chosen === "off") return undefined;
	return levels[chosen] ?? chosen;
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
			reasoningLevels: reasoningLevelsFor(id),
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
