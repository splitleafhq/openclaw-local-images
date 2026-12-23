# Verification

What has been checked, and how. Anything not yet seen on a live gateway is marked unverified.

| Claim | Source | Status |
|---|---|---|
| A plugin registers an image provider with `api.registerImageGenerationProvider` and declares it in `contracts.imageGenerationProviders` | openclaw 2026.10.5 `docs/plugins/architecture.md`, `docs/plugins/manifest/capabilities.md` | Docs; unverified live |
| The agent picks a model per call with `image_generate model=<provider>/<model>` | openclaw 2026.10.5 `docs/tools/image-generation.md` (`model` parameter) | Docs; unverified live |
| `action=list` shows the provider's `models` | same page, "Inspect at runtime" | Docs; unverified live |
| The completion reply shows the image's `metadata.caption` (model, seed, time) | not documented | Checked on openclaw 2026.10.5: not shown; the agent's reply had no caption line. The server log is the record |
| The agent picks the provider's default model and gets one image back through `image_generate` | live gateway, openclaw 2026.10.5 | Checked |
| `openclaw/plugin-sdk/image-generation` ships no type declarations, so types come from the registrar | openclaw 2026.10.3 `dist/plugin-sdk/` (no `image-generation.d.ts`) | Checked |
| A copy install loads the committed `dist/` | isolated `OPENCLAW_STATE_DIR`, openclaw 2026.10.8: `plugins install <checkout> --force --accept-capabilities` and a config, then `plugins inspect local-images --runtime --json` | Checked: `status: loaded` from `dist/index.js`, provider `local-images`. Without `dist/`: "requires compiled runtime output for TypeScript entry ./src/index.ts" |
| Requests go through `fetchWithSsrFGuard`: a cancel ends them, `timeoutMs` above 300 s holds, `HTTP_PROXY` is ignored and a redirect is refused | openclaw 2026.10.3 and 2026.12.18, `docs/plugins/sdk-subpaths.md` (`plugin-sdk/ssrf-runtime`) | Checked by calling the provider on both versions against a fake server; unverified live. A cancel of `openclaw infer image generate` reaches the provider on 2026.12.18, not on 2026.10.3 |
