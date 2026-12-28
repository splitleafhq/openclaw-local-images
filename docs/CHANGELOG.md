# Changelog

## 0.2.0

- New setting `extraSizesByModel`: sizes a model takes besides the five usual ones, such as `2048x1152`. A request for one of them reaches the image server as asked. Without the setting nothing changes. The server has to accept the sizes.
- For a size that isn't listed, OpenClaw picks the closest shape first, then the closest area (2026.12.21). With `2048x1152` listed, a request for `1280x720` comes out at `2048x1152`.
- The server API names a second reason for a 429, `memory`: too little is free to load the model. Any model can get it.

## 0.1.2

- The provider answers `isConfiguredAsync`. OpenClaw removes `isConfigured` in its first January 2027 stable release (2026.12.18 `docs/plugins/sdk-migration/sqlite-async.md`); without the new hook, a request that names no model would fail there when `mediaModels.image.primary` isn't set.
- A cancelled request ends at once; it used to run until the image was done or the timeout passed.
- An edit no longer comes back with "Ignored unsupported overrides ... resolution=1K" when nobody asked for a resolution.
- A timeout above 300 s holds outside the gateway too; it used to end at 300 s with "could not reach the image server".
- A redirect from the image server is refused and `HTTP_PROXY` is ignored, so the prompt goes straight to the loopback `baseUrl`. The exception is OpenClaw's own `proxy.loopbackMode: "proxy"`.

## 0.1.1

- A loopback `baseUrl` with a query, fragment or credentials leaves the provider unconfigured instead of breaking every request.
- A seed above 2^53 − 1 keeps its exact digits in the caption, file name and metadata (as a decimal string).
- A server that is down or doesn't answer in time fails with a `local-images:` error naming the cause, not a bare `fetch failed` or `TimeoutError`.
- An image whose `pngBase64` is empty or doesn't decode to a PNG is an error; it used to come back as a successful empty or mislabelled `image/png`.
- Ships compiled `dist/`: an install runs npm without scripts, so it can't build one. `openclaw.runtimeExtensions` points at `./dist/index.js`, which OpenClaw loads from a copy or a load path. CI checks `dist/` matches a fresh build.
- Editing: one reference image per request is sent to the server as `inputImage` (base64 and MIME type); more than one is refused before any request.

- Image provider for a local image server on loopback: several configured models, the first as default, picked per call; PNG output with model, seed and timings in each image's metadata. Editing is off.
