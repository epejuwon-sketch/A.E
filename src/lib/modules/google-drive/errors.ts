import { DriveError } from './client';

export function toDrivePublicError(
  error: unknown,
): { status: number; body: { error: { code: string; message: string } } } | null {
  if (error instanceof DriveError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message } },
    };
  }
  return null;
}
