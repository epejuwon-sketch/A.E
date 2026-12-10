import localFont from 'next/font/local';

/**
 * Self-hosted variable fonts. Orbitron carries the A E wordmark, Oxanium carries
 * interface titles and labels, Inter carries prose. All three are licensed under
 * the SIL Open Font License; see src/assets/fonts/OFL-*.txt.
 */
export const displayFont = localFont({
  src: '../assets/fonts/orbitron-latin-wght-normal.woff2',
  weight: '400 900',
  variable: '--ae-font-orbitron',
  display: 'swap',
  preload: true,
  fallback: ['system-ui', 'sans-serif'],
});

export const interfaceFont = localFont({
  src: '../assets/fonts/oxanium-latin-wght-normal.woff2',
  weight: '200 800',
  variable: '--ae-font-oxanium',
  display: 'swap',
  preload: true,
  fallback: ['system-ui', 'sans-serif'],
});

export const bodyFont = localFont({
  src: '../assets/fonts/inter-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--ae-font-inter',
  display: 'swap',
  preload: true,
  fallback: ['system-ui', 'sans-serif'],
});
