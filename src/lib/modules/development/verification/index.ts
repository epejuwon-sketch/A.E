import type { DevelopmentService } from '../workspace/service';
import type { ArtifactRecord, FileRecord, ProcessRecord, VerificationStatus } from '../types';

export interface VerificationCheck {
  id: string;
  status: 'passed' | 'failed' | 'unavailable';
  detail: string;
}

export interface VerificationResult {
  status: VerificationStatus;
  checks: VerificationCheck[];
  deliveryVerified: boolean;
}

export function verificationResult(checks: VerificationCheck[]): VerificationResult {
  if (checks.some((check) => check.status === 'failed')) {
    return { status: 'failed', checks, deliveryVerified: false };
  }
  if (checks.some((check) => check.status === 'unavailable')) {
    return { status: 'unavailable', checks, deliveryVerified: false };
  }
  return { status: 'passed', checks, deliveryVerified: true };
}

export async function verifyFile(
  service: DevelopmentService,
  ownerId: string,
  workspaceId: string,
  filePath: string,
  expectedHash?: string | null,
): Promise<VerificationResult> {
  const checks: VerificationCheck[] = [];
  try {
    const inspected = await service.inspectFile(ownerId, workspaceId, filePath);
    checks.push({
      id: 'file.exists',
      status: 'passed',
      detail: `File exists with ${inspected.file.sizeBytes} bytes.`,
    });
    checks.push({
      id: 'file.hash',
      status:
        expectedHash && inspected.file.contentHash !== expectedHash
          ? 'failed'
          : inspected.consistent
            ? 'passed'
            : 'failed',
      detail:
        expectedHash && inspected.file.contentHash !== expectedHash
          ? 'The resulting file hash does not match the operation result.'
          : inspected.consistent
            ? 'Stored content matches the recorded SHA-256 hash.'
            : 'The file on disk does not match the recorded hash.',
    });
  } catch {
    checks.push({ id: 'file.exists', status: 'failed', detail: 'The expected file is missing.' });
  }
  return verificationResult(checks);
}

export function verifyProcess(process: ProcessRecord): VerificationResult {
  const checks: VerificationCheck[] = [
    {
      id: 'process.terminal',
      status:
        process.status === 'completed' ||
        process.status === 'failed' ||
        process.status === 'timed_out' ||
        process.status === 'cancelled' ||
        process.status === 'interrupted'
          ? 'passed'
          : 'unavailable',
      detail: `Process state is ${process.status}.`,
    },
    {
      id: 'process.exit',
      status: process.exitCode === 0 ? 'passed' : 'failed',
      detail:
        process.exitCode === 0
          ? 'The process exited with code 0.'
          : `The process did not exit successfully (code ${process.exitCode ?? 'unknown'}).`,
    },
    {
      id: 'deliverable.verification',
      status: 'unavailable',
      detail:
        'A successful command is execution evidence, not proof that the requested deliverable is correct.',
    },
  ];
  const result = verificationResult(checks);
  return {
    ...result,
    status: result.status === 'passed' ? 'unavailable' : result.status,
    deliveryVerified: false,
  };
}

export async function verifyArtifact(
  service: DevelopmentService,
  ownerId: string,
  artifactId: string,
): Promise<{ artifact: ArtifactRecord; result: VerificationResult }> {
  const inspected = await service.inspectArtifact(ownerId, artifactId);
  const checks: VerificationCheck[] = [
    {
      id: 'artifact.integrity',
      status: inspected.integrity === 'verified' ? 'passed' : 'failed',
      detail:
        inspected.integrity === 'verified'
          ? 'Artifact hash matches the recorded content.'
          : `Artifact integrity is ${inspected.integrity}.`,
    },
  ];
  return { artifact: inspected.artifact, result: verificationResult(checks) };
}

export function verifyFileRecord(file: FileRecord): VerificationCheck[] {
  return [
    {
      id: 'file.recorded',
      status: file.contentHash ? 'passed' : 'failed',
      detail: file.contentHash ? 'A content hash is recorded.' : 'No content hash is recorded.',
    },
  ];
}
