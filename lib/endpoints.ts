/**
 * Token Plan endpoints. Keys are region-specific: a key from one region is
 * rejected (401) by the other, so the region travels with the credential.
 */
export type Region = "cn" | "global";

export const REGIONS = {
	cn: {
		label: "China",
		baseUrl: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1",
	},
	global: {
		label: "International",
		baseUrl: "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1",
	},
} satisfies Record<Region, { label: string; baseUrl: string }>;

/** Order in which an entered key is tried, so login never asks for the region. */
export const REGION_ORDER: Region[] = ["cn", "global"];

export function resolveRegion(value: unknown): Region {
	// `sg` was the earlier name for the international host.
	if (value === "sg") {
		return "global";
	}
	return value === "global" || value === "cn" ? value : "cn";
}

export function baseUrlFor(region: Region): string {
	return REGIONS[region].baseUrl;
}
