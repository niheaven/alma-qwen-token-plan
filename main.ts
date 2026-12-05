/**
 * Qwen Token Plan for Alma
 *
 * Uses a personal or team Token Plan subscription (`sk-sp-…` key), in either
 * region, over the plan's OpenAI Responses wire. The catalog comes from
 * `GET /compatible-mode/v1/models`, so which models exist is decided by the
 * subscription and not by this plugin.
 */

import type { PluginActivation, PluginContext } from "alma-plugin-api";
import {
	baseUrlFor,
	REGION_ORDER,
	REGIONS,
	type Region,
	resolveRegion,
} from "./lib/endpoints.ts";
import {
	clampEffort,
	FALLBACK_IDS,
	idsFromCatalog,
	modelsFor,
} from "./lib/models.ts";

const SECRET_API_KEY = "api-key";
const SECRET_REGION = "region";
const IDS_CACHE_KEY = "model-ids-v1";
const CHECK_TIMEOUT_MS = 15_000;

interface Credential {
	apiKey: string;
	region: Region;
}

// Derived from fetch itself so the plugin typechecks without the DOM lib.
type FetchInput = Parameters<typeof globalThis.fetch>[0];
type FetchInit = Parameters<typeof globalThis.fetch>[1];

function requestUrl(input: FetchInput): string {
	if (typeof input === "string") return input;
	if (input instanceof URL) return input.href;
	return input.url;
}

/**
 * Rewrites an out-of-range thinking level in a `/responses` body, or returns
 * undefined when the request is left alone. Never throws: body shaping must not
 * block a request.
 */
function clampRequest(input: FetchInput, init: FetchInit): FetchInit {
	try {
		const raw = init?.body;
		if (typeof raw !== "string" || !/\/responses(\?|$)/.test(requestUrl(input)))
			return undefined;
		const body = JSON.parse(raw) as {
			model?: unknown;
			reasoning?: { effort?: unknown };
		};
		if (!body.reasoning || typeof body.reasoning !== "object") return undefined;
		const model = typeof body.model === "string" ? body.model : "";
		const effort = clampEffort(model, body.reasoning.effort);
		// `undefined` drops the key when serialised, which is what the plan wants
		// when the chosen level has no equivalent there.
		const next = {
			...body,
			reasoning: effort ? { ...body.reasoning, effort } : undefined,
		};
		return { ...init, body: JSON.stringify(next) };
	} catch {
		return undefined;
	}
}

export async function activate(
	context: PluginContext,
): Promise<PluginActivation> {
	const { logger, storage, providers, commands, ui } = context;

	logger.info("Qwen Token Plan plugin activating...");

	/** Stored credential, or the environment's, which skips the login. */
	let credential: Credential | undefined;
	/** Every chat-capable id the last fetch returned. */
	let ids: string[] = [...FALLBACK_IDS];

	// =========================================================================
	// Model catalog
	// =========================================================================

	let hydration: Promise<void> | null = null;

	/**
	 * Load the credential and the last catalog from storage. Memoized: the host
	 * does not reliably await initialize() before the first getModels() call.
	 */
	const ensureHydrated = (): Promise<void> => {
		hydration ??= (async () => {
			try {
				const storedKey = await storage.secrets.get(SECRET_API_KEY);
				const envKey = process.env.QWEN_TOKEN_PLAN_API_KEY?.trim();
				const apiKey = storedKey?.trim() || envKey;
				if (apiKey) {
					const storedRegion = await storage.secrets.get(SECRET_REGION);
					credential = {
						apiKey,
						region: resolveRegion(
							storedRegion ?? process.env.QWEN_TOKEN_PLAN_REGION,
						),
					};
				}
				const cached = await storage.local.get(IDS_CACHE_KEY);
				if (Array.isArray(cached) && cached.length > 0) {
					ids = cached.filter((id): id is string => typeof id === "string");
				}
			} catch (error) {
				logger.warn("Failed to load Qwen Token Plan state:", error);
			}
		})();
		return hydration;
	};

	const remember = (next: Credential, nextIds: string[]): void => {
		credential = next;
		ids = nextIds;
		void storage.secrets
			.set(SECRET_API_KEY, next.apiKey)
			.catch((error) => logger.warn("Failed to store the API key:", error));
		void storage.secrets
			.set(SECRET_REGION, next.region)
			.catch((error) => logger.warn("Failed to store the region:", error));
		void storage.local
			.set(IDS_CACHE_KEY, nextIds)
			.catch((error) =>
				logger.warn("Failed to store the model catalog:", error),
			);
	};

	/** `GET /models` for one region. Throws on anything but a 401/403. */
	const fetchIds = async (
		apiKey: string,
		region: Region,
	): Promise<string[] | "unauthorized"> => {
		const response = await globalThis.fetch(`${baseUrlFor(region)}/models`, {
			headers: {
				authorization: `Bearer ${apiKey}`,
				accept: "application/json",
			},
			signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
		});
		if (response.status === 401 || response.status === 403)
			return "unauthorized";
		if (!response.ok) {
			throw new Error(
				`Token Plan key check failed with HTTP ${response.status}`,
			);
		}
		return idsFromCatalog(await response.json());
	};

	/** Refresh the catalog for the current credential. Returns null when unavailable. */
	const refresh = async (): Promise<string[] | null> => {
		if (!credential) return null;
		try {
			const next = await fetchIds(credential.apiKey, credential.region);
			if (next === "unauthorized") {
				logger.warn("The stored Token Plan key is no longer accepted");
				return null;
			}
			ids = next;
			void storage.local.set(IDS_CACHE_KEY, next).catch(() => {});
			logger.info(
				`Fetched ${next.length} Token Plan model ids for ${REGIONS[credential.region].label}`,
			);
			return next;
		} catch (error) {
			logger.warn("Failed to refresh the Token Plan catalog:", error);
			return null;
		}
	};

	// =========================================================================
	// Login
	// =========================================================================

	/**
	 * Ask for the key and let the region be discovered: a key is only accepted by
	 * the host it was purchased in, so trying both is one prompt fewer than asking.
	 */
	const login = async (): Promise<{ success: boolean; error?: string }> => {
		const answer = await ui.showInputBox({
			title: "Qwen Token Plan",
			prompt: "Enter the Token Plan API key (sk-sp-…)",
			password: true,
		});
		const apiKey = answer?.trim();
		if (!apiKey) return { success: false, error: "No API key entered" };

		for (const region of REGION_ORDER) {
			try {
				const result = await fetchIds(apiKey, region);
				if (result === "unauthorized") continue;
				remember({ apiKey, region }, result);
				ui.showNotification(
					`Connected to Qwen Token Plan (${REGIONS[region].label}), ${modelsFor(result).length} models`,
					{ type: "success" },
				);
				logger.info(
					`Token Plan key accepted by the ${REGIONS[region].label} host`,
				);
				return { success: true };
			} catch (error) {
				const message =
					error instanceof Error ? error.message : "Key check failed";
				logger.error("Token Plan key check failed:", error);
				ui.showError(`Qwen Token Plan: ${message}`);
				return { success: false, error: message };
			}
		}

		const message =
			"This key was rejected by both the China and the international Token Plan host.";
		ui.showError(`Qwen Token Plan: ${message}`);
		return { success: false, error: message };
	};

	const logout = async (): Promise<void> => {
		credential = undefined;
		await storage.secrets.delete(SECRET_API_KEY);
		await storage.secrets.delete(SECRET_REGION);
		ui.showNotification("Logged out from Qwen Token Plan", { type: "info" });
	};

	// =========================================================================
	// Request shaping
	// =========================================================================

	/**
	 * The composer's thinking levels are Alma's own names (`max`, `none`, …) while
	 * the plan documents `low`/`medium`/`high`/`xhigh`. Rewriting the effort in
	 * flight keeps an out-of-range level from turning a turn into a 400.
	 */
	const createFetch = (): typeof globalThis.fetch => {
		return (input, init) =>
			globalThis.fetch(input, clampRequest(input, init) ?? init);
	};

	// =========================================================================
	// Provider
	// =========================================================================

	const definition = {
		name: "Qwen Token Plan",
		description:
			"Qwen, DeepSeek, GLM 5.2+ and Kimi k3 via your Token Plan subscription",
		authType: "api-key",
		sdkType: "openai-compatible",

		async initialize() {
			await ensureHydrated();
			if (credential) void refresh();
		},

		async isAuthenticated() {
			await ensureHydrated();
			return credential !== undefined;
		},

		authenticate: login,
		logout,

		async getModels() {
			await ensureHydrated();
			return modelsFor(ids);
		},

		async fetchModels() {
			await ensureHydrated();
			return modelsFor((await refresh()) ?? ids);
		},

		async getSDKConfig() {
			await ensureHydrated();
			if (!credential) throw new Error("Qwen Token Plan is not logged in");
			return {
				apiKey: credential.apiKey,
				baseURL: baseUrlFor(credential.region),
				fetch: createFetch(),
				useResponsesAPI: true,
			};
		},
	};

	// The published alma-plugin-api types describe a narrower provider (a single
	// chat-completion call); the runtime contract the built-in provider plugins
	// use is wider, so the definition is registered through that shape.
	type ProviderRegistration = Parameters<typeof providers.register>[0];
	const registration = { id: "qwen-token-plan", ...definition };
	// SAFETY: the published ProviderDefinition omits the fields this host reads
	// (authenticate, getSDKConfig, sdkType, initialize, fetchModels); `definition`
	// carries all of them, so the cast only widens the declared type.
	const provider = providers.register(
		registration as unknown as ProviderRegistration,
	);

	// =========================================================================
	// Commands
	// =========================================================================

	const loginCommand = commands.register("login", async () => {
		await login();
	});

	const logoutCommand = commands.register("logout", async () => {
		await logout();
	});

	const statusCommand = commands.register("status", async () => {
		await ensureHydrated();
		if (!credential) {
			ui.showNotification("Not connected to Qwen Token Plan", {
				type: "warning",
			});
			return;
		}
		ui.showNotification(
			`Qwen Token Plan (${REGIONS[credential.region].label}): ${modelsFor(ids).length} models`,
			{ type: "info" },
		);
	});

	logger.info("Qwen Token Plan plugin activated");

	return {
		dispose: () => {
			provider.dispose();
			loginCommand.dispose();
			logoutCommand.dispose();
			statusCommand.dispose();
			logger.info("Qwen Token Plan plugin deactivated");
		},
	};
}
