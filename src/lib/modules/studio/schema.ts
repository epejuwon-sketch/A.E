import { z } from 'zod';

import { STUDIO_FONT_IDS } from './fonts';
import {
  STUDIO_MAX_DIMENSION,
  STUDIO_MAX_ELEMENTS,
  STUDIO_MAX_TEXT,
  STUDIO_MIN_DIMENSION,
} from './presets';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hexadecimal colour.');
const resourceId = z.uuid();
const font = z.enum(STUDIO_FONT_IDS);

const elementBase = {
  id: resourceId,
  x: z
    .number()
    .finite()
    .min(-STUDIO_MAX_DIMENSION)
    .max(STUDIO_MAX_DIMENSION * 2),
  y: z
    .number()
    .finite()
    .min(-STUDIO_MAX_DIMENSION)
    .max(STUDIO_MAX_DIMENSION * 2),
  width: z.number().finite().min(1).max(STUDIO_MAX_DIMENSION),
  height: z.number().finite().min(1).max(STUDIO_MAX_DIMENSION),
  opacity: z.number().min(0).max(1),
};

const imageElement = z
  .object({
    ...elementBase,
    type: z.literal('image'),
    assetId: resourceId,
    fit: z.enum(['cover', 'contain']),
    radius: z.number().min(0).max(512),
  })
  .strict();

const textElement = z
  .object({
    ...elementBase,
    type: z.literal('text'),
    text: z.string().max(STUDIO_MAX_TEXT),
    fontFamily: font,
    fontSize: z.number().min(8).max(512),
    fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)]),
    color,
    backgroundColor: color.nullable(),
    align: z.enum(['left', 'center', 'right']),
    lineHeight: z.number().min(0.8).max(3),
    letterSpacing: z.number().min(-5).max(50),
  })
  .strict();

const shapeElement = z
  .object({
    ...elementBase,
    type: z.literal('shape'),
    shape: z.enum(['rectangle', 'ellipse', 'line']),
    fill: color,
    radius: z.number().min(0).max(512),
  })
  .strict();

export const studioElementSchema = z.discriminatedUnion('type', [
  imageElement,
  textElement,
  shapeElement,
]);

export const studioDocumentSchema = z
  .object({
    version: z.literal(1),
    canvas: z
      .object({
        width: z.number().int().min(STUDIO_MIN_DIMENSION).max(STUDIO_MAX_DIMENSION),
        height: z.number().int().min(STUDIO_MIN_DIMENSION).max(STUDIO_MAX_DIMENSION),
        background: color,
      })
      .strict(),
    elements: z.array(studioElementSchema).max(STUDIO_MAX_ELEMENTS),
  })
  .strict()
  .refine(
    (document) =>
      new Set(document.elements.map((element) => element.id)).size === document.elements.length,
    { message: 'Every composition element needs a unique id.' },
  );

export const studioProjectCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    brandKitId: resourceId.nullable().optional(),
  })
  .strict();

export const studioProjectUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    brandKitId: resourceId.nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.');

export const studioBrandKitSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    logoAttachmentId: resourceId.nullable().optional(),
    primaryColor: color,
    secondaryColor: color,
    headingFont: font,
    bodyFont: font,
    guidance: z.string().trim().max(2_000).optional(),
    layoutPreferences: z
      .object({
        padding: z.number().min(0).max(512).optional(),
        align: z.enum(['left', 'center', 'right']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const studioCompositionCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    document: studioDocumentSchema,
  })
  .strict();

export const studioCompositionUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    document: studioDocumentSchema,
  })
  .strict();

export const studioRestoreSchema = z
  .object({
    version: z.number().int().min(1),
  })
  .strict();

export const studioExportSchema = z
  .object({
    attachmentId: resourceId,
    format: z.enum(['png', 'jpeg']),
    compositionVersion: z.number().int().min(1),
    quality: z.number().int().min(1).max(100).nullable().optional(),
  })
  .strict();
