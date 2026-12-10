import { THREE_RENDER_PROFILES } from './limits';

import type { ThreeGeometry, ThreeSceneDocument, ThreeSceneMetrics } from './types';

function geometryMetrics(geometry: ThreeGeometry | null): { triangles: number; vertices: number } {
  if (!geometry) return { triangles: 0, vertices: 0 };
  switch (geometry.type) {
    case 'box': {
      const faces =
        geometry.widthSegments * geometry.heightSegments +
        geometry.heightSegments * geometry.depthSegments +
        geometry.widthSegments * geometry.depthSegments;
      return { triangles: faces * 4, vertices: faces * 4 + 8 };
    }
    case 'sphere':
      return {
        triangles: geometry.widthSegments * geometry.heightSegments * 2,
        vertices: (geometry.widthSegments + 1) * (geometry.heightSegments + 1),
      };
    case 'cylinder':
      return {
        triangles: geometry.radialSegments * 4,
        vertices: geometry.radialSegments * 6,
      };
    case 'cone':
      return { triangles: geometry.radialSegments * 2, vertices: geometry.radialSegments * 3 };
    case 'plane':
      return {
        triangles: geometry.widthSegments * geometry.heightSegments * 2,
        vertices: (geometry.widthSegments + 1) * (geometry.heightSegments + 1),
      };
    case 'torus':
      return {
        triangles: geometry.radialSegments * geometry.tubularSegments * 2,
        vertices: geometry.radialSegments * geometry.tubularSegments,
      };
    case 'icosahedron':
      return {
        triangles: 20 * 4 ** geometry.detail,
        vertices: 12 * 4 ** geometry.detail,
      };
    case 'custom':
      return {
        triangles: Math.floor(geometry.indices.length / 3),
        vertices: Math.floor(geometry.vertices.length / 3),
      };
  }
}

export function sceneMetrics(scene: ThreeSceneDocument): ThreeSceneMetrics {
  let triangleCount = 0;
  let vertexCount = 0;
  let meshCount = 0;
  let instanceCount = 0;
  for (const object of scene.objects) {
    if (object.type === 'group') continue;
    const geometry = geometryMetrics(object.geometry);
    const copies = Math.max(1, object.instances.length + 1);
    meshCount += copies;
    instanceCount += object.instances.length;
    triangleCount += geometry.triangles * copies;
    vertexCount += geometry.vertices * copies;
  }
  const textureCount = new Set(
    scene.materials
      .map((material) => material.textureAttachmentId)
      .filter((value): value is string => Boolean(value)),
  ).size;
  const profile = THREE_RENDER_PROFILES[scene.settings.renderProfile];
  const warnings: string[] = [];
  if (triangleCount > profile.maxTriangles) {
    warnings.push(
      `This ${scene.settings.renderProfile} profile targets at most ${profile.maxTriangles.toLocaleString()} triangles; the scene has ${triangleCount.toLocaleString()}.`,
    );
  }
  if (scene.objects.length > 250) {
    warnings.push(
      'More than 250 scene objects can be slow on phones. Group or instance repeated props.',
    );
  }
  if (instanceCount > 0) {
    warnings.push(
      `${instanceCount} instance${instanceCount === 1 ? '' : 's'} are rendered from shared geometry.`,
    );
  }
  if (textureCount > 0) {
    warnings.push(
      `${textureCount} texture map${textureCount === 1 ? '' : 's'} are linked. Texture memory depends on the actual image dimensions and is not estimated from the scene JSON.`,
    );
  }
  if (scene.animations.length > 0) {
    warnings.push(
      'Animations are evaluated in the browser and are not baked into exported static meshes.',
    );
  }
  if (scene.interactions.length > 0) {
    warnings.push(
      'Interactive behaviours are included in the JSON scene and browser preview; GLB/OBJ exports contain geometry and materials, not game logic.',
    );
  }
  return {
    objectCount: scene.objects.length,
    meshCount,
    materialCount: scene.materials.length,
    lightCount: scene.lights.length,
    animationCount: scene.animations.length,
    interactionCount: scene.interactions.length,
    triangleCount,
    vertexCount,
    instanceCount,
    textureCount,
    estimatedTextureBytes: 0,
    warnings,
  };
}
