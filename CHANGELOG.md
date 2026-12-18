# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the version follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-18

### Added

- Per-model `capabilities.reasoningLevels` so Alma's composer thinking selector only
  offers the levels a model actually takes (`low`..`max`, `minimal` folded onto `low`).

### Fixed

- Thinking levels are clamped per model the way pi's `thinkingLevelMap` does:
  `qwen4-max`, `qwen3.8-*` and `deepseek-*` no longer send levels they reject, and
  `max` passes through on models that accept it.
- `kimi-k3.1-pro` metadata (1M context and 1M output, image input) and brand-cased
  display names (GLM, Kimi, MiniMax).
- `deepseek-*` output limit (393,216) and `qwen3.7-plus` output limit (131,072).

## [0.1.0] - 2026-12-05

- Initial release: one `qwen-token-plan` provider over the plan's Responses wire, key
  login with region discovery, live catalog with persisted cache, glm-5.4 support.
