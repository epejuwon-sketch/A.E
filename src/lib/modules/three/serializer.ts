import type { ThreeGeometry, ThreeSceneDocument, ThreeSceneObject } from './types';

function literal(value: unknown): string {
  return JSON.stringify(value);
}

function geometryCall(
  object: ThreeSceneObject,
  variable: string,
  material: string | null,
  parent: string | null,
): string {
  const options: Record<string, unknown> = {
    name: object.name,
    parent: parent ?? undefined,
    material: material ?? undefined,
    position: object.position,
    rotation: object.rotation,
    scale: object.scale,
    visible: object.visible,
    castShadow: object.castShadow,
    receiveShadow: object.receiveShadow,
    pivot: object.pivot,
    tags: object.tags,
    category: object.category,
    collision:
      object.collision.type === 'none'
        ? undefined
        : {
            type: object.collision.type,
            size: object.collision.size ?? undefined,
            radius: object.collision.radius ?? undefined,
          },
    instances: object.instances.length > 0 ? object.instances : undefined,
  };
  const geometry = object.geometry;
  if (object.type === 'group') {
    return `const ${variable} = group(${literal(options)});`;
  }
  if (object.type === 'model') {
    return `const ${variable} = model({ ...${literal(options)}, assetId: ${literal(object.assetId)}, format: ${literal(object.modelFormat)} });`;
  }
  if (!geometry) return `const ${variable} = group(${literal(options)});`;
  const fn = geometry.type === 'custom' ? 'custom' : geometry.type;
  return `const ${variable} = ${fn}({ ...${literal(options)}, ...${literal(geometryOptions(geometry))} });`;
}

function geometryOptions(geometry: ThreeGeometry): Record<string, unknown> {
  switch (geometry.type) {
    case 'box':
      return {
        size: [geometry.width, geometry.height, geometry.depth],
        segments: Math.max(geometry.widthSegments, geometry.heightSegments, geometry.depthSegments),
      };
    case 'sphere':
      return {
        radius: geometry.radius,
        segments: geometry.widthSegments,
        rings: geometry.heightSegments,
      };
    case 'cylinder':
      return {
        radiusTop: geometry.radiusTop,
        radiusBottom: geometry.radiusBottom,
        height: geometry.height,
        segments: geometry.radialSegments,
      };
    case 'cone':
      return {
        radius: geometry.radius,
        height: geometry.height,
        segments: geometry.radialSegments,
      };
    case 'plane':
      return {
        width: geometry.width,
        height: geometry.height,
        widthSegments: geometry.widthSegments,
        heightSegments: geometry.heightSegments,
      };
    case 'torus':
      return {
        radius: geometry.radius,
        tube: geometry.tube,
        radialSegments: geometry.radialSegments,
        tubularSegments: geometry.tubularSegments,
      };
    case 'icosahedron':
      return { radius: geometry.radius, detail: geometry.detail };
    case 'custom':
      return { vertices: geometry.vertices, indices: geometry.indices };
  }
}

function orderedObjects(objects: ThreeSceneObject[]): ThreeSceneObject[] {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const output: ThreeSceneObject[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(object: ThreeSceneObject) {
    if (visited.has(object.id)) return;
    if (visiting.has(object.id)) return;
    visiting.add(object.id);
    if (object.parentId) {
      const parent = byId.get(object.parentId);
      if (parent) visit(parent);
    }
    visiting.delete(object.id);
    visited.add(object.id);
    output.push(object);
  }
  for (const object of objects) visit(object);
  return output;
}

/** Serializes a scene into the allowlisted A E 3D DSL. */
export function sceneToScript(scene: ThreeSceneDocument): string {
  const lines: string[] = [];
  const settings = scene.settings;
  lines.push(
    `scene(${literal({
      name: scene.name,
      background: settings.background,
      grid: settings.grid,
      shadows: settings.shadows,
      profile: settings.renderProfile,
      navigation: settings.navigation,
      ...(settings.fogFar > 0
        ? { fog: { color: settings.fogColor, near: settings.fogNear, far: settings.fogFar } }
        : {}),
    })});`,
  );
  lines.push(
    `camera(${literal({
      type: scene.camera.type,
      position: scene.camera.position,
      target: scene.camera.target,
      fov: scene.camera.fov,
      orthoSize: scene.camera.orthoSize,
      near: scene.camera.near,
      far: scene.camera.far,
    })});`,
  );
  for (const light of scene.lights) {
    lines.push(
      `light(${literal(light.type)}, ${literal({
        name: light.name,
        color: light.color,
        intensity: light.intensity,
        position: light.position,
        target: light.target,
        castShadow: light.castShadow,
      })});`,
    );
  }
  const materialVars = new Map<string, string>();
  scene.materials.forEach((material, index) => {
    const variable = `m${index + 1}`;
    materialVars.set(material.id, variable);
    lines.push(
      `const ${variable} = material(${literal({
        name: material.name,
        color: material.baseColor,
        metalness: material.metalness,
        roughness: material.roughness,
        opacity: material.opacity,
        transparent: material.transparent,
        emissive: material.emissive,
        emissiveIntensity: material.emissiveIntensity,
        wireframe: material.wireframe,
        texture: material.textureAttachmentId,
        textureRepeat: material.textureRepeat,
        textureRotation: material.textureRotation,
      })});`,
    );
  });
  const objectVars = new Map<string, string>();
  const objects = orderedObjects(scene.objects);
  objects.forEach((object, index) => objectVars.set(object.id, `o${index + 1}`));
  for (const object of objects) {
    const variable = objectVars.get(object.id)!;
    const material = object.materialId ? (materialVars.get(object.materialId) ?? null) : null;
    lines.push(
      geometryCall(
        object,
        variable,
        material,
        object.parentId ? (objectVars.get(object.parentId) ?? null) : null,
      ),
    );
  }
  for (const animation of scene.animations) {
    lines.push(
      `animate(${literal({
        name: animation.name,
        duration: animation.duration,
        loop: animation.loop,
        tracks: animation.tracks.map((track) => ({
          ...track,
          objectId: objectVars.get(track.objectId) ?? track.objectId,
        })),
      })});`,
    );
  }
  for (const interaction of scene.interactions) {
    lines.push(
      `interact(${literal({
        name: interaction.name,
        type: interaction.type,
        objectId: interaction.objectId
          ? (objectVars.get(interaction.objectId) ?? interaction.objectId)
          : null,
        key: interaction.key,
        action: interaction.action,
        axis: interaction.axis,
        speed: interaction.speed,
        distance: interaction.distance,
        message: interaction.message,
      })});`,
    );
  }
  return `${lines.join('\n')}\n`;
}
