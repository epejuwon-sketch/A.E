export interface VideoTemplate {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  targetSeconds: number;
  description: string;
}

/**
 * Practical starting formats. These dimensions are general composition
 * presets, not claims of official platform certification.
 */
export const VIDEO_TEMPLATES: readonly VideoTemplate[] = [
  {
    id: 'short-social',
    name: 'Short social video',
    width: 1080,
    height: 1920,
    fps: 30,
    targetSeconds: 30,
    description: 'A vertical 9:16 short-form starting point.',
  },
  {
    id: 'product-showcase',
    name: 'Product showcase',
    width: 1920,
    height: 1080,
    fps: 30,
    targetSeconds: 45,
    description: 'A wide 16:9 showcase with room for titles.',
  },
  {
    id: 'educational-explainer',
    name: 'Educational explainer',
    width: 1920,
    height: 1080,
    fps: 30,
    targetSeconds: 120,
    description: 'A wide scene-led explainer structure.',
  },
  {
    id: 'presentation-video',
    name: 'Presentation video',
    width: 1920,
    height: 1080,
    fps: 30,
    targetSeconds: 90,
    description: 'A wide presentation-safe frame.',
  },
  {
    id: 'promotional',
    name: 'Promotional video',
    width: 1080,
    height: 1920,
    fps: 30,
    targetSeconds: 45,
    description: 'A vertical promotional starting point.',
  },
  {
    id: 'highlight-reel',
    name: 'Personal highlight reel',
    width: 1080,
    height: 1080,
    fps: 30,
    targetSeconds: 60,
    description: 'A square 1:1 highlight layout.',
  },
  {
    id: 'custom',
    name: 'Custom project',
    width: 1280,
    height: 720,
    fps: 30,
    targetSeconds: 60,
    description: 'Start from any supported even dimension.',
  },
];

export const VIDEO_MIN_DIMENSION = 128;
export const VIDEO_MAX_DIMENSION = 3840;
export const VIDEO_MIN_DURATION = 0.1;
export const VIDEO_MAX_DURATION = 600;
export const VIDEO_MAX_TRACKS = 12;
export const VIDEO_MAX_CLIPS = 120;
export const VIDEO_MAX_TRACK_CLIPS = 60;
export const VIDEO_MAX_TEXT = 500;
export const VIDEO_FPS_VALUES = [24, 25, 30, 60] as const;
export const VIDEO_ASPECT_RATIOS = [
  { id: '16:9', width: 1920, height: 1080, label: '16:9 wide' },
  { id: '9:16', width: 1080, height: 1920, label: '9:16 vertical' },
  { id: '1:1', width: 1080, height: 1080, label: '1:1 square' },
  { id: '4:5', width: 1080, height: 1350, label: '4:5 portrait' },
] as const;

export function videoTemplate(id: string | undefined): VideoTemplate {
  return VIDEO_TEMPLATES.find((template) => template.id === id) ?? VIDEO_TEMPLATES[0]!;
}
