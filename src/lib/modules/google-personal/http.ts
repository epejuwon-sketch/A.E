import {
  readGoogleError,
  type WorkspaceRequest,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

export async function requestGoogleEmpty(
  transport: WorkspaceTransport,
  input: WorkspaceRequest,
  serviceId: string,
): Promise<void> {
  const response = await transport.request(input);
  if (!response.ok) throw await readGoogleError(response, serviceId);
}
