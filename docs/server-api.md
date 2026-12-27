# Image server API

The plugin talks to one HTTP server on loopback. Any runtime can sit behind it (MLX, Draw Things, PyTorch); the server owns loading, unloading and the per-image log.

`baseUrl` is the server's origin and an optional path: a query, fragment or credentials leave the provider unconfigured.

## `POST /v1/images`

Request (JSON):

| Field | Type | Notes |
|---|---|---|
| `model` | string | One of the plugin's configured `models` |
| `prompt` | string | Passed through unchanged |
| `width`, `height` | integer | One of the sizes in `src/provider.ts` (`SIZES`), or one the config lists for this model (`extraSizesByModel`) |
| `count` | integer | 1–4 |
| `inputImage` | object, optional | `{ "base64": string, "mimeType": string }`: a reference image to edit or build from (a sketch, an earlier result). The server decides what the model does with it (edit, or refine at a set strength) |

Response `200` (JSON):

| Field | Type | Notes |
|---|---|---|
| `model` | string | The model that ran |
| `images` | array | `{ "pngBase64": string, "seed": number }`, at least one. `pngBase64` must decode to data starting with the PNG signature; anything else, an empty string included, fails the whole request. A seed above 2^53 − 1 keeps its exact digits: the plugin reads it from the response text and puts it in the image metadata as a decimal string |
| `timings` | object, optional | `waitSeconds` (queued behind another image), `loadSeconds` (cold load or model swap), `generateSeconds` |

Response `429` (JSON `{ "reason": "busy", "error": string }`, header `Retry-After` in seconds): a heavy model was requested and it could not start. Heavy models run only alone. A heavy request waits up to the server's `heavyWaitSeconds` (default 60) for in-flight images to finish, holding a reservation: images arriving meanwhile queue behind it. It is refused with 429 when that wait runs out, or at once when another heavy request is already waiting or rendering. Light requests never get 429; they wait behind a heavy one. `Retry-After` is the heavy model's typical render time. `error` names a light model to use instead. A server that checks free memory before a load answers 429 with `reason: memory`, for any model.

Response `413` (JSON `{ "reason": "too_large", "error": string }`): the request body is over 25 MB. The server refuses it without reading it.

A redirect is refused, not followed: the prompt goes to `baseUrl` and nowhere else.

Any other status is an error; the plugin passes the status and the first 300 characters of the body to the agent.

## Expected server behaviour

- Load a model on its first request and keep it warm; unload after an idle timeout the server sets.
- Generate one request at a time; later requests wait (`waitSeconds`).
- Log each image: model, seed, the three timings, and anything else the operator needs to judge contention.
