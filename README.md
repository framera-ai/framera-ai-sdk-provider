# Framera provider for the AI SDK

**Whole AI films, up to a minute long, from one prompt.** The Framera provider adds [Framera](https://framera.ai) film generation to the [Vercel AI SDK](https://ai-sdk.dev): one `generateVideo` call returns a finished MP4 with consistent characters, dialogue, sound and music, in up to 1080p.

[![A film made with Framera AI](https://framera.ai/marketplace/framera-hero-still.jpg)](https://framera.ai/marketplace/framera-sample.mp4)

- 🎬 **A finished film, not a clip:** 5 to 60 seconds, written, shot, scored and edited in one call.
- 🧑‍🤝‍🧑 **Consistent characters** from the first shot to the last; add reference photos to lock in a person or product.
- 🔊 **Dialogue, sound and music** built in (`generateAudio`).
- 📺 **Up to 1080p** in 16:9, 9:16, 1:1, 21:9, 4:3 and 3:4.
- 🖼️ **Text to video and image to video**, with optional first and last frames.
- 💸 Pay per film at the lowest price for finished AI film; a film that fails is never charged.

## Setup

```bash
npm install @framera/ai-sdk-provider ai
```

Create an API key at [developer.framera.ai](https://developer.framera.ai) and set it as `FRAMERA_API_KEY`, or pass it to `createFramera`.

## Make a film

```ts
import { framera } from '@framera/ai-sdk-provider';
import { experimental_generateVideo as generateVideo } from 'ai';
import { writeFile } from 'node:fs/promises';

const { video } = await generateVideo({
  model: framera.video('odyssey-1-ultra'),
  prompt:
    'An old lighthouse keeper reads a letter by lamplight during a storm, smiles, and at dawn rows out towards a ship on the horizon. Warm, hopeful, gentle piano.',
  duration: 30,
  aspectRatio: '16:9',
  resolution: '1920x1080',
  generateAudio: true,
  poll: { intervalMs: 10_000, timeoutMs: 30 * 60_000 },
});

await writeFile('film.mp4', video.uint8Array);
```

Films take a while to make, so give `poll.timeoutMs` room for longer films.

### From a picture

```ts
const { video } = await generateVideo({
  model: framera.video('odyssey-1-ultra'),
  prompt: { image: 'https://example.com/opening-shot.jpg', text: 'The camera pushes in as she turns and smiles.' },
  duration: 10,
});
```

Images can be URLs or bytes; bytes are uploaded to Framera for you.

## Settings

| AI SDK option | Framera |
|---|---|
| `duration` | 5 to 60 seconds in steps of 5 (rounded up, with a warning) |
| `resolution` | `{width}x{height}`, mapped to 480p, 720p or 1080p by the shorter side |
| `aspectRatio` | `16:9`, `9:16`, `1:1`, `21:9`, `4:3`, `3:4` |
| `generateAudio` | dialogue, sound and music on (default) or a silent film |
| `prompt.image` / `frameImages` | opening picture; `last_frame` sets the end frame (films up to 15 s) |
| `inputReferences` | up to 4 reference photos for films from text |
| `fps`, `seed` | not used (a warning is returned) |

Provider options (`providerOptions.framera`):

```ts
providerOptions: {
  framera: {
    resolution: '1080p',                 // set the Framera resolution directly
    referenceImages: ['https://...'],     // photos to keep consistent (or upload_ ids)
    metadata: { orderId: '1234' },        // returned on the job
    webhookUrl: 'https://your.app/hook',  // Framera POSTs the finished job here too
  },
},
```

`providerMetadata.framera` carries the Framera `jobId`, its `status` and its `price`.

## Provider settings

```ts
import { createFramera } from '@framera/ai-sdk-provider';

const framera = createFramera({
  apiKey: process.env.FRAMERA_API_KEY, // default
  baseURL: 'https://api.framera.ai',   // default
});
```

## More

- Framera API, SDKs for Node.js and Python, and docs: https://developer.framera.ai
- Make films in the browser: https://framera.ai
