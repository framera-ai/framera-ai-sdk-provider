import { lazySchema, zodSchema } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

/** The film model ids. `odyssey-1-ultra` makes finished films with dialogue, sound and music. */
export type FrameraVideoModelId = 'odyssey-1-ultra' | (string & {});

/** Film lengths Framera makes, in seconds. */
export const FRAMERA_DURATIONS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60] as const;
export const FRAMERA_RESOLUTIONS = ['480p', '720p', '1080p'] as const;
export const FRAMERA_ASPECT_RATIOS = ['16:9', '9:16', '1:1', '21:9', '4:3', '3:4'] as const;

export type FrameraResolution = (typeof FRAMERA_RESOLUTIONS)[number];
export type FrameraAspectRatio = (typeof FRAMERA_ASPECT_RATIOS)[number];

/** Framera options, passed as `providerOptions.framera`. */
export type FrameraVideoModelOptions = {
  /** `480p`, `720p` or `1080p`. Overrides the `resolution` call option. */
  resolution?: FrameraResolution;
  /** Reference photos (URLs or `upload_...` ids) of people, products or places to keep consistent. Up to 4. */
  referenceImages?: string[];
  /** Your own key-value data, returned on the job. */
  metadata?: Record<string, string>;
  /** We POST the finished job here, in addition to the SDK polling it. */
  webhookUrl?: string;
};

export const frameraVideoModelOptionsSchema = lazySchema(() =>
  zodSchema(
    z
      .object({
        resolution: z.enum(FRAMERA_RESOLUTIONS).optional(),
        referenceImages: z.array(z.string()).max(4).optional(),
        metadata: z.record(z.string(), z.string()).optional(),
        webhookUrl: z.string().optional(),
      })
      .loose(),
  ),
);
