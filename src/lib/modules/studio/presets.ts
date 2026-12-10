export interface StudioPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  description: string;
}

/**
 * General-purpose starting sizes. These are not official platform
 * specifications; they are practical dimensions for the stated format.
 */
export const STUDIO_PRESETS: readonly StudioPreset[] = [
  {
    id: 'social-square',
    name: 'Social square',
    width: 1080,
    height: 1080,
    description: 'A general square social graphic. Not an official platform specification.',
  },
  {
    id: 'social-story',
    name: 'Social story',
    width: 1080,
    height: 1920,
    description: 'A general vertical story layout. Not an official platform specification.',
  },
  {
    id: 'presentation',
    name: 'Presentation graphic',
    width: 1920,
    height: 1080,
    description: 'A wide slide or presentation image.',
  },
  {
    id: 'poster',
    name: 'Poster or flyer',
    width: 1240,
    height: 1754,
    description: 'A portrait print-inspired layout at roughly A4 proportion.',
  },
  {
    id: 'thumbnail',
    name: 'Thumbnail',
    width: 1280,
    height: 720,
    description: 'A wide thumbnail or cover image.',
  },
  {
    id: 'banner',
    name: 'Promotional banner',
    width: 1600,
    height: 600,
    description: 'A simple wide promotional banner.',
  },
  {
    id: 'custom',
    name: 'Custom canvas',
    width: 1200,
    height: 1200,
    description: 'Start from any supported size.',
  },
];

export const STUDIO_MIN_DIMENSION = 64;
export const STUDIO_MAX_DIMENSION = 4096;
export const STUDIO_MAX_ELEMENTS = 60;
export const STUDIO_MAX_TEXT = 4_000;

export function studioPreset(id: string): StudioPreset {
  return STUDIO_PRESETS.find((preset) => preset.id === id) ?? STUDIO_PRESETS[0]!;
}
