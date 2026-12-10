# Video Studio

Video Studio is the owner-only video production surface. It turns existing images, Creative Studio
projects, audio and MP4/WebM clips into versioned timelines, then previews and exports them in the
browser.

## Boundaries

- **UI** — `src/components/video/` owns the library, workspace, canvas preview, timeline, storyboard,
  media, versions, assistant, export and project settings surfaces.
- **Module** — `src/lib/modules/video/` owns Zod schemas, SQLite repositories, the service contract,
  timeline math, motion helpers, container inspection and browser recording.
- **API** — `src/app/api/video-studio/` exposes owner-only project, asset, version, export and
  assistant routes. Every mutation is same-origin checked, owner-scoped, rate-limited and audited
  through the existing platform helpers.
- **Media** — project assets reference attachments. Direct assets come from the project
  conversation; linked assets come from an explicitly linked Creative Studio project or the owner's
  media library. Documents are rejected for the timeline.
- **Intelligence** — storyboard, title and narration drafts use the configured Gemini provider
  abstraction. Drafting is not media generation. A missing or unusable provider is reported as such
  and the draft buttons stay disabled. There is no fallback provider.

## Timeline model

`videoTimelineSchema` validates a versioned document:

- canvas: width, height, 24/25/30/60 fps and background;
- visual, text and audio tracks;
- image, video, text and audio clips;
- per-clip start, duration, transition, motion, fit, opacity, trim and audio envelope;
- scene metadata: title, description and notes.

The service rejects duplicate or overlapping clips, missing tracks, timeline and per-clip duration
limits, unsupported frame rates, unsupported assets and cross-owner access. Saves are optimistic:
the request includes `expectedVersion`; a stale save returns a conflict instead of overwriting a
newer version. Restoring a version creates another version rather than rewriting history.

## Preview and motion

`renderTimelineFrame` draws the saved or draft timeline to a browser canvas at the project size. It
supports cover/contain fit, rounded frames, opacity, fade transitions, fade/slide/scale/slow-push
motion presets, wrapped title text and audio-track gain envelopes.

Video playback and export use the browser's own decoders. The server does not decode video frames
and there is no server-side renderer. The browser status panel reports capabilities instead of
assuming a codec.

## Export

- Export only runs against a saved version; unsaved drafts are blocked.
- `detectVideoCapabilities` calls `MediaRecorder.isTypeSupported` for concrete WebM and MP4 codec
  strings. It does not report a format as available based on a bare MIME type.
- `recordTimeline` records a canvas stream in real time, mixes audio-track clips through Web Audio,
  and stops when the timeline ends. Video embedded audio is not re-mixed.
- The recorded file is uploaded through the normal attachment path, which verifies the MP4/WebM
  signature and reads dimensions/duration from the container header.
- The export record stores the attachment, project version, format, dimensions, frame rate, duration
  and verification state. It does not claim H.264 output; the actual browser codec is whatever the
  recorded file contains.
- Closing or refreshing the page while recording cancels the export.

## Routes

- `/video-studio` — library, status, create and archive.
- `/video-studio/[id]` — workspace with preview, inspector, timeline, storyboard, media, versions,
  assistant, export and project settings.
- `/api/video-studio/status`
- `/api/video-studio/projects`
- `/api/video-studio/projects/[id]`
- `/api/video-studio/projects/[id]/assets`
- `/api/video-studio/projects/[id]/assets/[attachmentId]`
- `/api/video-studio/projects/[id]/versions`
- `/api/video-studio/projects/[id]/exports`
- `/api/video-studio/projects/[id]/assist`

## Configuration

| Variable                         | Default     | Purpose                                |
| -------------------------------- | ----------- | -------------------------------------- |
| `A_E_ATTACHMENT_MAX_VIDEO_BYTES` | `209715200` | MP4/WebM upload limit (1 MB–1 GB).     |
| `A_E_VIDEO_RATE_LIMIT`           | `60`        | Owner mutations per minute.            |
| `A_E_VIDEO_PAGE_SIZE`            | `24`        | Default project page size.             |
| `A_E_VIDEO_MAX_PROJECT_SECONDS`  | `300`       | Maximum timeline duration.             |
| `A_E_VIDEO_MAX_SOURCE_SECONDS`   | `600`       | Maximum declared source clip duration. |

## Security

- Projects, assets, versions, exports and the project conversation are owner-only.
- CARAVAN is not involved. Video Studio never reads or writes a CARAVAN database.
- Every mutation requires a same-origin request, an owner session and the Video Studio rate limit.
- The assistant only sends text metadata and prompt content to Gemini. Media bytes and timeline
  bytes are not sent automatically.
- The module has no arbitrary shell execution, external publishing or payment action.

## Verification

```bash
npx vitest run tests/unit/video-media.test.ts tests/unit/video-migration.test.ts tests/unit/video-service.test.ts
npx playwright test tests/e2e/video-studio.spec.ts
```

`tests/unit/video-media.test.ts` uses real browser-generated MP4 and WebM fixtures, not fabricated
magic bytes. The Playwright export test records, uploads and verifies a real browser video.
