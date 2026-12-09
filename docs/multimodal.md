# Multimodal media

A E stores uploads, generated images and edited versions as owner-scoped attachments. Media is
private by default: every read goes through the session guard and the owner subject, and the media
library is owner-only.

## Boundaries

| Concern                | Location                                                                |
| ---------------------- | ----------------------------------------------------------------------- |
| Provider image output  | `src/lib/modules/intelligence/gemini.ts` (`generateImage`, `editImage`) |
| Orchestration          | `src/lib/modules/multimodal/service.ts`                                 |
| Provenance persistence | `src/lib/modules/multimodal/repository.ts` + migration 20               |
| Binary persistence     | existing `src/lib/modules/attachments` owner-scoped store               |
| Background execution   | `src/lib/modules/jobs/multimodal-jobs.ts` + job handlers                |
| HTTP surface           | `src/app/api/multimodal/*`, `src/app/api/media/*`                       |
| UI                     | composer, `ImageGenerationPanel`, `/media`, Settings                    |
| Voice preferences      | browser-only `src/lib/client/voice.ts` and speech playback hook         |

## Image generation and editing

- Generation uses `GEMINI_IMAGE_MODEL`; editing additionally requires `GEMINI_IMAGE_EDIT_MODEL`.
  If the edit model is missing, editing is `unavailable` and no fallback model is selected.
- The provider must be configured and the Gemini text connection must be usable. A missing key or
  unverified connection produces an honest `409`/disabled explanation, never a placeholder image.
- Generation and editing are durable jobs. The route creates the job; the job handler calls the
  provider; only returned base64 bytes are persisted. A job is `completed` only after real bytes
  exist and the asset is linked to an assistant message.
- The assistant message and asset are linked. The media library shows provider, model, prompt,
  aspect ratio, job id, version and the conversation link.
- Editing creates a new attachment with `origin = edited`, `parentId`, a stable `rootId` and
  `version = parent + 1`. The original file is never overwritten.
- If a provider call fails, no asset is invented. The job records a non-retryable failure so a
  blind repeat cannot spend provider quota or duplicate an image.

## Voice

- Input uses the existing explicit microphone recording flow. Audio is uploaded as an attachment,
  then transcribed only when the owner presses Transcribe. The transcript is inserted into the
  composer for review; it is never auto-sent.
- The browser reports missing permission, microphone-unavailable, recording, uploading,
  transcription, ready and failure states.
- Output uses the browser or operating-system `SpeechSynthesis` API. There is no server speech
  model, no generated audio file and no fabricated audio URL. Preferences (auto-play, rate, volume,
  voice and language) stay in `localStorage`; auto-play is off by default.
- When `SpeechSynthesis` is unavailable, Settings and the transcript say so and speech controls
  remain disabled. Stopping, pausing, resuming and superseding playback are handled locally.

## Storage and privacy

- `multimodal_asset_metadata` stores provenance keyed to an existing attachment. Deleting an asset
  soft-deletes the attachment and queues file removal; conversation text is not rewritten.
- Asset URLs are `/api/attachments/:id`, which requires an owner session. No media byte is returned
  from the public media list, and the list omits deleted attachments and conversations.
- Media mutations are owner-only and rate-limited by `A_E_MULTIMODAL_RATE_LIMIT`. Mutations reject
  cross-site requests; list/status reads do not consume mutation quota.
- Image size limits come from `A_E_ATTACHMENT_MAX_IMAGE_BYTES`; generated output is bounded by the
  same limit before persistence.
- VIGIL receives security-relevant multimodal Waterflow events without prompts or binary bytes.

## Routes

| Route                         | Purpose                                          |
| ----------------------------- | ------------------------------------------------ |
| `POST /api/multimodal/images` | Queue generate or edit work; returns a job       |
| `GET /api/multimodal/status`  | Honest image/voice/media readiness for the owner |
| `GET /api/media`              | Filter, search and paginate owner media metadata |
| `PATCH /api/media/:id`        | Rename an owner asset                            |
| `DELETE /api/media/:id`       | Soft-delete and queue file removal               |
| `GET /api/jobs/:id`           | Poll real job status (used by the image studio)  |

## Verification

```bash
npx vitest run tests/unit/multimodal-service.test.ts tests/unit/multimodal-jobs.test.ts
npx vitest run tests/unit/voice-client.test.ts
npx vitest run tests/component/media-library.test.tsx tests/component/image-generation-panel.test.tsx
```

A live generated image is evidence only when a real provider key and verified connection are
supplied. Without them, status remains configured-unverified or unavailable; the test suite uses
deterministic fake provider bytes and does not claim a live Gemini image call.
