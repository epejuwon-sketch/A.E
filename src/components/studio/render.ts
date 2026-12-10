import { studioFontCanvas } from '@/lib/modules/studio/fonts';
import type {
  StudioCanvasDocument,
  StudioElement,
  StudioImageElement,
  StudioShapeElement,
  StudioTextElement,
} from '@/lib/modules/studio/types';

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const limit = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + limit, y);
  context.lineTo(x + width - limit, y);
  context.quadraticCurveTo(x + width, y, x + width, y + limit);
  context.lineTo(x + width, y + height - limit);
  context.quadraticCurveTo(x + width, y + height, x + width - limit, y + height);
  context.lineTo(x + limit, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - limit);
  context.lineTo(x, y + limit);
  context.quadraticCurveTo(x, y, x + limit, y);
  context.closePath();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('An image layer could not be decoded.'));
    image.src = url;
  });
}

function splitLongToken(
  context: CanvasRenderingContext2D,
  token: string,
  maxWidth: number,
): string[] {
  if (context.measureText(token).width <= maxWidth) return [token];
  const pieces: string[] = [];
  let current = '';
  for (const character of token) {
    const candidate = current + character;
    if (current && context.measureText(candidate).width > maxWidth) {
      pieces.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph.trim() === '') {
      lines.push('');
      continue;
    }
    const words = paragraph.split(/\s+/);
    let line = '';
    for (const word of words) {
      const pieces = splitLongToken(context, word, maxWidth);
      for (const piece of pieces) {
        const candidate = line ? `${line} ${piece}` : piece;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line);
          line = piece;
        } else {
          line = candidate;
        }
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawImageElement(
  context: CanvasRenderingContext2D,
  element: StudioImageElement,
  image: HTMLImageElement,
): void {
  context.save();
  context.globalAlpha = element.opacity;
  roundedRect(context, element.x, element.y, element.width, element.height, element.radius);
  context.clip();
  const scale =
    element.fit === 'cover'
      ? Math.max(element.width / image.naturalWidth, element.height / image.naturalHeight)
      : Math.min(element.width / image.naturalWidth, element.height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.drawImage(
    image,
    element.x + (element.width - drawWidth) / 2,
    element.y + (element.height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
  context.restore();
}

function drawTextElement(context: CanvasRenderingContext2D, element: StudioTextElement): void {
  context.save();
  context.globalAlpha = element.opacity;
  if (element.backgroundColor) {
    context.fillStyle = element.backgroundColor;
    roundedRect(context, element.x, element.y, element.width, element.height, 8);
    context.fill();
  }
  const padding = Math.min(24, Math.round(element.fontSize * 0.4));
  const maxWidth = Math.max(1, element.width - padding * 2);
  context.font = `${element.fontWeight} ${element.fontSize}px ${studioFontCanvas(element.fontFamily)}`;
  context.textBaseline = 'top';
  context.fillStyle = element.color;
  const letterSpacingContext = context as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in context) {
    letterSpacingContext.letterSpacing = `${element.letterSpacing}px`;
  }
  const lines = wrapText(context, element.text || ' ', maxWidth);
  const lineHeight = element.fontSize * element.lineHeight;
  context.beginPath();
  context.rect(element.x, element.y, element.width, element.height);
  context.clip();
  let y = element.y + padding;
  const anchorX =
    element.align === 'center'
      ? element.x + element.width / 2
      : element.align === 'right'
        ? element.x + element.width - padding
        : element.x + padding;
  context.textAlign = element.align;
  for (const line of lines) {
    if (y > element.y + element.height) break;
    context.fillText(line, anchorX, y);
    y += lineHeight;
  }
  context.restore();
}

function drawShapeElement(context: CanvasRenderingContext2D, element: StudioShapeElement): void {
  context.save();
  context.globalAlpha = element.opacity;
  context.fillStyle = element.fill;
  if (element.shape === 'ellipse') {
    context.beginPath();
    context.ellipse(
      element.x + element.width / 2,
      element.y + element.height / 2,
      element.width / 2,
      element.height / 2,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();
  } else if (element.shape === 'line') {
    context.fillRect(element.x, element.y, element.width, Math.max(1, element.height));
  } else {
    roundedRect(context, element.x, element.y, element.width, element.height, element.radius);
    context.fill();
  }
  context.restore();
}

async function drawElement(
  context: CanvasRenderingContext2D,
  element: StudioElement,
): Promise<void> {
  if (element.type === 'text') {
    drawTextElement(context, element);
    return;
  }
  if (element.type === 'shape') {
    drawShapeElement(context, element);
    return;
  }
  const url = `/api/attachments/${element.assetId}`;
  try {
    const image = await loadImage(url);
    drawImageElement(context, element, image);
  } catch {
    context.save();
    context.fillStyle = '#17181c';
    context.strokeStyle = '#3b3f47';
    context.lineWidth = 2;
    roundedRect(context, element.x, element.y, element.width, element.height, element.radius);
    context.fill();
    context.stroke();
    context.fillStyle = '#8d939d';
    context.font = `500 ${Math.max(14, Math.round(element.width / 22))}px Inter, sans-serif`;
    context.textAlign = 'center';
    context.fillText(
      'Image unavailable',
      element.x + element.width / 2,
      element.y + element.height / 2,
    );
    context.restore();
  }
}

export async function renderComposition(
  document: StudioCanvasDocument,
): Promise<HTMLCanvasElement> {
  const canvas = window.document.createElement('canvas');
  canvas.width = document.canvas.width;
  canvas.height = document.canvas.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot create a 2D canvas for export.');
  context.fillStyle = document.canvas.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const element of document.elements) {
    await drawElement(context, element);
  }
  return canvas;
}

function canvasBlob(
  canvas: HTMLCanvasElement,
  format: 'png' | 'jpeg',
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('The browser could not encode the composition.'));
      },
      format === 'png' ? 'image/png' : 'image/jpeg',
      format === 'jpeg' ? quality / 100 : undefined,
    );
  });
}

export async function renderCompositionBlob(
  document: StudioCanvasDocument,
  format: 'png' | 'jpeg',
  quality = 90,
): Promise<Blob> {
  const canvas = await renderComposition(document);
  return canvasBlob(canvas, format, quality);
}
