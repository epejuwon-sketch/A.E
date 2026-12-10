import { ValidationError } from '@/lib/platform/errors';

const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const REGION = /^[a-z]+(?:-[a-z]+)+[0-9]$/;
const BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

export function projectId(value: unknown, field = 'projectId'): string {
  if (typeof value !== 'string' || !PROJECT_ID.test(value.trim())) {
    throw new ValidationError(`${field} must be a valid Google Cloud project id.`);
  }
  return value.trim();
}

export function region(value: unknown, field = 'region'): string {
  if (typeof value !== 'string' || !REGION.test(value.trim()) || value.length > 40) {
    throw new ValidationError(`${field} must be a valid Google Cloud region.`);
  }
  return value.trim();
}

export function bucketName(value: unknown, field = 'bucket'): string {
  if (typeof value !== 'string' || !BUCKET.test(value.trim())) {
    throw new ValidationError(`${field} must be a valid Cloud Storage bucket name.`);
  }
  return value.trim();
}

export function objectName(value: unknown, field = 'objectName'): string {
  if (typeof value !== 'string') throw new ValidationError(`${field} is required.`);
  const name = value.trim();
  if (!name || name.length > 1_024 || name.startsWith('/') || name.includes('\\')) {
    throw new ValidationError(`${field} must be a safe object name.`);
  }
  if (name.split('/').some((part) => part === '..' || part === '.')) {
    throw new ValidationError(`${field} must not contain traversal segments.`);
  }
  return name;
}

export function resourceName(value: unknown, field = 'name'): string {
  if (typeof value !== 'string') throw new ValidationError(`${field} is required.`);
  const name = value.trim();
  if (!name || name.length > 500 || name.includes('..') || /[\r\n]/.test(name)) {
    throw new ValidationError(`${field} is invalid.`);
  }
  return name;
}

export function firestoreDocumentPath(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('documentPath is required.');
  const path = value.trim();
  const segments = path.split('/');
  if (
    !path ||
    path.length > 1_500 ||
    Array.from(path).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    }) ||
    path.includes('?') ||
    path.includes('#') ||
    segments.length < 2 ||
    segments.length > 20 ||
    segments.length % 2 !== 0 ||
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.includes('*') ||
        segment.includes('{') ||
        segment.includes('}'),
    )
  ) {
    throw new ValidationError(
      'documentPath must be an exact even-segment Firestore path such as users/abc.',
    );
  }
  return path;
}
