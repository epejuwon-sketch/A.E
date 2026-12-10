export const THREE_MAX_OBJECTS = 512;
export const THREE_MAX_MATERIALS = 64;
export const THREE_MAX_LIGHTS = 16;
export const THREE_MAX_ANIMATIONS = 8;
export const THREE_MAX_INTERACTIONS = 16;
export const THREE_MAX_INSTANCES = 64;
export const THREE_MAX_SCRIPT_CHARS = 20_000;
export const THREE_MAX_TRIANGLES = 400_000;
export const THREE_SCRIPT_TIMEOUT_MS = 300;
export const THREE_MAX_SCENE_BYTES = 2_000_000;

export const THREE_RENDER_PROFILES = {
  mobile: { maxPixelRatio: 1, shadows: false, antialias: false, maxTriangles: 80_000 },
  balanced: { maxPixelRatio: 1.5, shadows: false, antialias: true, maxTriangles: 180_000 },
  desktop: { maxPixelRatio: 2, shadows: true, antialias: true, maxTriangles: 400_000 },
  high: { maxPixelRatio: 2, shadows: true, antialias: true, maxTriangles: 900_000 },
} as const;
