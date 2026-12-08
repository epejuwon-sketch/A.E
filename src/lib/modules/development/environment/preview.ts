import { getServerEnv } from '@/lib/platform/env';
import { NotImplementedError } from '@/lib/platform/errors';

import type { PreviewStatus } from '../types';

export interface PreviewRequest {
  ownerId: string;
  workspaceId: string;
  projectType: string;
}

export interface PreviewRecord {
  id: string;
  provider: string;
  workspaceId: string;
  url: string;
  runtimeState: 'starting' | 'healthy' | 'unhealthy' | 'stopped';
  createdAt: string;
  expiresAt: string;
  accessPolicy: 'owner';
}

export interface PreviewProvider {
  readonly id: string;
  status(): Promise<PreviewStatus>;
  create(request: PreviewRequest): Promise<PreviewRecord>;
  verify(record: PreviewRecord): Promise<boolean>;
  destroy(record: PreviewRecord): Promise<void>;
}

/** No preview provider is installed. This deliberately refuses rather than issuing a fake URL. */
export class UnavailablePreviewProvider implements PreviewProvider {
  readonly id: string;

  constructor() {
    this.id = getServerEnv().A_E_DEVELOPMENT_PREVIEW_PROVIDER ?? 'none';
  }

  status(): Promise<PreviewStatus> {
    return Promise.resolve({
      state: this.id === 'none' ? 'unavailable' : 'blocked',
      provider: this.id,
      detail:
        this.id === 'none'
          ? 'No isolated preview infrastructure is configured. A E will not fabricate preview URLs or publish projects.'
          : 'A preview provider is named, but no verified isolated preview runtime is configured. No URL is issued.',
      url: null,
    });
  }

  create(): Promise<PreviewRecord> {
    return Promise.reject(
      new NotImplementedError(
        'Preview creation is not available without a verified isolated preview runtime.',
      ),
    );
  }

  verify(): Promise<boolean> {
    return Promise.resolve(false);
  }

  destroy(): Promise<void> {
    return Promise.resolve();
  }
}
