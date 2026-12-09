import { ValidationError } from '@/lib/platform/errors';

import { googleJsonBody, requestGoogleJson, type WorkspaceTransport } from '../transport';
import type { PresentationInfo, SlideOutline } from '../types';

const SERVICE_ID = 'google-slides';
const SLIDES_API = 'https://slides.googleapis.com/v1';

interface PageElement {
  objectId?: string;
  shape?: {
    placeholder?: { type?: string };
    text?: { textElements?: { textRun?: { content?: string } }[] };
  };
}

interface SlidePayload {
  objectId?: string;
  pageElements?: PageElement[];
}

interface PresentationPayload {
  presentationId?: string;
  title?: string;
  revisionId?: string;
  slides?: SlidePayload[];
}

interface BatchUpdatePayload {
  presentationId?: string;
  replies?: unknown[];
}

function presentationUrl(id: string): string {
  return `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/edit`;
}

function presentationInfo(payload: PresentationPayload): PresentationInfo {
  if (!payload.presentationId) {
    throw new ValidationError('Google Slides returned no presentation identifier.');
  }
  return {
    presentationId: payload.presentationId,
    title: payload.title ?? 'Untitled presentation',
    presentationUrl: presentationUrl(payload.presentationId),
    slideCount: payload.slides?.length ?? 0,
    revisionId: payload.revisionId ?? null,
  };
}

function placeholderId(
  slide: SlidePayload | undefined,
  type: 'TITLE' | 'SUBTITLE' | 'BODY',
): string | null {
  return (
    slide?.pageElements?.find((element) => element.shape?.placeholder?.type === type)?.objectId ??
    null
  );
}

function slideText(slide: SlidePayload | undefined, type: 'TITLE' | 'SUBTITLE' | 'BODY'): string {
  const element = slide?.pageElements?.find((value) => value.shape?.placeholder?.type === type);
  return (
    element?.shape?.text?.textElements
      ?.map((entry) => entry.textRun?.content ?? '')
      .join('')
      .trim() ?? ''
  );
}

function bodyText(item: SlideOutline['slides'][number]): string {
  if (item.bullets?.length) return item.bullets.map((bullet) => `• ${bullet}`).join('\n');
  return item.body ?? '';
}

export interface SlidesAdapter {
  createOutline(accessToken: string, outline: SlideOutline): Promise<PresentationInfo>;
  read(accessToken: string, presentationId: string): Promise<PresentationInfo>;
  addSlide(
    accessToken: string,
    presentationId: string,
    input: { title: string; body?: string; bullets?: string[]; imageUrl?: string },
  ): Promise<PresentationInfo>;
  updateSlideText(
    accessToken: string,
    presentationId: string,
    input: { slideIndex: number; placeholder: 'TITLE' | 'SUBTITLE' | 'BODY'; text: string },
  ): Promise<PresentationInfo>;
  insertTextBox(
    accessToken: string,
    presentationId: string,
    input: { slideIndex: number; text: string },
  ): Promise<PresentationInfo>;
  insertImage(
    accessToken: string,
    presentationId: string,
    input: { slideIndex: number; imageUrl: string },
  ): Promise<PresentationInfo>;
  reorderSlides(
    accessToken: string,
    presentationId: string,
    slideObjectIds: string[],
  ): Promise<PresentationInfo>;
}

export function createSlidesAdapter(transport: WorkspaceTransport): SlidesAdapter {
  async function readPayload(
    accessToken: string,
    presentationId: string,
  ): Promise<PresentationPayload> {
    return requestGoogleJson<PresentationPayload>(
      transport,
      {
        method: 'GET',
        url: `${SLIDES_API}/presentations/${encodeURIComponent(presentationId)}`,
        accessToken,
      },
      SERVICE_ID,
    );
  }

  async function batch(
    accessToken: string,
    presentationId: string,
    requests: Record<string, unknown>[],
  ): Promise<void> {
    await requestGoogleJson<BatchUpdatePayload>(
      transport,
      {
        method: 'POST',
        url: `${SLIDES_API}/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
        accessToken,
        ...googleJsonBody({ requests }),
      },
      SERVICE_ID,
    );
  }

  return {
    async createOutline(accessToken, outline) {
      if (outline.slides.length === 0) throw new ValidationError('A slide outline is required.');
      if (outline.slides.length > 30) throw new ValidationError('The outline exceeds 30 slides.');
      const created = await requestGoogleJson<PresentationPayload>(
        transport,
        {
          method: 'POST',
          url: `${SLIDES_API}/presentations`,
          accessToken,
          ...googleJsonBody({ title: outline.title }),
        },
        SERVICE_ID,
      );
      if (!created.presentationId) {
        throw new ValidationError('Google Slides did not create the presentation.');
      }
      const presentationId = created.presentationId;
      const extraSlides = outline.slides.slice(1);
      if (extraSlides.length > 0) {
        await batch(
          accessToken,
          presentationId,
          extraSlides.map((slide) => ({
            createSlide: {
              slideLayoutReference: {
                predefinedLayout: slide.imageUrl ? 'TITLE_ONLY' : 'TITLE_AND_BODY',
              },
            },
          })),
        );
      }
      let current = await readPayload(accessToken, presentationId);
      const updated = current.slides ?? [];
      const requests: Record<string, unknown>[] = [];
      outline.slides.forEach((item, index) => {
        const slide = updated[index];
        const titleId = placeholderId(slide, 'TITLE');
        if (titleId) requests.push({ insertText: { objectId: titleId, text: item.title } });
        if (index === 0 && outline.subtitle) {
          const subtitleId = placeholderId(slide, 'SUBTITLE');
          if (subtitleId) {
            requests.push({ insertText: { objectId: subtitleId, text: outline.subtitle } });
          }
        } else {
          const bodyId = placeholderId(slide, 'BODY');
          const text = bodyText(item);
          if (bodyId && text) requests.push({ insertText: { objectId: bodyId, text } });
        }
        if (item.imageUrl) {
          if (!/^https:\/\//i.test(item.imageUrl)) {
            throw new ValidationError('Slide image URLs must use HTTPS.');
          }
          if (slide?.objectId) {
            requests.push({
              createImage: {
                url: item.imageUrl,
                pageObjectId: slide.objectId,
                elementProperties: {
                  pageObjectId: slide.objectId,
                  size: {
                    width: { magnitude: 6_858_000, unit: 'EMU' },
                    height: { magnitude: 3_429_000, unit: 'EMU' },
                  },
                  transform: {
                    scaleX: 1,
                    scaleY: 1,
                    translateX: 914_400,
                    translateY: 1_828_800,
                    unit: 'EMU',
                  },
                },
              },
            });
          }
        }
      });
      if (requests.length > 0) await batch(accessToken, presentationId, requests);
      current = await readPayload(accessToken, presentationId);
      return presentationInfo(current);
    },

    async read(accessToken, presentationId) {
      return presentationInfo(await readPayload(accessToken, presentationId));
    },

    async addSlide(accessToken, presentationId, input) {
      await batch(accessToken, presentationId, [
        {
          createSlide: {
            slideLayoutReference: {
              predefinedLayout: input.imageUrl ? 'TITLE_ONLY' : 'TITLE_AND_BODY',
            },
          },
        },
      ]);
      const current = await readPayload(accessToken, presentationId);
      const slide = current.slides?.at(-1);
      if (!slide) throw new ValidationError('Google Slides did not create the slide.');
      const requests: Record<string, unknown>[] = [];
      const titleId = placeholderId(slide, 'TITLE');
      if (titleId) requests.push({ insertText: { objectId: titleId, text: input.title } });
      const text = input.bullets?.length
        ? input.bullets.map((bullet) => `• ${bullet}`).join('\n')
        : (input.body ?? '');
      const bodyId = placeholderId(slide, 'BODY');
      if (bodyId && text) requests.push({ insertText: { objectId: bodyId, text } });
      if (input.imageUrl) {
        if (!/^https:\/\//i.test(input.imageUrl)) {
          throw new ValidationError('Slide image URLs must use HTTPS.');
        }
        requests.push({
          createImage: {
            url: input.imageUrl,
            pageObjectId: slide.objectId,
            elementProperties: {
              pageObjectId: slide.objectId,
              size: {
                width: { magnitude: 6_858_000, unit: 'EMU' },
                height: { magnitude: 3_429_000, unit: 'EMU' },
              },
            },
          },
        });
      }
      if (requests.length > 0) await batch(accessToken, presentationId, requests);
      return presentationInfo(await readPayload(accessToken, presentationId));
    },

    async updateSlideText(accessToken, presentationId, input) {
      const current = await readPayload(accessToken, presentationId);
      const slide = current.slides?.[input.slideIndex];
      const objectId = placeholderId(slide, input.placeholder);
      if (!objectId) throw new ValidationError('That slide placeholder was not found.');
      const existing = slideText(slide, input.placeholder);
      const requests: Record<string, unknown>[] = [];
      if (existing.length > 0) {
        requests.push({
          deleteText: { objectId, textRange: { type: 'ALL' } },
        });
      }
      if (input.text) requests.push({ insertText: { objectId, text: input.text } });
      await batch(accessToken, presentationId, requests);
      return presentationInfo(await readPayload(accessToken, presentationId));
    },

    async insertTextBox(accessToken, presentationId, input) {
      const current = await readPayload(accessToken, presentationId);
      const slide = current.slides?.[input.slideIndex];
      if (!slide?.objectId) throw new ValidationError('That slide was not found.');
      const objectId = `ae-text-${crypto.randomUUID()}`;
      await batch(accessToken, presentationId, [
        {
          createShape: {
            objectId,
            shapeType: 'TEXT_BOX',
            elementProperties: {
              pageObjectId: slide.objectId,
              size: {
                width: { magnitude: 5_486_400, unit: 'EMU' },
                height: { magnitude: 914_400, unit: 'EMU' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: 914_400,
                translateY: 5_486_400,
                unit: 'EMU',
              },
            },
          },
        },
        { insertText: { objectId, text: input.text } },
      ]);
      return presentationInfo(await readPayload(accessToken, presentationId));
    },

    async insertImage(accessToken, presentationId, input) {
      if (!/^https:\/\//i.test(input.imageUrl)) {
        throw new ValidationError('Slide image URLs must use HTTPS.');
      }
      const current = await readPayload(accessToken, presentationId);
      const slide = current.slides?.[input.slideIndex];
      if (!slide?.objectId) throw new ValidationError('That slide was not found.');
      await batch(accessToken, presentationId, [
        {
          createImage: {
            url: input.imageUrl,
            pageObjectId: slide.objectId,
            elementProperties: {
              pageObjectId: slide.objectId,
              size: {
                width: { magnitude: 4_572_000, unit: 'EMU' },
                height: { magnitude: 2_743_200, unit: 'EMU' },
              },
            },
          },
        },
      ]);
      return presentationInfo(await readPayload(accessToken, presentationId));
    },

    async reorderSlides(accessToken, presentationId, slideObjectIds) {
      if (slideObjectIds.length === 0) throw new ValidationError('No slide order was supplied.');
      const current = await readPayload(accessToken, presentationId);
      const known = new Set((current.slides ?? []).map((slide) => slide.objectId));
      if (slideObjectIds.some((id) => !known.has(id))) {
        throw new ValidationError('The requested slide order contains an unknown slide.');
      }
      await batch(accessToken, presentationId, [
        {
          updateSlidesPosition: {
            slideObjectIds,
            insertionIndex: 0,
          },
        },
      ]);
      return presentationInfo(await readPayload(accessToken, presentationId));
    },
  };
}
