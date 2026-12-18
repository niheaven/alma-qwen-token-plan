# alma-qwen-token-plan

A [Qwen Token Plan](https://bailian.console.aliyun.com) provider plugin for [Alma](https://alma.now).

It uses a personal or team Token Plan subscription (`sk-sp-…` key) in either region, and
lists whatever models the subscription actually has: the catalog comes from
`GET /compatible-mode/v1/models`, so a plan-specific model set needs no plugin update.

## What is offered

One provider, `Qwen Token Plan`, on the plan's OpenAI Responses wire:

| Model group                              | Notes                                                 |
| ---------------------------------------- | ----------------------------------------------------- |
| `qwen*` (`auto`, `qwen4-*`, `qwen3.8-*`) | flagship chat models, vision on most ids              |
| `deepseek*`                              | text chat                                             |
| `glm-5.2` and newer                      | agent-capable on `/responses`; `glm-5.4` takes images |
| `kimi-k3*`                               | agent-capable on `/responses`                         |

Everything else the plan might list is filtered out:

- ids that are not chat models (image, audio, video, TTS/ASR, embedding, rerank, `wan*`,
  `omni`, `realtime`);
- the plan's Anthropic-Messages-only group (`glm-5`, `glm-5.1`, `kimi-k2.*`, `MiniMax-*`).
  Those are agent-disabled on `/responses` (`Agent capabilities are not enabled for the
  current model`) and would need a second SDK, which one provider cannot own — so they are
  not listed at all rather than listed and failing.

## Install

1. Settings → Plugins → **Install Plugin**
2. Paste `https://github.com/niheaven/alma-qwen-token-plan` as the Git repository URL
3. **Install**

## Login

Settings → Providers → **Qwen Token Plan** → connect, and paste the `sk-sp-…` key.

The key's region is discovered rather than asked for: a key is only accepted by the host it
was purchased in, so the plugin tries China
(`token-plan.maas.qianwenaiapi.com`) first and then International
(`token-plan.maas.qwencloudapi.com`), and stores whichever answered. A key rejected by both
hosts is reported as such.

The key and the region are kept in the plugin's encrypted secrets store
(`storage.secrets`), never in settings JSON.

Without a login, the environment can supply the credential instead:

| Variable                  | Meaning                                          |
| ------------------------- | ------------------------------------------------ |
| `QWEN_TOKEN_PLAN_API_KEY` | the `sk-sp-…` key                                |
| `QWEN_TOKEN_PLAN_REGION`  | `cn` or `global` (default `cn`; `sg` = `global`) |

## Models

- The catalog is fetched on login and on every start (in the background), and persisted, so
  a cold start lists real models with real capabilities instead of a placeholder. The
  **Fetch** button in the provider settings forces a refresh.
- Context window, max output tokens and vision come from a verified table for known ids
  (`lib/models.ts`), then from conservative family heuristics.

## Thinking levels

The provider advertises the reasoning capability, so the composer's thinking level is
offered. Alma's level names (`none`, `minimal`, `max`, …) do not all exist on the plan, so
the request body is rewritten in flight, per model, the way pi's `clampThinkingLevel`
works: the requested level if the model offers it, else the nearest one it does (next
higher, then next lower). Sending an unsupported level is a 400 on these models.

- default (`auto`, `qwen3.7-*`, `qwen3.6-*`, `kimi-k3.1-pro`): every level except `none`
  and `minimal`; both land on `low`, and `max` is passed through as `max`
- `qwen4-max` / `qwen4-max-preview` (documents only `low`, `high`, `xhigh`):
  `minimal` → `low`, `medium` → `high`, `max` → `xhigh`
- `qwen3.8-*` (offers `low`, `medium`, `xhigh`): `minimal` → `low`, `high`/`max` → `xhigh`
- `deepseek-*` (offers `low`, `high`, `max`): `minimal` → `low`, `medium` → `high`,
  `xhigh` → `max`
- `glm-5.3` / `glm-5.4` (offers `low`, `high`, `max`): `minimal` → `low`,
  `medium` → `high`, `xhigh` → `max`
- `glm-5.2` (offers `high`, `max`): `none`/`minimal`/`low`/`medium` → `high`,
  `xhigh` → `max`

`none` never disables thinking on these models because none of them offers `off`; it
clamps up to the lowest level the model accepts.

## Commands

| Command                   | Purpose                                  |
| ------------------------- | ---------------------------------------- |
| `Qwen Token Plan: Login`  | Same key prompt as the provider settings |
| `Qwen Token Plan: Logout` | Delete the stored key                    |
| `Qwen Token Plan: Status` | Region and model count                   |

## Limitations

- **One account.** Re-login to switch region or plan; two subscriptions are not kept
  side by side.
- **Anthropic-wire models are not offered.** `glm-5`, `glm-5.1`, `kimi-k2.*` and
  `MiniMax-*` only answer on the plan's Anthropic-compatible endpoint.
- **Quota is not shown.** Token Plan quota is read from the Bailian console with an
  AK/SK pair or a console login, which the `sk-sp-…` inference key cannot do — so the
  provider advertises no quota.
- **No media.** Image/video generation, TTS/ASR and vision-describe helpers are not
  exposed as tools; only chat models are registered.
- Realtime voice and the decision model are not integrated.

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # node --test tests/*.test.ts
```

`scripts/smoke.ts` drives `activate()` against a fake plugin context (registration, the
fallback catalog, a rejected key, a cancelled login, and the logged-out SDK path). It needs
Bun, which is also the runtime that compiles the plugin inside Alma:

```bash
bun scripts/smoke.ts
```

## License

MIT.
