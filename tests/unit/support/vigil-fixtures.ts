import { getEnvStatus } from '@/lib/platform/env';
import type { VigilSources } from '@/lib/modules/vigil';

export function defaultSourceBundle(): VigilSources {
  return {
    generatedAt: '2026-12-08T12:00:00.000Z',
    env: getEnvStatus(),
    profile: null,
    activity: [],
    sessions: [],
    provider: null,
    google: null,
    drive: null,
    cloud: null,
    digital: null,
    workspace: null,
    personal: null,
    development: null,
    skillforge: null,
    skills: [],
    skillHistory: [],
    jobs: null,
    browser: null,
    research: null,
    caravan: null,
    dependencies: [],
  };
}
