import { strict as assert } from 'node:assert';
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { type PluginHost, registerLocalImages } from '../src/index.ts';
import { SIZES, type Config, type ImageGenerationProvider, createProvider, generate, isLoopbackUrl, resolveConfig, resolveModel, resolveSize } from '../src/provider.ts';

type Request = Parameters<ImageGenerationProvider['generateImage']>[0];
type Handler = (body: Record<string, unknown>, res: ServerResponse) => void;

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const servers: Server[] = [];
after(() => Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve)))));

async function imageServer(handler: Handler): Promise<{ baseUrl: string; bodies: Record<string, unknown>[] }> {
  const bodies: Record<string, unknown>[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => {
      raw += chunk.toString();
    });
    req.on('end', () => {
      const body: Record<string, unknown> = JSON.parse(raw);
      bodies.push(body);
      handler(body, res);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address: AddressInfo | string | null = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { baseUrl: `http://127.0.0.1:${port}`, bodies };
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function ok(model: string, count: number) {
  return {
    model,
    images: Array.from({ length: count }, (_, i) => ({ pngBase64: PNG.toString('base64'), seed: 40 + i })),
    timings: { waitSeconds: 0.5, loadSeconds: 4, generateSeconds: 1.5 },
  };
}

function request(overrides: Partial<Request> = {}): Request {
  return { provider: 'local-images', model: 'everyday', prompt: 'a red fox in snow', cfg: {}, ...overrides };
}

const config = (baseUrl: string): Config => ({ baseUrl, models: ['everyday', 'realism'] });

test('a non-loopback baseUrl leaves the provider unconfigured, so prompts never leave the machine', () => {
  assert.equal(resolveConfig({ baseUrl: 'http://192.168.1.20:7860', models: ['everyday'] }), undefined);
  assert.equal(resolveConfig({ baseUrl: 'https://images.example.com', models: ['everyday'] }), undefined);
  assert.equal(resolveConfig({ baseUrl: 'file:///tmp/x', models: ['everyday'] }), undefined);
  assert.equal(isLoopbackUrl('http://127.0.0.1.example.com:80'), false);
  assert.equal(isLoopbackUrl('http://[::1]:7860'), true);
});

test('loopback baseUrls on http and https, by address or by localhost, configure the provider', () => {
  for (const baseUrl of ['http://127.0.0.1:7860', 'https://127.0.0.1:7860', 'http://localhost:7860', 'https://localhost:7860', 'http://[::1]:7860', 'https://[::1]:7860']) {
    assert.equal(isLoopbackUrl(baseUrl), true, baseUrl);
    assert.deepEqual(resolveConfig({ baseUrl, models: ['everyday'] }), { baseUrl, models: ['everyday'] }, baseUrl);
  }
});

test('a loopback baseUrl with a query, fragment or credentials leaves the provider unconfigured, since every request to it would break', () => {
  for (const baseUrl of ['http://127.0.0.1:7860?x=1', 'http://127.0.0.1:7860?', 'http://127.0.0.1:7860#top', 'http://u:p@127.0.0.1:7860', 'http://u@127.0.0.1:7860']) {
    assert.equal(resolveConfig({ baseUrl, models: ['everyday'] }), undefined, baseUrl);
  }
  assert.equal(isLoopbackUrl('http://127.0.0.1:7860/api'), true);
});

test('config without models is unconfigured; duplicates and a trailing slash are dropped', () => {
  assert.equal(resolveConfig({ baseUrl: 'http://127.0.0.1:7860', models: [] }), undefined);
  assert.equal(resolveConfig({ baseUrl: 'http://127.0.0.1:7860' }), undefined);
  assert.deepEqual(resolveConfig({ baseUrl: 'http://127.0.0.1:7860/', models: ['a', 'a', '', 'b'] }), {
    baseUrl: 'http://127.0.0.1:7860',
    models: ['a', 'b'],
  });
});

test('an unknown model fails before any request reaches the server', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  await assert.rejects(generate(request({ model: 'missing' }), config(server.baseUrl)), /unknown model/);
  assert.equal(server.bodies.length, 0);
});

test('a provider-qualified model ref picks the same model', () => {
  assert.equal(resolveModel('local-images/realism', config('http://127.0.0.1:1')), 'realism');
});

test('an aspect ratio maps to its size, and an unsupported size falls back to square', () => {
  assert.deepEqual(resolveSize({ aspectRatio: '16:9' }), { width: 1344, height: 768 });
  assert.deepEqual(resolveSize({ size: '832x1216' }), { width: 832, height: 1216 });
  assert.deepEqual(resolveSize({ size: '4096x4096' }), { width: 1024, height: 1024 });
});

test('an extra size reaches the server for its own model only, instead of coming out at one megapixel', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  const resolved = resolveConfig({ baseUrl: server.baseUrl, models: ['everyday', 'realism'], extraSizesByModel: { everyday: ['2048x1152', 7, 'big', '0x720'] } });
  assert.ok(resolved);
  assert.deepEqual(createProvider(() => resolved).capabilities.geometry?.sizesByModel, { everyday: [...SIZES, '2048x1152'], realism: SIZES });
  await generate(request({ size: '2048x1152' }), resolved);
  await generate(request({ model: 'realism', size: '2048x1152' }), resolved);
  assert.deepEqual(server.bodies.map((body) => [body.width, body.height]), [[2048, 1152], [1024, 1024]]);
});

test('generate sends the picked model and returns PNGs naming model, seed and time', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), Number(body.count))));
  const result = await generate(request({ model: 'realism', count: 2, aspectRatio: '2:3' }), config(server.baseUrl));
  assert.deepEqual(server.bodies[0], { model: 'realism', prompt: 'a red fox in snow', width: 832, height: 1216, count: 2 });
  assert.equal(result.model, 'realism');
  assert.equal(result.images.length, 2);
  assert.deepEqual(result.images[0]?.buffer, PNG);
  assert.equal(result.images[0]?.mimeType, 'image/png');
  assert.equal(result.images[1]?.fileName, 'realism-41.png');
  assert.equal(result.images[0]?.metadata?.caption, 'realism · seed 40 · 6.0 s');
});

test('a seed above 2^53 keeps every digit in the caption, file name and metadata', async () => {
  const server = await imageServer((_body, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(`{"model":"everyday","images":[{"pngBase64":"${PNG.toString('base64')}","seed":18446744073709551615}]}`);
  });
  const result = await generate(request(), config(server.baseUrl));
  assert.equal(result.images[0]?.fileName, 'everyday-18446744073709551615.png');
  assert.equal(result.images[0]?.metadata?.seed, '18446744073709551615');
  assert.equal(result.images[0]?.metadata?.caption, 'everyday · seed 18446744073709551615');
});

test('a seed sent as a JSON string is refused like any malformed seed', async () => {
  const server = await imageServer((_body, res) => json(res, 200, { model: 'everyday', images: [{ pngBase64: PNG.toString('base64'), seed: '7' }] }));
  await assert.rejects(generate(request(), config(server.baseUrl)), /seed/);
});

test('an unreachable server fails with the connection error', async () => {
  const closed = await imageServer(() => {});
  const port = new URL(closed.baseUrl).port;
  await new Promise((resolve) => servers.pop()?.close(resolve));
  await assert.rejects(generate(request(), config(`http://127.0.0.1:${port}`)), /ECONNREFUSED/);
});

test('a server that never answers fails with the timeout', async () => {
  const pending: ServerResponse[] = [];
  const server = await imageServer((_body, res) => pending.push(res));
  await assert.rejects(generate(request({ timeoutMs: 50 }), config(server.baseUrl)), /did not answer/);
  for (const res of pending) {
    res.end();
  }
});

// The request's own timeout is far above the test's: a cancel that never reaches the request fails here, not as a timeout.
test('a cancelled request ends at once instead of waiting for the image', { timeout: 5000 }, async () => {
  const cancel = new AbortController();
  const pending: ServerResponse[] = [];
  const server = await imageServer((_body, res) => {
    pending.push(res);
    cancel.abort();
  });
  await assert.rejects(generate(request({ signal: cancel.signal, timeoutMs: 60_000 }), config(server.baseUrl)), /cancelled/);
  for (const res of pending) {
    res.end();
  }
});

test('a redirect from the server is refused, so the prompt goes nowhere else', async () => {
  const other = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  const server = await imageServer((_body, res) => {
    res.writeHead(307, { location: `${other.baseUrl}/v1/images` });
    res.end();
  });
  await assert.rejects(generate(request(), config(server.baseUrl)), /redirect/i);
  assert.deepEqual(other.bodies, []);
});

test('more images than the provider allows are capped at four', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), Number(body.count))));
  await generate(request({ count: 9 }), config(server.baseUrl));
  assert.equal(server.bodies[0]?.count, 4);
});

test('a server error reaches the agent with its status and message', async () => {
  const server = await imageServer((_body, res) => json(res, 503, { error: 'model loading failed' }));
  await assert.rejects(generate(request(), config(server.baseUrl)), /503.*model loading failed/);
});

test('a response without image data is an error, not an empty success', async () => {
  const server = await imageServer((_body, res) => json(res, 200, { model: 'everyday', images: [{ seed: 1 }] }));
  await assert.rejects(generate(request(), config(server.baseUrl)), /without data/);
  const empty = await imageServer((_body, res) => json(res, 200, { model: 'everyday', images: [] }));
  await assert.rejects(generate(request(), config(empty.baseUrl)), /no images/);
  const blank = await imageServer((_body, res) => json(res, 200, { model: 'everyday', images: [{ pngBase64: '', seed: 1 }] }));
  await assert.rejects(generate(request(), config(blank.baseUrl)), /not a PNG/);
  const jpeg = Buffer.from('ffd8ffe000104a46', 'hex').toString('base64');
  const notPng = await imageServer((_body, res) => json(res, 200, { model: 'everyday', images: [{ pngBase64: jpeg, seed: 1 }] }));
  await assert.rejects(generate(request(), config(notPng.baseUrl)), /not a PNG.*seed 1/);
});

test('an edit request sends its reference image to the server as base64', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  await generate(request({ inputImages: [{ buffer: PNG, mimeType: 'image/png' }] }), config(server.baseUrl));
  assert.deepEqual(server.bodies[0]?.inputImage, { base64: PNG.toString('base64'), mimeType: 'image/png' });
});

test('a plain generate request carries no reference image', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  await generate(request(), config(server.baseUrl));
  assert.equal('inputImage' in (server.bodies[0] ?? {}), false);
});

test('more than one reference image is refused before any request', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  const img = { buffer: PNG, mimeType: 'image/png' };
  await assert.rejects(generate(request({ inputImages: [img, img] }), config(server.baseUrl)), /reference image/);
  assert.equal(server.bodies.length, 0);
});

test('register lists the configured models with the first as default', () => {
  const registered: ImageGenerationProvider[] = [];
  const api: PluginHost = {
    pluginConfig: { baseUrl: 'http://127.0.0.1:7860', models: ['everyday', 'realism'] },
    registerImageGenerationProvider: (provider) => registered.push(provider),
  };
  registerLocalImages(api);
  assert.equal(registered[0]?.defaultModel, 'everyday');
  assert.deepEqual(registered[0]?.models, ['everyday', 'realism']);
  assert.equal(registered[0]?.capabilities.edit.enabled, true);
  assert.equal(registered[0]?.capabilities.edit.maxInputImages, 1);
  assert.equal(registered[0]?.isConfigured?.({}), true);
});

test('the provider declares no resolution support, so OpenClaw infers none and warns about none', () => {
  const { capabilities } = createProvider(() => config('http://127.0.0.1:7860'));
  assert.equal(capabilities.generate.supportsResolution, false);
  assert.equal(capabilities.edit.supportsResolution, false);
});

test('register warns and reports unconfigured when the config is missing', async () => {
  const warnings: string[] = [];
  const registered: ImageGenerationProvider[] = [];
  registerLocalImages({ logger: { warn: (m: string) => warnings.push(m) }, registerImageGenerationProvider: (p) => registered.push(p) });
  assert.match(warnings[0] ?? '', /not configured/);
  assert.equal(registered[0]?.isConfigured?.({}), false);
  await assert.rejects(registered[0]?.generateImage(request()) ?? Promise.resolve(), /not configured/);
});

test('a host that reads only isConfiguredAsync sees whether the provider is configured', async () => {
  const state: { config?: Config } = { config: config('http://127.0.0.1:7860') };
  const provider = createProvider(() => state.config);
  assert.equal(await provider.isConfiguredAsync?.({}), true);
  state.config = undefined;
  assert.equal(await provider.isConfiguredAsync?.({}), false);
});

test('createProvider reads the config at call time, so a config change needs no re-register', async () => {
  const server = await imageServer((body, res) => json(res, 200, ok(String(body.model), 1)));
  const state: { config?: Config } = {};
  const provider = createProvider(() => state.config);
  await assert.rejects(provider.generateImage(request()), /not configured/);
  state.config = config(server.baseUrl);
  const result = await provider.generateImage(request());
  assert.equal(result.images.length, 1);
});
