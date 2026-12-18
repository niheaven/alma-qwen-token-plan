import assert from "node:assert/strict";
import { test } from "node:test";
import {
	clampEffort,
	FALLBACK_IDS,
	idsFromCatalog,
	isResponsesModel,
	modelsFor,
	reasoningLevelsFor,
} from "../lib/models.ts";

test("Responses-capable chat models are offered", () => {
	for (const id of [
		"qwen4-max",
		"auto",
		"deepseek-v4-pro",
		"glm-5.2",
		"glm-5.3",
		"glm-5.4",
		"kimi-k3.1-pro",
	]) {
		assert.equal(isResponsesModel(id), true, id);
	}
});

test("chat-only Anthropic-wire ids and media ids are filtered out", () => {
	for (const id of [
		"glm-5",
		"glm-5.1",
		"kimi-k2.5",
		"MiniMax-M2.5",
		"qwen-image-3.0-pro",
		"wan2.7-image",
		"wan3.0-video",
		"happywan",
		"qwen-audio-3.0-tts-plus",
		"qwen3.8-omni",
		"text-embedding-v4",
		"something-else",
	]) {
		assert.equal(isResponsesModel(id), false, id);
	}
});

test("capabilities come from the known table, then from family heuristics", () => {
	const [max, glm, deepseek] = modelsFor([
		"qwen4-max",
		"glm-5.3",
		"deepseek-v4-pro",
	]);
	assert.equal(max?.capabilities.vision, true);
	assert.equal(max?.maxOutputTokens, 262_144);
	assert.equal(max?.capabilities.reasoning, true);
	assert.equal(glm?.capabilities.vision, false);
	assert.equal(deepseek?.capabilities.vision, false);
	assert.equal(deepseek?.maxOutputTokens, 393_216);

	const [unknown] = modelsFor(["qwen9.9-hypothetical"]);
	assert.equal(unknown?.contextWindow, 1_000_000);
	assert.equal(unknown?.maxOutputTokens, 65_536);
});

test("glm-5.4 is the first glm that takes images", () => {
	const [glm] = modelsFor(["glm-5.4"]);
	assert.equal(glm?.capabilities.vision, true);
	assert.equal(glm?.contextWindow, 1_048_576);
	assert.equal(glm?.maxOutputTokens, 131_072);
});

test("kimi-k3.1-pro carries its 1M window and 1M output", () => {
	const [kimi] = modelsFor(["kimi-k3.1-pro"]);
	assert.equal(kimi?.contextWindow, 1_048_576);
	assert.equal(kimi?.maxOutputTokens, 1_048_576);
	assert.equal(kimi?.capabilities.vision, true);
});

test("display names use the brand casing", () => {
	const names = Object.fromEntries(
		modelsFor([
			"qwen4-max",
			"deepseek-v4.1-flash-1017",
			"glm-5.4",
			"kimi-k3.1-pro",
		]).map((model) => [model.id, model.name]),
	);
	assert.equal(names["qwen4-max"], "Qwen 4 Max");
	assert.equal(names["deepseek-v4.1-flash-1017"], "DeepSeek V4.1 Flash 1017");
	assert.equal(names["glm-5.4"], "GLM 5.4");
	assert.equal(names["kimi-k3.1-pro"], "Kimi K3.1 Pro");
});

test("the catalog never repeats an id and keeps the fallback non-empty", () => {
	assert.deepEqual(
		modelsFor(["qwen4-max", "glm-5", "qwen4-max"]).map((model) => model.id),
		["qwen4-max"],
	);
	assert.equal(FALLBACK_IDS.length > 0, true);
	assert.equal(modelsFor(FALLBACK_IDS).length, FALLBACK_IDS.length);
});

test("default models take Alma's levels as-is, with minimal and none clamped to low", () => {
	for (const model of [
		"auto",
		"qwen3.7-max",
		"qwen3.6-plus",
		"kimi-k3.1-pro",
	]) {
		assert.equal(clampEffort(model, "low"), "low", model);
		assert.equal(clampEffort(model, "HIGH"), "high", model);
		assert.equal(clampEffort(model, "xhigh"), "xhigh", model);
		assert.equal(clampEffort(model, "max"), "max", model);
		assert.equal(clampEffort(model, "minimal"), "low", model);
		assert.equal(clampEffort(model, "none"), "low", model);
		assert.equal(clampEffort(model, "weird"), "low", model);
		assert.equal(clampEffort(model, undefined), undefined);
	}
});

test("qwen4-max documents only low, high and xhigh", () => {
	for (const model of ["qwen4-max", "qwen4-max-preview"]) {
		assert.equal(clampEffort(model, "minimal"), "low", model);
		assert.equal(clampEffort(model, "low"), "low", model);
		assert.equal(clampEffort(model, "medium"), "high", model);
		assert.equal(clampEffort(model, "high"), "high", model);
		assert.equal(clampEffort(model, "xhigh"), "xhigh", model);
		assert.equal(clampEffort(model, "max"), "xhigh", model);
		assert.equal(clampEffort(model, "none"), "low", model);
	}
});

test("qwen3.8 has no high or max: both land on xhigh", () => {
	for (const model of ["qwen3.8-max", "qwen3.8-flash"]) {
		assert.equal(clampEffort(model, "minimal"), "low", model);
		assert.equal(clampEffort(model, "low"), "low", model);
		assert.equal(clampEffort(model, "medium"), "medium", model);
		assert.equal(clampEffort(model, "high"), "xhigh", model);
		assert.equal(clampEffort(model, "xhigh"), "xhigh", model);
		assert.equal(clampEffort(model, "max"), "xhigh", model);
		assert.equal(clampEffort(model, "none"), "low", model);
	}
});

test("deepseek offers only low, high and max", () => {
	for (const model of [
		"deepseek-v4-pro",
		"deepseek-v4-pro-0813",
		"deepseek-v4-flash-0731",
		"deepseek-v4.1-flash",
		"deepseek-v4.1-flash-1017",
	]) {
		assert.equal(clampEffort(model, "minimal"), "low", model);
		assert.equal(clampEffort(model, "low"), "low", model);
		assert.equal(clampEffort(model, "medium"), "high", model);
		assert.equal(clampEffort(model, "high"), "high", model);
		assert.equal(clampEffort(model, "xhigh"), "max", model);
		assert.equal(clampEffort(model, "max"), "max", model);
		assert.equal(clampEffort(model, "none"), "low", model);
	}
});

test("glm-5.3 and glm-5.4 only accept low, high and max", () => {
	for (const model of ["glm-5.3", "glm-5.4"]) {
		assert.equal(clampEffort(model, "low"), "low", model);
		assert.equal(clampEffort(model, "high"), "high", model);
		assert.equal(clampEffort(model, "max"), "max", model);
		assert.equal(clampEffort(model, "medium"), "high", model);
		assert.equal(clampEffort(model, "xhigh"), "max", model);
		assert.equal(clampEffort(model, "minimal"), "low", model);
		assert.equal(clampEffort(model, "none"), "low", model);
	}
	assert.equal(clampEffort("glm-5.2", "low"), "high");
	assert.equal(clampEffort("glm-5.2", "none"), "high");
	assert.equal(clampEffort("glm-5.2", "xhigh"), "max");
});

test("Alma composer levels follow each model's offered thinking levels", () => {
	for (const model of [
		"auto",
		"qwen3.7-max",
		"qwen3.6-plus",
		"kimi-k3.1-pro",
		"qwen4-max",
		"qwen4-max-preview",
	]) {
		assert.deepEqual(
			reasoningLevelsFor(model),
			["low", "medium", "high", "xhigh", "max"],
			model,
		);
	}
	assert.deepEqual(reasoningLevelsFor("qwen3.8-max"), [
		"low",
		"medium",
		"xhigh",
	]);
	assert.deepEqual(reasoningLevelsFor("deepseek-v4-pro"), [
		"low",
		"high",
		"max",
	]);
	assert.deepEqual(reasoningLevelsFor("glm-5.2"), ["high", "max"]);
	assert.deepEqual(reasoningLevelsFor("glm-5.3"), ["low", "high", "max"]);
	assert.deepEqual(reasoningLevelsFor("glm-5.4"), ["low", "high", "max"]);
	assert.deepEqual(modelsFor(["glm-5.4"])[0]?.capabilities.reasoningLevels, [
		"low",
		"high",
		"max",
	]);
});

test("catalog ids are read out of the models payload", () => {
	assert.deepEqual(
		idsFromCatalog({
			object: "list",
			data: [{ id: "qwen4-max" }, { id: "glm-5" }, { name: "no id" }],
		}),
		["qwen4-max", "glm-5"],
	);
	assert.deepEqual(idsFromCatalog({ data: "nope" }), []);
	assert.deepEqual(idsFromCatalog(null), []);
});
