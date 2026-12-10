# Creative Studio

Creative Studio turns existing multimodal media into an owner-only visual workspace. It moves from a
private brief to a composition, keeps every version, and records exports only after server-side
verification.

It is not a claim that design work is autonomous. The editor is local, saving is explicit, and the
assistant panel reports provider readiness exactly as the multimodal service reports it.

## Entry points

| Surface              | Path                     | Purpose                                                       |
| -------------------- | ------------------------ | ------------------------------------------------------------- |
| Studio library       | `/studio`                | Projects, brand kits, recent media and honest empty states    |
| Project workspace    | `/studio/[id]`           | Brief, assets, composition editor, AI image panel and exports |
| Media library        | `/media`                 | Original uploads, generated images, edits and provenance      |
| Project conversation | `/chat/[conversationId]` | The durable conversation that owns generated project media    |

Creative Studio is linked from the top bar and from Media. The five primary navigation pages remain
Chat, Integrations, History, Settings and CARAVAN.

## What is stored

Schema v21 adds:

- `studio_brand_kits` — owner colours, fonts, guidance and layout preferences.
- `studio_projects` — name, description, brief, owning conversation and optional brand kit.
- `studio_project_assets` — explicit reference links to existing owner media from other conversations.
- `studio_compositions` — current document JSON, dimensions, background and source asset ids.
- `studio_composition_versions` — immutable snapshots for every save and restore.
- `studio_exports` — composition version, format, verified dimensions, quality, file size and attachment.

Images from the project conversation are listed automatically. Images from other conversations are
listed only after an explicit link. A link points at the original attachment; it does not copy bytes.
Composition source asset ids are validated as owner-scoped, available images on every save.

## API

All routes require the owner subject. Reads use `requireStudioOwnerRead`; mutations use
`requireStudioOwner`, same-origin checks and a per-owner rate limit.

| Method   | Route                                             | Operation                             |
| -------- | ------------------------------------------------- | ------------------------------------- |
| `GET`    | `/api/studio/status`                              | Counts and editor/export capabilities |
| `GET`    | `/api/studio/projects`                            | Search, filter, sort and paginate     |
| `POST`   | `/api/studio/projects`                            | Create project and its conversation   |
| `GET`    | `/api/studio/projects/[id]`                       | Project detail                        |
| `PATCH`  | `/api/studio/projects/[id]`                       | Brief, brand kit, status              |
| `DELETE` | `/api/studio/projects/[id]`                       | Soft delete project and compositions  |
| `POST`   | `/api/studio/projects/[id]/assets`                | Link existing owner image             |
| `DELETE` | `/api/studio/projects/[id]/assets/[attachmentId]` | Remove a reference link               |
| `POST`   | `/api/studio/projects/[id]/compositions`          | Create composition version 1          |
| `GET`    | `/api/studio/compositions/[id]`                   | Current composition                   |
| `PATCH`  | `/api/studio/compositions/[id]`                   | Save a new immutable version          |
| `DELETE` | `/api/studio/compositions/[id]`                   | Delete composition and versions       |
| `GET`    | `/api/studio/compositions/[id]/versions`          | Version history                       |
| `POST`   | `/api/studio/compositions/[id]/versions`          | Restore as a new version              |
| `GET`    | `/api/studio/compositions/[id]/exports`           | Verified exports                      |
| `POST`   | `/api/studio/compositions/[id]/exports`           | Record an already uploaded export     |
| `GET`    | `/api/studio/brand-kits`                          | Brand kits                            |
| `POST`   | `/api/studio/brand-kits`                          | Create brand kit                      |
| `PATCH`  | `/api/studio/brand-kits/[id]`                     | Update brand kit                      |
| `DELETE` | `/api/studio/brand-kits/[id]`                     | Delete brand kit                      |

## Export pipeline

1. The editor saves any dirty draft first. Export refuses a stale composition version.
2. The browser renders the document to a canvas at the stored dimensions.
3. The canvas is encoded as PNG or JPEG and uploaded to `/api/attachments` in the project conversation.
4. `POST /api/studio/compositions/[id]/exports` checks:
   - the attachment is an available owner image in the project conversation,
   - the composition version is current,
   - the file header is the recorded PNG/JPEG format,
   - dimensions match the supported maximum of 4096 pixels,
   - quality is supplied only for JPEG.
5. Only then is the export row recorded, and the UI reports the verified attachment.

A rendered export is not a new generation. It keeps provenance to the exact composition version and
the attachment serving the file. Export files count as images and follow the attachment retention and
cleanup rules.

## Editor behaviour

- Canvas sizes are general working presets, not official platform specifications.
- Layers support text, image and shape elements, with drag, arrow-key movement, duplicate, raise,
  lower, remove, undo and redo.
- Images use owner-scoped `/api/attachments/[id]` URLs.
- A true undo history is local; reloading restores the last saved version, not an unsaved draft.
- Saving is explicit. The prompt to save is not hidden behind a fake autosave label.
- Touch targets, safe areas, reduced motion and 414 × 896 first layout follow the rest of the app.
- Export rendering requires a real browser canvas. Component tests cover editing and save behaviour;
  Playwright covers the responsive route and persistence path.

## Provider behaviour

The assistant panel reads `/api/multimodal/status`. If image generation is not configured or not
verified, the prompt explains the missing configuration and the generate button remains disabled.
There is no fallback provider. Editing is unavailable when `GEMINI_IMAGE_EDIT_MODEL` is not set.
Generated outputs appear in the project conversation and, after refresh, in the project assets.
The panel never labels an unverified provider as connected.

## Known limitations

- No vector paths, masking, filters, blend modes, multi-page artboards or font uploads.
- No collaborative editing or server-rendered export worker.
- Browser rendering can differ slightly from a design application in font metrics and rasterisation.
- Export recording is owner-only and project-conversation-bound; it does not publish to third parties.
- Project deletion is soft and does not delete original media.
