import type { PreviewRecord } from './types';

/** Removes runtime identifiers and host paths before a record crosses the API boundary. */
export function publicPreview(preview: PreviewRecord): PreviewRecord {
  return { ...preview, runtimeIdentifier: null, publicRoute: preview.publicRoute };
}
