import {
  type Experimental_VideoModelV4 as VideoModelV4,
  type EmbeddingModelV4,
  type ImageModelV4,
  type LanguageModelV4,
  NoSuchModelError,
  type ProviderV4,
} from '@ai-sdk/provider';
import { type FetchFunction, loadApiKey, withUserAgentSuffix, withoutTrailingSlash } from '@ai-sdk/provider-utils';

import { FrameraVideoModel } from './framera-video-model.js';
import type { FrameraVideoModelId } from './framera-video-options.js';
import { VERSION } from './version.js';

export interface FrameraProviderSettings {
  /** Your Framera API key (`fr_live_...`). Defaults to the `FRAMERA_API_KEY` environment variable. */
  apiKey?: string;
  /** Base URL of the Framera API. Default: `https://api.framera.ai`. */
  baseURL?: string;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
  /** A custom fetch implementation, e.g. for testing. */
  fetch?: FetchFunction;
}

export interface FrameraProvider extends ProviderV4 {
  /** A Framera film model, such as `odyssey-1-ultra`. */
  video(modelId: FrameraVideoModelId): VideoModelV4;
  /** A Framera film model, such as `odyssey-1-ultra`. */
  videoModel(modelId: FrameraVideoModelId): VideoModelV4;
}

export function createFramera(options: FrameraProviderSettings = {}): FrameraProvider {
  const baseURL = withoutTrailingSlash(options.baseURL ?? 'https://api.framera.ai') ?? 'https://api.framera.ai';
  const getHeaders = () =>
    withUserAgentSuffix(
      {
        Authorization: `Bearer ${loadApiKey({ apiKey: options.apiKey, environmentVariableName: 'FRAMERA_API_KEY', description: 'Framera' })}`,
        ...options.headers,
      },
      `ai-sdk-framera/${VERSION}`,
    );

  const createVideoModel = (modelId: FrameraVideoModelId) =>
    new FrameraVideoModel(modelId, { provider: 'framera.video', baseURL, headers: getHeaders, fetch: options.fetch });

  return {
    specificationVersion: 'v4',
    video: createVideoModel,
    videoModel: createVideoModel,
    languageModel: (modelId: string): LanguageModelV4 => {
      throw new NoSuchModelError({ modelId, modelType: 'languageModel' });
    },
    embeddingModel: (modelId: string): EmbeddingModelV4 => {
      throw new NoSuchModelError({ modelId, modelType: 'embeddingModel' });
    },
    imageModel: (modelId: string): ImageModelV4 => {
      throw new NoSuchModelError({ modelId, modelType: 'imageModel' });
    },
  };
}

/** The default Framera provider, reading `FRAMERA_API_KEY`. */
export const framera = createFramera();
