import type {
  Experimental_VideoModelV4 as VideoModelV4,
  Experimental_VideoModelV4CallOptions as VideoModelV4CallOptions,
  Experimental_VideoModelV4File as VideoModelV4File,
  Experimental_VideoModelV4OperationStartResult as VideoModelV4OperationStartResult,
  Experimental_VideoModelV4OperationStatusResult as VideoModelV4OperationStatusResult,
  Experimental_VideoModelV4Result as VideoModelV4Result,
  SharedV4Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  createJsonErrorResponseHandler,
  createJsonResponseHandler,
  type FetchFunction,
  getFromApi,
  lazySchema,
  parseProviderOptions,
  postJsonToApi,
  type Resolvable,
  resolve,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

import {
  FRAMERA_ASPECT_RATIOS,
  FRAMERA_DURATIONS,
  type FrameraResolution,
  type FrameraVideoModelId,
  frameraVideoModelOptionsSchema,
} from './framera-video-options.js';

export type FrameraVideoModelConfig = {
  provider: string;
  baseURL: string;
  headers: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
  /** How often `doGenerate` checks the job. */
  pollIntervalMs?: number;
  _internal?: { currentDate?: () => Date };
};

type FrameraOperation = { jobId: string };

const DEFAULT_DURATION = 10;

const frameraErrorSchema = lazySchema(() =>
  zodSchema(z.object({ error: z.object({ code: z.string().nullish(), message: z.string() }).loose() })),
);

export const frameraFailedResponseHandler = createJsonErrorResponseHandler({
  errorSchema: frameraErrorSchema,
  errorToMessage: (data) => data.error.message,
});

const jobSchema = lazySchema(() =>
  zodSchema(
    z
      .object({
        id: z.string(),
        status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
        price: z.object({ amount: z.number(), currency: z.string() }).nullish(),
        outputs: z
          .array(z.object({ type: z.string(), url: z.string(), expiresAt: z.string().nullish() }).loose())
          .nullish(),
        error: z.object({ code: z.string().nullish(), message: z.string() }).loose().nullish(),
      })
      .loose(),
  ),
);

const uploadSchema = lazySchema(() => zodSchema(z.object({ id: z.string(), uploadUrl: z.string() }).loose()));

/** Pick the Framera resolution for a `{width}x{height}` request: by its shorter side. */
export function frameraResolutionFor(resolution: `${number}x${number}`): FrameraResolution {
  const [w, h] = resolution.split('x').map(Number);
  const short = Math.min(w ?? 0, h ?? 0);
  if (short >= 1000) return '1080p';
  if (short >= 700) return '720p';
  return '480p';
}

/** The nearest film length Framera makes, never shorter than asked (up to 60 seconds). */
export function frameraDurationFor(seconds: number): number {
  return FRAMERA_DURATIONS.find((d) => d >= seconds) ?? 60;
}

export class FrameraVideoModel implements VideoModelV4 {
  readonly specificationVersion = 'v4';
  readonly maxVideosPerCall = 1;

  get provider(): string {
    return this.config.provider;
  }

  constructor(
    readonly modelId: FrameraVideoModelId,
    private readonly config: FrameraVideoModelConfig,
  ) {}

  private now(): Date {
    return this.config._internal?.currentDate?.() ?? new Date();
  }

  /** A Framera media reference for an SDK file: a URL as is, bytes uploaded first. */
  private async mediaRef(file: VideoModelV4File, options: { headers?: Record<string, string | undefined>; abortSignal?: AbortSignal }): Promise<string> {
    if (file.type === 'url') return file.url;
    const bytes = typeof file.data === 'string' ? Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)) : file.data;
    const { value: upload } = await postJsonToApi({
      url: `${this.config.baseURL}/v1/uploads`,
      headers: combineHeaders(await resolve(this.config.headers), options.headers),
      body: { contentType: file.mediaType, size: bytes.byteLength },
      failedResponseHandler: frameraFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(uploadSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });
    const put = await (this.config.fetch ?? fetch)(upload.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.mediaType },
      body: bytes as unknown as BodyInit,
      signal: options.abortSignal,
    });
    if (!put.ok) throw new Error(`Framera upload failed (${put.status})`);
    return upload.id;
  }

  /** The Framera create body for the SDK call options, plus warnings for what Framera does not use. */
  async buildRequestBody(options: VideoModelV4CallOptions): Promise<{ body: Record<string, unknown>; warnings: SharedV4Warning[] }> {
    const warnings: SharedV4Warning[] = [];
    const framera = await parseProviderOptions({ provider: 'framera', providerOptions: options.providerOptions, schema: frameraVideoModelOptionsSchema });

    if (!options.prompt?.trim()) throw new Error('Framera needs a prompt: who is in the film, where it happens, what changes and the mood.');
    const body: Record<string, unknown> = { model: this.modelId, prompt: options.prompt, sound: options.generateAudio ?? true };

    const asked = options.duration ?? DEFAULT_DURATION;
    const durationSeconds = frameraDurationFor(asked);
    if (durationSeconds !== asked) {
      warnings.push({ type: 'unsupported', feature: 'duration', details: `Framera films are 5 to 60 seconds in steps of 5; using ${durationSeconds} seconds.` });
    }
    body['durationSeconds'] = durationSeconds;

    if (framera?.resolution) body['resolution'] = framera.resolution;
    else if (options.resolution) body['resolution'] = frameraResolutionFor(options.resolution);

    if (options.aspectRatio && options.aspectRatio !== 'adaptive') {
      if ((FRAMERA_ASPECT_RATIOS as readonly string[]).includes(options.aspectRatio)) body['aspectRatio'] = options.aspectRatio;
      else warnings.push({ type: 'unsupported', feature: 'aspectRatio', details: `Framera makes ${FRAMERA_ASPECT_RATIOS.join(', ')}; using the default 16:9.` });
    }
    if (options.fps !== undefined) warnings.push({ type: 'unsupported', feature: 'fps' });
    if (options.seed !== undefined) warnings.push({ type: 'unsupported', feature: 'seed' });

    const first = options.image ?? options.frameImages?.find((f) => f.frameType === 'first_frame')?.image;
    const last = options.frameImages?.find((f) => f.frameType === 'last_frame')?.image;
    if (first) body['image'] = await this.mediaRef(first, options);
    if (last) {
      if (!first) warnings.push({ type: 'unsupported', feature: 'frameImages', details: 'A last frame needs a first frame (an opening picture).' });
      else body['endImage'] = await this.mediaRef(last, options);
    }

    const refs = [...(framera?.referenceImages ?? [])];
    for (const ref of options.inputReferences ?? []) refs.push(await this.mediaRef(ref, options));
    if (refs.length > 0) {
      if (first) warnings.push({ type: 'unsupported', feature: 'inputReferences', details: 'Reference photos are for films from text; a film from a picture already shows what is in it.' });
      else body['references'] = { images: refs.slice(0, 4) };
      if (refs.length > 4) warnings.push({ type: 'unsupported', feature: 'inputReferences', details: 'Framera uses up to 4 reference photos.' });
    }

    if (framera?.metadata) body['metadata'] = framera.metadata;
    if (framera?.webhookUrl) body['webhookUrl'] = framera.webhookUrl;
    return { body, warnings };
  }

  async doStart(options: VideoModelV4CallOptions): Promise<VideoModelV4OperationStartResult> {
    const { body, warnings } = await this.buildRequestBody(options);
    const { value: job, responseHeaders } = await postJsonToApi({
      url: `${this.config.baseURL}/v1/videos`,
      headers: combineHeaders(await resolve(this.config.headers), options.headers),
      body,
      failedResponseHandler: frameraFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(jobSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });
    const operation: FrameraOperation = { jobId: job.id };
    return {
      operation,
      warnings,
      providerMetadata: { framera: { jobId: job.id, price: job.price ? { amount: job.price.amount, currency: job.price.currency } : null } },
      response: { timestamp: this.now(), modelId: this.modelId, headers: responseHeaders },
    };
  }

  async doStatus(options: { operation: unknown; abortSignal?: AbortSignal; headers?: Record<string, string | undefined> }): Promise<VideoModelV4OperationStatusResult> {
    const { jobId } = options.operation as FrameraOperation;
    const { value: job, responseHeaders } = await getFromApi({
      url: `${this.config.baseURL}/v1/jobs/${encodeURIComponent(jobId)}`,
      headers: combineHeaders(await resolve(this.config.headers), options.headers),
      failedResponseHandler: frameraFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(jobSchema),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });
    const response = { timestamp: this.now(), modelId: this.modelId, headers: responseHeaders };
    const providerMetadata = { framera: { jobId: job.id, status: job.status, price: job.price ? { amount: job.price.amount, currency: job.price.currency } : null } };
    if (job.status === 'queued' || job.status === 'running') return { status: 'pending', providerMetadata, response };
    if (job.status !== 'succeeded') {
      return { status: 'error', error: job.error?.message ?? `The Framera job ${job.status === 'cancelled' ? 'was cancelled' : 'failed'}`, providerMetadata, response };
    }
    const videos = (job.outputs ?? []).filter((o) => o.type === 'video').map((o) => ({ type: 'url' as const, url: o.url, mediaType: 'video/mp4' }));
    if (videos.length === 0) return { status: 'error', error: 'The Framera job finished without a video', providerMetadata, response };
    return { status: 'completed', videos, warnings: [], providerMetadata, response };
  }

  /** Start the film and wait for it here: for callers that use the model directly, without the SDK's polling. */
  async doGenerate(options: VideoModelV4CallOptions): Promise<VideoModelV4Result> {
    const started = await this.doStart(options);
    for (;;) {
      const status = await this.doStatus({ operation: started.operation, abortSignal: options.abortSignal, headers: options.headers });
      if (status.status === 'completed') {
        return { videos: status.videos, warnings: [...started.warnings, ...status.warnings], providerMetadata: status.providerMetadata, response: status.response };
      }
      if (status.status === 'error') throw new Error(status.error);
      await new Promise((resolveDelay, reject) => {
        const timer = setTimeout(resolveDelay, this.config.pollIntervalMs ?? 5000);
        options.abortSignal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(options.abortSignal?.reason ?? new Error('Aborted'));
        });
      });
    }
  }
}

