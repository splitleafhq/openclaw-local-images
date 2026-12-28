# openclaw-local-images

An OpenClaw plugin that generates and edits images through a local image server on loopback. You configure the models the server serves; the agent picks one per call.

## Install

```sh
openclaw plugins install git:file:///path/to/openclaw-local-images@<tag or commit> --force --accept-capabilities
openclaw plugins inspect local-images --runtime --json
```

Nothing needs building to install it: OpenClaw runs the built files in `dist/`. After a change to `src/`, run `npm run build`; an install doesn't do that. `--force` confirms a source that isn't on ClawHub, and `--accept-capabilities` confirms the image provider. Checked on OpenClaw 2026.10.8.

## Configure

```json5
{
  plugins: {
    entries: {
      "local-images": {
        config: {
          baseUrl: "http://127.0.0.1:7860",
          models: ["everyday", "realism"],
        },
      },
    },
  },
  agents: {
    defaults: {
      mediaModels: { image: { primary: "local-images/everyday" } },
    },
  },
}
```

| Key | What |
|---|---|
| `baseUrl` | The image server. Loopback only (`127.0.0.1`, `[::1]`, `localhost`); anything else leaves the provider unconfigured |
| `models` | Model ids the server serves; the first is the default |
| `extraSizesByModel` | Optional. Sizes a model takes besides the five below, such as `{ "everyday": ["2048x1152", "1152x2048", "2048x2048"] }`. The server has to accept them |

The agent can override the model per call: `image_generate model=local-images/realism`.

## The server

Any server that speaks [the image server API](docs/server-api.md). The plugin sends only a model, a prompt, a size, a count and, for an edit, one reference image, and returns the PNGs with model, seed and timings.

## Limits

- Editing: one reference image per request (`image_generate image=<path>`); the server decides how each model uses it.
- Sizes: 1024×1024, 832×1216, 1216×832, 768×1344, 1344×768, and a model's `extraSizesByModel`. An aspect ratio maps to the nearest of the five. For any other size OpenClaw picks the closest shape first, then the closest area (2026.12.21): with 2048×1152 listed, 1280×720 comes out as 2048×1152.

See [verification](docs/verification.md) for what's been checked against a live gateway.
