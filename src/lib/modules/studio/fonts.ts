export const STUDIO_FONTS = [
  { id: 'orbitron', label: 'Orbitron display', css: 'var(--ae-font-display)' },
  { id: 'oxanium', label: 'Oxanium interface', css: 'var(--ae-font-interface)' },
  { id: 'inter', label: 'Inter reading', css: 'var(--ae-font-sans)' },
  { id: 'georgia', label: 'Georgia serif', css: 'Georgia, Times New Roman, serif' },
  { id: 'mono', label: 'Monospace', css: 'var(--ae-font-mono)' },
] as const;

export type StudioFont = (typeof STUDIO_FONTS)[number]['id'];

export const STUDIO_FONT_IDS = STUDIO_FONTS.map((font) => font.id) as [StudioFont, ...StudioFont[]];

export function studioFontCss(font: StudioFont): string {
  return STUDIO_FONTS.find((entry) => entry.id === font)?.css ?? 'var(--ae-font-sans)';
}

export function studioFontCanvas(font: StudioFont): string {
  if (font === 'orbitron') return 'Orbitron, system-ui, sans-serif';
  if (font === 'oxanium') return 'Oxanium, system-ui, sans-serif';
  if (font === 'georgia') return 'Georgia, "Times New Roman", serif';
  if (font === 'mono') return 'ui-monospace, Menlo, Consolas, monospace';
  return 'Inter, system-ui, sans-serif';
}
