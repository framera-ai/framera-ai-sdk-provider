import { experimental_generateVideo as generateVideo } from 'ai';
import { describe, expect, it } from 'vitest';

import { createFramera } from './index';
import { frameraDurationFor, frameraResolutionFor } from './framera-video-model.js';

type Call = { url: string; method: string; body: unknown; headers: Record<string, string> };

/** A fake Framera API: the job is queued, then running, then succeeded (or failed). */
function fakeFramera(final: 'succeeded' | 'failed' = 'succeeded') {
  const calls: Call[] = [];
  const statuses = ['queued', 'running', final];
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined, headers });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/v1/videos')) return json(201, { id: 'job_1', status: 'queued', price: { amount: 1.6, currency: 'usd' } });
    if (url.includes('/v1/jobs/job_1')) {
      const status = statuses.shift() ?? final;
      return json(200, {
        id: 'job_1',
        status,
        price: { amount: 1.6, currency: 'usd' },
        outputs: status === 'succeeded' ? [{ type: 'video', url: 'https://cdn.test/film.mp4' }] : [],
        error: status === 'failed' ? { code: 'generation_failed', message: 'The film could not be made' } : null,
      });
    }
    if (url === 'https://cdn.test/film.mp4') return new Response(new Uint8Array([0, 0, 0, 24]), { status: 200, headers: { 'content-type': 'video/mp4' } });
    return json(404, { error: { code: 'not_found', message: 'Not found' } });
  };
  return { calls, fetchFn: fetchFn as typeof fetch };
}

describe('Framera provider', () => {
  it('maps SDK options onto a Framera film and returns the MP4', async () => {
    const { calls, fetchFn } = fakeFramera();
    const framera = createFramera({ apiKey: 'fr_live_test', fetch: fetchFn });
    const result = await generateVideo({
      model: framera.video('odyssey-1-ultra'),
      prompt: 'A lighthouse keeper reads a letter during a storm',
      duration: 8,
      aspectRatio: '9:16',
      resolution: '1920x1080',
      generateAudio: true,
      poll: { intervalMs: 1 },
      download: async () => ({ data: new Uint8Array([0, 0, 0, 24]), mediaType: 'video/mp4' }),
    } as Parameters<typeof generateVideo>[0]);

    const create = calls.find((c) => c.url.endsWith('/v1/videos'))!;
    expect(create.method).toBe('POST');
    expect(create.headers['authorization']).toBe('Bearer fr_live_test');
    expect(create.body).toMatchObject({ model: 'odyssey-1-ultra', durationSeconds: 10, aspectRatio: '9:16', resolution: '1080p', sound: true });
    expect(result.videos).toHaveLength(1);
    expect(result.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ feature: 'duration' })]));
  });

  it('reports a failed film as an error', async () => {
    const { fetchFn } = fakeFramera('failed');
    const framera = createFramera({ apiKey: 'fr_live_test', fetch: fetchFn });
    await expect(
      generateVideo({ model: framera.video('odyssey-1-ultra'), prompt: 'x', poll: { intervalMs: 1 } } as Parameters<typeof generateVideo>[0]),
    ).rejects.toThrow();
  });

  it('works without the SDK through doGenerate', async () => {
    const { fetchFn } = fakeFramera();
    const model = createFramera({ apiKey: 'fr_live_test', fetch: fetchFn }).video('odyssey-1-ultra') as unknown as {
      doGenerate: (o: unknown) => Promise<{ videos: unknown[] }>;
    };
    (model as unknown as { config: { pollIntervalMs: number } }).config.pollIntervalMs = 1;
    const out = await model.doGenerate({ prompt: 'x', n: 1, providerOptions: {} });
    expect(out.videos).toEqual([{ type: 'url', url: 'https://cdn.test/film.mp4', mediaType: 'video/mp4' }]);
  });

  it('picks the nearest Framera length and resolution', () => {
    expect(frameraDurationFor(8)).toBe(10);
    expect(frameraDurationFor(60)).toBe(60);
    expect(frameraDurationFor(90)).toBe(60);
    expect(frameraResolutionFor('1280x720')).toBe('720p');
    expect(frameraResolutionFor('1080x1920')).toBe('1080p');
    expect(frameraResolutionFor('854x480')).toBe('480p');
  });

  it('refuses language models', () => {
    expect(() => createFramera({ apiKey: 'x' }).languageModel('x')).toThrow();
  });
});
