import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'A E — Personal intelligence',
    short_name: 'A E',
    description:
      'A E is a personal AI assistant: a quiet, focused interface in front of substantial capability.',
    start_url: '/chat',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#050506',
    theme_color: '#050506',
    icons: [
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
    ],
  };
}
