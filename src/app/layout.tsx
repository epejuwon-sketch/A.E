import type { Metadata, Viewport } from 'next';

import { ViewportSync } from '@/components/shell/ViewportSync';
import { startBackgroundRuntime } from '@/lib/modules/jobs/runtime';
import { APP_NAME } from '@/lib/version';

import { bodyFont, displayFont, interfaceFont } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} — Personal intelligence`,
    template: `%s · ${APP_NAME}`,
  },
  description:
    'A E is a personal AI assistant: a quiet, focused interface in front of substantial capability.',
  applicationName: APP_NAME,
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: APP_NAME,
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#050506',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NEXT_PHASE !== 'phase-production-build') {
    startBackgroundRuntime();
  }

  return (
    <html
      lang="en"
      className={`${bodyFont.variable} ${interfaceFont.variable} ${displayFont.variable}`}
    >
      <body>
        <div className="ae-ambient" aria-hidden="true" />
        <a className="ae-skip-link" href="#main">
          Skip to content
        </a>
        <ViewportSync />
        {children}
      </body>
    </html>
  );
}
