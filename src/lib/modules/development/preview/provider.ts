import { getServerEnv } from '@/lib/platform/env';

import { DockerPreviewProvider } from './docker-provider';
import type { PreviewProvider } from './types';

let provider: PreviewProvider | null = null;

export function getPreviewProvider(): PreviewProvider {
  if (provider) return provider;
  const env = getServerEnv();
  const configured = env.A_E_PREVIEW_PROVIDER || env.A_E_DEVELOPMENT_PREVIEW_PROVIDER || 'docker';
  provider = new DockerPreviewProvider(configured);
  return provider;
}

export function resetPreviewProviderForTests(): void {
  provider = null;
}
