import { z } from 'zod';

import {
  THREE_MAX_ANIMATIONS,
  THREE_MAX_INSTANCES,
  THREE_MAX_INTERACTIONS,
  THREE_MAX_LIGHTS,
  THREE_MAX_MATERIALS,
  THREE_MAX_OBJECTS,
  THREE_MAX_SCRIPT_CHARS,
  THREE_MAX_TRIANGLES,
} from './limits';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hexadecimal colour.');
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Use a short alphanumeric id.');
const resourceId = z.uuid();
const name = z.string().trim().min(1).max(120);
const text = z.string().trim().max(4_000);
const vec3 = z.tuple([
  z.number().finite().min(-100_000).max(100_000),
  z.number().finite().min(-100_000).max(100_000),
  z.number().finite().min(-100_000).max(100_000),
]);
const positive = z.number().finite().positive().max(10_000);
const segments = (min: number, max: number) => z.number().int().min(min).max(max);

const boxGeometry = z
  .object({
    type: z.literal('box'),
    width: positive,
    height: positive,
    depth: positive,
    widthSegments: segments(1, 64),
    heightSegments: segments(1, 64),
    depthSegments: segments(1, 64),
  })
  .strict();
const sphereGeometry = z
  .object({
    type: z.literal('sphere'),
    radius: positive,
    widthSegments: segments(3, 128),
    heightSegments: segments(2, 96),
  })
  .strict();
const cylinderGeometry = z
  .object({
    type: z.literal('cylinder'),
    radiusTop: z.number().finite().min(0).max(10_000),
    radiusBottom: z.number().finite().min(0).max(10_000),
    height: positive,
    radialSegments: segments(3, 128),
  })
  .strict();
const coneGeometry = z
  .object({
    type: z.literal('cone'),
    radius: positive,
    height: positive,
    radialSegments: segments(3, 128),
  })
  .strict();
const planeGeometry = z
  .object({
    type: z.literal('plane'),
    width: positive,
    height: positive,
    widthSegments: segments(1, 128),
    heightSegments: segments(1, 128),
  })
  .strict();
const torusGeometry = z
  .object({
    type: z.literal('torus'),
    radius: positive,
    tube: positive,
    radialSegments: segments(3, 64),
    tubularSegments: segments(3, 256),
  })
  .strict();
const icosahedronGeometry = z
  .object({
    type: z.literal('icosahedron'),
    radius: positive,
    detail: segments(0, 5),
  })
  .strict();
const customGeometry = z
  .object({
    type: z.literal('custom'),
    vertices: z.array(z.number().finite().min(-100_000).max(100_000)).min(9).max(90_000),
    indices: z.array(z.number().int().min(0).max(89_999)).min(3).max(90_000),
  })
  .strict()
  .refine((value) => value.vertices.length % 3 === 0, 'Vertices must be xyz triples.')
  .refine(
    (value) => value.indices.every((index) => index < value.vertices.length / 3),
    'Every index must reference a vertex.',
  );

export const threeGeometrySchema = z.discriminatedUnion('type', [
  boxGeometry,
  sphereGeometry,
  cylinderGeometry,
  coneGeometry,
  planeGeometry,
  torusGeometry,
  icosahedronGeometry,
  customGeometry,
]);

export const threeMaterialSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    baseColor: color,
    metalness: z.number().min(0).max(1),
    roughness: z.number().min(0).max(1),
    opacity: z.number().min(0).max(1),
    transparent: z.boolean(),
    emissive: color,
    emissiveIntensity: z.number().min(0).max(10),
    wireframe: z.boolean(),
    textureAttachmentId: resourceId.nullable(),
    textureRepeat: z.tuple([z.number().min(0.01).max(100), z.number().min(0.01).max(100)]),
    textureRotation: z
      .number()
      .min(-Math.PI * 8)
      .max(Math.PI * 8),
  })
  .strict();

export const threeLightSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    type: z.enum(['ambient', 'directional', 'hemisphere', 'point', 'spot']),
    color,
    intensity: z.number().min(0).max(100),
    position: vec3,
    target: vec3,
    castShadow: z.boolean(),
  })
  .strict();

export const threeCameraSchema = z
  .object({
    type: z.enum(['perspective', 'orthographic']),
    position: vec3,
    target: vec3,
    fov: z.number().min(10).max(120),
    orthoSize: z.number().min(0.1).max(10_000),
    near: z.number().min(0.001).max(100),
    far: z.number().min(1).max(100_000),
  })
  .strict();

export const threeCollisionSchema = z
  .object({
    type: z.enum(['none', 'box', 'sphere', 'mesh']),
    size: vec3.nullable(),
    radius: z.number().finite().positive().max(100_000).nullable(),
  })
  .strict();

export const threeInstanceSchema = z
  .object({ position: vec3, rotation: vec3, scale: vec3 })
  .strict();

export const threeObjectSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    type: z.enum(['group', 'primitive', 'model']),
    parentId: id.nullable(),
    geometry: threeGeometrySchema.nullable(),
    assetId: resourceId.nullable(),
    modelFormat: z.enum(['glb', 'gltf', 'obj']).nullable(),
    materialId: id.nullable(),
    position: vec3,
    rotation: vec3,
    scale: vec3,
    visible: z.boolean(),
    castShadow: z.boolean(),
    receiveShadow: z.boolean(),
    instances: z.array(threeInstanceSchema).max(THREE_MAX_INSTANCES),
    collision: threeCollisionSchema,
    pivot: vec3,
    tags: z.array(z.string().trim().min(1).max(40)).max(12),
    category: z.string().trim().max(60),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === 'primitive' && !value.geometry) {
      ctx.addIssue({ code: 'custom', message: 'Primitive objects need geometry.' });
    }
    if (value.type === 'model' && (!value.assetId || !value.modelFormat)) {
      ctx.addIssue({ code: 'custom', message: 'Model objects need an asset and format.' });
    }
    if (value.type === 'group' && value.geometry) {
      ctx.addIssue({ code: 'custom', message: 'Groups cannot have geometry.' });
    }
  });

export const threeAnimationSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    duration: z.number().finite().min(0.1).max(120),
    loop: z.boolean(),
    tracks: z
      .array(
        z
          .object({
            objectId: id,
            property: z.enum(['position', 'rotation', 'scale']),
            keyframes: z
              .array(
                z
                  .object({
                    time: z.number().min(0).max(120),
                    value: vec3,
                    easing: z.enum(['linear', 'ease_in', 'ease_out', 'ease_in_out']),
                  })
                  .strict(),
              )
              .min(2)
              .max(128),
          })
          .strict(),
      )
      .min(1)
      .max(32),
  })
  .strict();

export const threeInteractionSchema = z
  .object({
    id,
    name: z.string().trim().min(1).max(120),
    type: z.enum(['click', 'collect', 'key', 'trigger', 'camera']),
    objectId: id.nullable(),
    key: z.string().trim().max(20).nullable(),
    action: z.enum([
      'toggle_visibility',
      'rotate',
      'translate',
      'collect',
      'camera_focus',
      'message',
      'reset_scene',
    ]),
    axis: z.enum(['x', 'y', 'z']),
    speed: z.number().min(-20).max(20),
    distance: z.number().min(0).max(10_000),
    message: z.string().trim().max(300),
  })
  .strict();

export const threeSceneSchema = z
  .object({
    version: z.literal(1),
    name: z.string().trim().min(1).max(120),
    settings: z
      .object({
        background: color,
        ambientColor: color,
        ambientIntensity: z.number().min(0).max(20),
        fogColor: color,
        fogNear: z.number().min(0).max(100_000),
        fogFar: z.number().min(0).max(100_000),
        shadows: z.boolean(),
        grid: z.boolean(),
        navigation: z.enum(['orbit', 'first_person']),
        renderProfile: z.enum(['mobile', 'balanced', 'desktop', 'high']),
      })
      .strict(),
    camera: threeCameraSchema,
    lights: z.array(threeLightSchema).max(THREE_MAX_LIGHTS),
    materials: z.array(threeMaterialSchema).max(THREE_MAX_MATERIALS),
    objects: z.array(threeObjectSchema).max(THREE_MAX_OBJECTS),
    animations: z.array(threeAnimationSchema).max(THREE_MAX_ANIMATIONS),
    interactions: z.array(threeInteractionSchema).max(THREE_MAX_INTERACTIONS),
  })
  .strict()
  .superRefine((scene, ctx) => {
    const ids = new Set<string>();
    for (const object of scene.objects) {
      if (ids.has(object.id)) {
        ctx.addIssue({ code: 'custom', message: `Duplicate object id ${object.id}.` });
      }
      ids.add(object.id);
    }
    const materialIds = new Set(scene.materials.map((material) => material.id));
    if (materialIds.size !== scene.materials.length) {
      ctx.addIssue({ code: 'custom', message: 'Material ids must be unique.' });
    }
    const byId = new Map(scene.objects.map((object) => [object.id, object]));
    for (const object of scene.objects) {
      if (object.parentId && !byId.has(object.parentId)) {
        ctx.addIssue({ code: 'custom', message: `Object ${object.id} has an unknown parent.` });
      }
      if (object.materialId && !materialIds.has(object.materialId)) {
        ctx.addIssue({ code: 'custom', message: `Object ${object.id} has an unknown material.` });
      }
      if (object.parentId) {
        let parent = byId.get(object.parentId);
        const seen = new Set([object.id]);
        while (parent) {
          if (seen.has(parent.id)) {
            ctx.addIssue({ code: 'custom', message: `Object hierarchy contains a cycle.` });
            break;
          }
          seen.add(parent.id);
          parent = parent.parentId ? byId.get(parent.parentId) : undefined;
        }
      }
    }
    for (const animation of scene.animations) {
      for (const track of animation.tracks) {
        if (!byId.has(track.objectId)) {
          ctx.addIssue({ code: 'custom', message: `Animation references an unknown object.` });
        }
        for (let index = 1; index < track.keyframes.length; index += 1) {
          if (track.keyframes[index]!.time <= track.keyframes[index - 1]!.time) {
            ctx.addIssue({ code: 'custom', message: 'Keyframe times must increase.' });
          }
        }
      }
    }
    for (const interaction of scene.interactions) {
      if (interaction.objectId && !byId.has(interaction.objectId)) {
        ctx.addIssue({ code: 'custom', message: `Interaction references an unknown object.` });
      }
      if (interaction.type === 'key' && !interaction.key) {
        ctx.addIssue({ code: 'custom', message: 'Keyboard interactions need a key.' });
      }
    }
  });

export const threeProjectCreateSchema = z
  .object({
    name: name,
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    templateId: z.string().trim().max(80).optional(),
  })
  .strict();

export const threeProjectUpdateSchema = z
  .object({
    name: name.optional(),
    description: z.string().trim().max(2_000).optional(),
    brief: text.optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.');

export const threeScriptCompileSchema = z
  .object({
    source: z.string().min(1).max(THREE_MAX_SCRIPT_CHARS),
    expectedVersion: z.number().int().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const threeRestoreSchema = z.object({ version: z.number().int().min(1) }).strict();

export const threeAssetLinkSchema = z
  .object({
    attachmentId: resourceId,
    role: z.enum(['texture', 'model', 'reference']),
  })
  .strict();

export const threeExportSchema = z
  .object({
    attachmentId: resourceId,
    format: z.enum(['glb', 'gltf', 'obj', 'json']),
    projectVersion: z.number().int().min(1),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const threeAssistSchema = z
  .object({
    mode: z.enum(['generate', 'patch']),
    brief: z.string().trim().max(4_000).optional(),
    instruction: z.string().trim().max(4_000).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const threeScenePlanSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    style: z.string().trim().max(300),
    objects: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            kind: z.string().trim().max(80),
            geometry: z.string().trim().max(80),
            notes: z.string().trim().max(300),
          })
          .strict(),
      )
      .min(1)
      .max(40),
    palette: z.array(color).max(12),
    lighting: z.string().trim().max(300),
    camera: z.string().trim().max(300),
    limitations: z.array(z.string().trim().max(300)).max(12),
  })
  .strict();

export const threeScenePatchOperationSchema = z
  .object({
    op: z.enum(['update_object', 'add_object', 'remove_object', 'update_material', 'set_camera']),
    objectId: id.optional(),
    materialId: id.optional(),
    changes: z.record(z.string(), z.unknown()).optional(),
    object: z.record(z.string(), z.unknown()).optional(),
    material: z.record(z.string(), z.unknown()).optional(),
    camera: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const threePatchPlanSchema = z
  .object({
    summary: z.string().trim().min(1).max(600),
    operations: z.array(threeScenePatchOperationSchema).min(1).max(24),
    limitations: z.array(z.string().trim().max(300)).max(12),
  })
  .strict();

export const threeGeneratedScriptSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    summary: z.string().trim().max(600),
    code: z.string().min(1).max(THREE_MAX_SCRIPT_CHARS),
    limitations: z.array(z.string().trim().max(300)).max(12),
  })
  .strict();

export function validateThreeScene(value: unknown) {
  return threeSceneSchema.safeParse(value);
}

export function sceneTriangleLimitExceeded(metrics: {
  triangleCount: number;
  warnings: string[];
}): string | null {
  return metrics.triangleCount > THREE_MAX_TRIANGLES
    ? `The scene has ${metrics.triangleCount.toLocaleString()} triangles; the limit is ${THREE_MAX_TRIANGLES.toLocaleString()}. Use a lighter render profile or simplify the scene.`
    : null;
}

export const threeVersionSaveSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      scene: threeSceneSchema,
      expectedVersion: z.number().int().min(1),
      scriptSource: z.string().max(THREE_MAX_SCRIPT_CHARS).optional(),
    })
    .strict(),
  z.object({ action: z.literal('restore'), version: z.number().int().min(1) }).strict(),
]);
