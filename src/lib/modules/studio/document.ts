import {
  STUDIO_MAX_DIMENSION,
  STUDIO_MAX_ELEMENTS,
  STUDIO_MAX_TEXT,
  STUDIO_MIN_DIMENSION,
} from './presets';
import type {
  StudioBrandKit,
  StudioCanvasDocument,
  StudioElement,
  StudioImageElement,
  StudioShapeElement,
  StudioTextElement,
} from './types';

export function studioElementId(): string {
  return crypto.randomUUID();
}

export function createBlankDocument(
  width: number,
  height: number,
  background = '#0b0b0e',
): StudioCanvasDocument {
  return {
    version: 1,
    canvas: {
      width: clampDimension(width),
      height: clampDimension(height),
      background: safeColor(background),
    },
    elements: [],
  };
}

export function createStarterDocument(input: {
  title: string;
  width: number;
  height: number;
  brandKit?: StudioBrandKit | null;
}): StudioCanvasDocument {
  const width = clampDimension(input.width);
  const height = clampDimension(input.height);
  const padding = Math.round(Math.min(width, height) * 0.1);
  const titleSize = Math.round(Math.min(width, height) * 0.075);
  const bodySize = Math.round(Math.min(width, height) * 0.032);
  const title = input.title.trim().slice(0, 120) || 'Untitled design';
  const primary = input.brandKit?.primaryColor ?? '#d7e1f0';
  const secondary = input.brandKit?.secondaryColor ?? '#b9c6dc';
  const headingFont = input.brandKit?.headingFont ?? 'orbitron';
  const bodyFont = input.brandKit?.bodyFont ?? 'inter';
  const background = '#0b0b0e';

  const accent: StudioShapeElement = {
    id: studioElementId(),
    type: 'shape',
    shape: 'rectangle',
    x: padding,
    y: padding,
    width: Math.max(40, Math.round(width * 0.16)),
    height: 6,
    radius: 3,
    fill: primary,
    opacity: 1,
  };
  const heading: StudioTextElement = {
    id: studioElementId(),
    type: 'text',
    text: title,
    x: padding,
    y: padding + 32,
    width: width - padding * 2,
    height: Math.max(80, titleSize * 2.4),
    fontSize: titleSize,
    fontWeight: 600,
    color: '#f1f2f4',
    backgroundColor: null,
    align: 'left',
    lineHeight: 1.1,
    letterSpacing: 0,
    fontFamily: headingFont,
    opacity: 1,
  };
  const subheading: StudioTextElement = {
    id: studioElementId(),
    type: 'text',
    text: input.brandKit?.guidance?.trim().slice(0, 180) || 'A new visual direction.',
    x: padding,
    y: padding + 32 + Math.round(titleSize * 2.4) + 20,
    width: Math.min(width - padding * 2, Math.round(width * 0.72)),
    height: Math.max(60, bodySize * 3),
    fontSize: bodySize,
    fontWeight: 400,
    color: secondary,
    backgroundColor: null,
    align: 'left',
    lineHeight: 1.5,
    letterSpacing: 0.5,
    fontFamily: bodyFont,
    opacity: 0.9,
  };

  return {
    version: 1,
    canvas: { width, height, background },
    elements: [accent, heading, subheading],
  };
}

export function createTextElement(document: StudioCanvasDocument): StudioTextElement {
  const padding = Math.round(document.canvas.width * 0.08);
  return {
    id: studioElementId(),
    type: 'text',
    text: 'Your words',
    x: padding,
    y: Math.round(document.canvas.height * 0.4),
    width: document.canvas.width - padding * 2,
    height: 96,
    fontSize: Math.max(20, Math.round(document.canvas.width * 0.045)),
    fontWeight: 500,
    color: '#f1f2f4',
    backgroundColor: null,
    align: 'left',
    lineHeight: 1.25,
    letterSpacing: 0,
    fontFamily: 'inter',
    opacity: 1,
  };
}

export function createShapeElement(
  document: StudioCanvasDocument,
  shape: StudioShapeElement['shape'] = 'rectangle',
): StudioShapeElement {
  const width = Math.round(document.canvas.width * 0.28);
  const height = shape === 'line' ? 4 : Math.round(document.canvas.height * 0.18);
  return {
    id: studioElementId(),
    type: 'shape',
    shape,
    x: Math.round((document.canvas.width - width) / 2),
    y: Math.round((document.canvas.height - height) / 2),
    width,
    height,
    radius: shape === 'rectangle' ? 12 : 0,
    fill: '#b9c6dc',
    opacity: shape === 'line' ? 0.8 : 1,
  };
}

export function createImageElement(
  document: StudioCanvasDocument,
  assetId: string,
): StudioImageElement {
  const width = Math.round(document.canvas.width * 0.5);
  const height = Math.round(document.canvas.height * 0.5);
  return {
    id: studioElementId(),
    type: 'image',
    assetId,
    x: Math.round((document.canvas.width - width) / 2),
    y: Math.round((document.canvas.height - height) / 2),
    width,
    height,
    fit: 'cover',
    radius: 12,
    opacity: 1,
  };
}

export function sourceAssetIds(document: StudioCanvasDocument): string[] {
  return [
    ...new Set(
      document.elements
        .filter((element) => element.type === 'image')
        .map((element) => element.assetId),
    ),
  ];
}

export function applyBrandKit(
  document: StudioCanvasDocument,
  kit: StudioBrandKit,
): StudioCanvasDocument {
  return {
    ...document,
    elements: document.elements.map((element) => {
      if (element.type === 'text') {
        return {
          ...element,
          fontFamily: element.fontSize >= 32 ? kit.headingFont : kit.bodyFont,
          color: element.fontWeight >= 600 ? kit.primaryColor : kit.secondaryColor,
        };
      }
      if (element.type === 'shape') {
        return { ...element, fill: kit.primaryColor };
      }
      return element;
    }),
  };
}

export function resizeDocument(
  document: StudioCanvasDocument,
  width: number,
  height: number,
): StudioCanvasDocument {
  const nextWidth = clampDimension(width);
  const nextHeight = clampDimension(height);
  const scaleX = nextWidth / document.canvas.width;
  const scaleY = nextHeight / document.canvas.height;
  return {
    ...document,
    canvas: { ...document.canvas, width: nextWidth, height: nextHeight },
    elements: document.elements.map((element) => ({
      ...element,
      x: Math.round(element.x * scaleX),
      y: Math.round(element.y * scaleY),
      width: Math.max(1, Math.round(element.width * scaleX)),
      height: Math.max(1, Math.round(element.height * scaleY)),
    })),
  };
}

export function clampElement(
  element: StudioElement,
  document: StudioCanvasDocument,
): StudioElement {
  const clampNumber = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  const width = clampNumber(element.width, 1, STUDIO_MAX_DIMENSION);
  const height = clampNumber(element.height, 1, STUDIO_MAX_DIMENSION);
  return {
    ...element,
    x: clampNumber(element.x, -STUDIO_MAX_DIMENSION, STUDIO_MAX_DIMENSION * 2),
    y: clampNumber(element.y, -STUDIO_MAX_DIMENSION, STUDIO_MAX_DIMENSION * 2),
    width: Math.min(width, document.canvas.width * 3),
    height: Math.min(height, document.canvas.height * 3),
    opacity: clampNumber(element.opacity, 0, 1),
  };
}

export function clampDimension(value: number): number {
  const numeric = Number.isFinite(value) ? Math.round(value) : STUDIO_MIN_DIMENSION;
  return Math.min(STUDIO_MAX_DIMENSION, Math.max(STUDIO_MIN_DIMENSION, numeric));
}

export function clampDocument(document: StudioCanvasDocument): StudioCanvasDocument {
  return {
    version: 1,
    canvas: {
      width: clampDimension(document.canvas.width),
      height: clampDimension(document.canvas.height),
      background: safeColor(document.canvas.background),
    },
    elements: document.elements.slice(0, STUDIO_MAX_ELEMENTS).map((element) => {
      const clamped = clampElement(element, document);
      if (clamped.type === 'text') {
        return { ...clamped, text: clamped.text.slice(0, STUDIO_MAX_TEXT) };
      }
      return clamped;
    }),
  };
}

export function safeColor(value: string, fallback = '#0b0b0e'): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
