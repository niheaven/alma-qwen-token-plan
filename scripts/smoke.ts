// Runtime smoke test for the plugin, run with Bun (the runtime Alma uses).
// Not part of the plugin: verifies activate() against a fake plugin context.
import { activate } from "../main.ts";

interface ProviderLike {
	isAuthenticated(): Promise<boolean>;
	getModels(): Promise<unknown[]>;
	fetchModels(): Promise<unknown[]>;
	authenticate(): Promise<unknown>;
	getSDKConfig(): Promise<unknown>;
}

const secrets = new Map<string, string>();
const local = new Map<string, unknown>();
const providers: Record<string, ProviderLike> = {};
const commands: Record<string, () => Promise<unknown>> = {};
const notifications: string[] = [];

let inputAnswer: string | undefined = "sk-sp-invalid";

const context = {
	id: "qwen-token-plan",
	logger: {
		info: () => {},
		warn: () => {},
		error: (...args: unknown[]) => console.error("[plugin error]", ...args),
		debug: () => {},
	},
	storage: {
		local: {
			get: async (key: string) => local.get(key),
			set: async (key: string, value: unknown) => void local.set(key, value),
			delete: async (key: string) => void local.delete(key),
		},
		secrets: {
			get: async (key: string) => secrets.get(key),
			set: async (key: string, value: string) => void secrets.set(key, value),
			delete: async (key: string) => void secrets.delete(key),
		},
	},
	providers: {
		register: (definition: ProviderLike & { id: string }) => {
			providers[definition.id] = definition;
			return { dispose: () => {} };
		},
	},
	commands: {
		register: (id: string, handler: () => Promise<unknown>) => {
			commands[id] = handler;
			return { dispose: () => {} };
		},
	},
	ui: {
		showNotification: (message: string) => notifications.push(message),
		showError: (message: string) => notifications.push(`ERROR ${message}`),
		showWarning: (message: string) => notifications.push(`WARN ${message}`),
		showInputBox: async () => inputAnswer,
	},
};

// The fake context is structurally compatible with PluginContext for the parts
// activate() touches; the SDK type is not exported in a narrower form.
const activation = await activate(context as never);
console.log("registered providers:", Object.keys(providers));
console.log("registered commands:", Object.keys(commands));

const provider = providers["qwen-token-plan"];
if (!provider) throw new Error("the provider did not register");

console.log("authenticated before login:", await provider.isAuthenticated());

const fallback: Array<{ id: string; capabilities: unknown }> =
	(await provider.getModels()) as never;
console.log(
	"fallback catalog:",
	fallback.length,
	"models; first:",
	fallback[0]?.id,
	fallback[0]?.capabilities,
);

// A key neither host knows must fail with the region message, not throw.
console.log("login with a bogus key:", await provider.authenticate());

inputAnswer = undefined;
console.log("login cancelled:", await provider.authenticate());

// Not logged in: no SDK config, and the plugin must say so rather than crash.
try {
	await provider.getSDKConfig();
	console.log("getSDKConfig: unexpectedly succeeded");
} catch (error) {
	console.log("getSDKConfig while logged out:", (error as Error).message);
}

activation.dispose();
console.log("notifications:", notifications);
