# 3D Studio

3D Studio turns a plain-language brief or a small procedural script into a versioned, interactive
scene that renders in the owner's browser with Three.js WebGL. It is not a game engine and does not
claim server-side rendering: the browser owns the viewport, and the server owns validation,
storage, versioning and provider access.

## What is implemented

- Owner-only 3D projects with active/archived states, search, sorting and pagination.
- An allowlisted procedural DSL compiled inside a restricted `isolated-vm` context.
- A visual editor for primitives, groups, imported models, materials, lights, cameras, animations
  and interactions.
- Browser WebGL preview with orbit and first-person navigation, selection, transform controls,
  keyframe playback, collectibles, click/key interactions, proximity triggers and a score HUD.
- GLB, glTF 2.0 and OBJ import through the existing owner-scoped attachment store.
- GLB, glTF, OBJ and complete scene JSON export with recorded version provenance.
- Immutable scene versions and restore-as-new-version.
- Gemini-assisted scene generation and bounded scene patching. The assistant is disabled unless the
  shared Gemini provider is verified; there is no fallback provider.
- Capability registry records with honest status, requirements and test evidence.

## Boundaries

| Boundary     | Responsibility                                                                        | Location                              |
| ------------ | ------------------------------------------------------------------------------------- | ------------------------------------- |
| Frontend     | Library, workspace, WebGL renderer, editor panels, animation playback, export trigger | `src/components/three`                |
| API          | Owner authentication, Zod validation, version checks, response envelopes              | `src/app/api/3d-studio`               |
| Scene module | Types, limits, DSL, sandbox, serializer, metrics, repository and service              | `src/lib/modules/three`               |
| Persistence  | Projects, immutable versions, assets and export records in SQLite                     | `src/lib/db/migrations.ts`            |
| Attachments  | Model/texture bytes, signatures, MIME validation and owner scoping                    | `src/lib/modules/attachments`         |
| Intelligence | Shared Gemini adapter and verification state                                          | `src/lib/modules/intelligence`        |
| Events       | Waterflow `three.*` topics                                                            | `src/lib/modules/waterflow/events.ts` |

The frontend never receives credentials. It receives a plain `ThreeStudioStatus` and a project
detail. Gemini requests happen only in the API/service layer.

## Data model

Migration version 24 creates:

- `three_projects` — owner, conversation, name, brief, current scene/script and version.
- `three_project_versions` — immutable scene JSON, script source, metrics and timestamps.
- `three_project_assets` — links from a project to owner-scoped attachments with a role.
- `three_project_exports` — validated attachment, format, project version, size and metadata.

All reads and writes are scoped by `owner_id`. A version is never overwritten. Restoring an older
version inserts a new current version.

## Procedural DSL

Scripts are JavaScript-like calls into a frozen prelude. The supported calls are:

```js
scene({ name, background, grid, shadows, profile, navigation, fog });
camera({ type, position, target, fov, orthoSize, near, far });
light('directional', { name, color, intensity, position, target, castShadow });
material({ name, color, metalness, roughness, opacity, emissive });
group({ name, parent, position, rotation, scale });
box({ name, parent, size, segments, material, position });
sphere({ name, radius, segments, rings, material });
cylinder({ name, radiusTop, radiusBottom, height, segments });
cone({ name, radius, height, segments });
plane({ name, width, height, widthSegments, heightSegments });
torus({ name, radius, tube, radialSegments, tubularSegments });
icosahedron({ name, radius, detail });
custom({ name, vertices, indices });
model({ name, assetId, format });
instances(id, [{ position, rotation, scale }]);
animate({ name, duration, tracks });
interact({ name, type, objectId, key, action, axis, speed, distance, message });
```

The prelude returns opaque handles, not raw objects. The compiler receives only JSON data.

### Sandbox guarantees

- A dedicated `isolated-vm` V8 isolate with a 32 MB memory ceiling.
- No host bridge: scripts cannot reach `require`, `process`, `fetch`, browser globals, filesystem or
  network APIs.
- 20,000 character script ceiling and a 300 ms execution timeout.
- The compiled result crosses the boundary as JSON and is validated before it can reach storage.
- The result is parsed by `threeSceneDocumentSchema`; IDs, references, colours, numbers, nesting and
  triangle budgets are validated before storage.
- A failed compile returns a public validation message. It never stores a partial scene.

### Limits

| Resource             | Limit                                            |
| -------------------- | ------------------------------------------------ |
| Objects              | 512                                              |
| Materials            | 64                                               |
| Lights               | 16                                               |
| Animations           | 8                                                |
| Interactions         | 16                                               |
| Instances per object | 64                                               |
| Triangles            | 400,000                                          |
| Script               | 20,000 characters                                |
| Scene JSON           | 2 MB                                             |
| Model attachment     | 50 MB default (`A_E_ATTACHMENT_MAX_MODEL_BYTES`) |

## Rendering

`src/components/three/renderer.ts` is loaded dynamically so the initial page does not pay the
Three.js bundle cost. It:

- caps device pixel ratio per render profile and disposes geometries, materials, textures and the
  PMREM environment on unmount;
- uses a generated room environment for believable metallic reflections;
- renders only on demand for orbit mode, animation updates and model loads, and starts a frame loop
  only while first-person keys or continuous interactions are active;
- respects `prefers-reduced-motion` for damping;
- supports perspective and orthographic cameras;
- reports actual rendered triangles and scene object counts on the canvas for verification.

The scene metrics panel separately reports validated estimates from the scene document. Those two
numbers are not presented as the same measurement.

### Interactions

| Type      | Behaviour                                                              |
| --------- | ---------------------------------------------------------------------- |
| `click`   | Fires when the object is clicked                                       |
| `collect` | Hides the object once and increments the score                         |
| `key`     | Fires when the configured key is pressed                               |
| `trigger` | Fires once when the first-person camera enters the configured distance |
| `camera`  | Reserved for camera-triggered messages                                 |

Actions include toggle visibility, rotate, translate, collect, focus camera, message and reset
scene. First-person movement is bounded by simple box/sphere collider checks.

## API

All routes require the owner session. Mutations also require same-origin requests.

| Method   | Route                                                | Purpose                                          |
| -------- | ---------------------------------------------------- | ------------------------------------------------ |
| `GET`    | `/api/3d-studio/status`                              | Engine, storage, provider and limits             |
| `GET`    | `/api/3d-studio/projects`                            | Search, filter, sort and paginate projects       |
| `POST`   | `/api/3d-studio/projects`                            | Create from a template                           |
| `GET`    | `/api/3d-studio/projects/[id]`                       | Project detail with versions, assets and exports |
| `PATCH`  | `/api/3d-studio/projects/[id]`                       | Name, description, brief or archive state        |
| `DELETE` | `/api/3d-studio/projects/[id]`                       | Soft-delete the project                          |
| `POST`   | `/api/3d-studio/projects/[id]/versions`              | Save or restore a version                        |
| `POST`   | `/api/3d-studio/projects/[id]/script`                | Compile and save a script                        |
| `POST`   | `/api/3d-studio/projects/[id]/assets`                | Link an attachment as texture/model/reference    |
| `DELETE` | `/api/3d-studio/projects/[id]/assets/[attachmentId]` | Unlink an asset                                  |
| `POST`   | `/api/3d-studio/projects/[id]/assist`                | Generate a draft or patch a scene                |
| `POST`   | `/api/3d-studio/projects/[id]/exports`               | Record a validated export artifact               |

Version mutations take `expectedVersion` and reject stale edits. The browser must save before
exporting so an artifact always corresponds to a recorded version.

## Assets and export

Models and textures use the existing `/api/attachments` endpoint. The `model` attachment kind
accepts:

- GLB (`model/gltf-binary`), verified by the binary header and version 2.
- glTF 2.0 JSON (`model/gltf+json`), verified by parsing the `asset.version`.
- OBJ text (`model/obj`), verified by geometry statements.

Images remain `image/png`, `image/jpeg` or `image/webp`. Textures are loaded through the same-origin
attachment route; private bytes never receive a public URL.

Export behaviour:

- **GLB/glTF** — geometry, materials and linked textures. A E does not create animation clips in the
  Three.js export graph, so keyframed tracks are not embedded as glTF animations.
- **OBJ** — geometry only. Materials and game logic are not preserved.
- **JSON** — the complete A E scene document, including animations and interactions. This is the
  lossless interchange format for the studio.
- No export contains a playable game runtime.

## Security

- Projects, versions, assets and exports are owner-scoped in every query.
- The assistant requires the shared verified Gemini provider and a bounded prompt.
- Scripts execute in an isolated VM with no network or host access.
- Model and texture uploads pass signature, MIME, extension and size validation.
- Exports are re-validated against the recorded project version and attachment owner.
- CSP, same-origin checks, rate limits and structured logs remain active.

## Testing

Unit coverage in `tests/unit/three-service.test.ts` exercises creation, versioning, sandbox limits,
metrics, serialization, asset linking, export provenance and stale-version rejection.

End-to-end coverage in `tests/e2e/three-studio.spec.ts` runs on iPhone XR, Android phone, iPad and
desktop. It verifies real WebGL rendering with non-zero triangles, collectible scoring, keyframe
playback, JSON export, script compilation, version 2 persistence and no horizontal overflow.

```bash
npx vitest run tests/unit/three-service.test.ts
npx playwright test tests/e2e/three-studio.spec.ts
npm run lint
npx tsc --noEmit
```

## Known limitations

- WebGL is required for the viewport. The UI shows an honest error when the browser cannot start it.
- Model import does not run Draco or KTX2 decoders.
- glTF/GLB export does not embed A E keyframe animations.
- OBJ export loses materials.
- There is no server-side thumbnail renderer.
- First-person collision is intentionally simple box/sphere blocking, not a physics engine.
- Procedural scripts are bounded JavaScript calls, not arbitrary code and not a full modelling
  language.
- The Gemini assistant is unavailable until the shared provider is verified; no fallback exists.
