import { ValidationError } from '@/lib/platform/errors';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const GOOGLE_ID = /^[A-Za-z0-9_-]{2,128}$/;
const CUSTOMER = /^\d{3,20}$/;
const PLACE = /^[A-Za-z0-9_-]{5,400}$/;

export function isoDate(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DATE.test(value.trim())) {
    throw new ValidationError(`${field} must be an ISO date (YYYY-MM-DD).`);
  }
  const date = new Date(`${value.trim()}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value.trim()) {
    throw new ValidationError(`${field} is not a valid calendar date.`);
  }
  return value.trim();
}

export function dateRange(input: { startDate: unknown; endDate: unknown; maxDays?: number }): {
  startDate: string;
  endDate: string;
} {
  const startDate = isoDate(input.startDate, 'startDate');
  const endDate = isoDate(input.endDate, 'endDate');
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000;
  if (days < 0) throw new ValidationError('endDate must not precede startDate.');
  if (days > (input.maxDays ?? 400)) {
    throw new ValidationError(`The reporting period cannot exceed ${input.maxDays ?? 400} days.`);
  }
  return { startDate, endDate };
}

export function googleId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !GOOGLE_ID.test(value.trim())) {
    throw new ValidationError(`${field} must be a valid Google identifier.`);
  }
  return value.trim();
}

export function customerId(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('customerId is required.');
  const normalized = value.trim().replaceAll('-', '');
  if (!CUSTOMER.test(normalized)) {
    throw new ValidationError('customerId must contain 3 to 20 digits.');
  }
  return normalized;
}

export function propertyId(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{3,20}$/.test(value.trim())) {
    throw new ValidationError('propertyId must be a numeric GA4 property id.');
  }
  return value.trim();
}

export function siteUrl(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('siteUrl is required.');
  const site = value.trim();
  if (site.length > 500) throw new ValidationError('siteUrl is too long.');
  if (site.startsWith('sc-domain:')) {
    const domain = site.slice('sc-domain:'.length);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
      throw new ValidationError('siteUrl has an invalid domain property.');
    }
    return site;
  }
  let parsed: URL;
  try {
    parsed = new URL(site);
  } catch {
    throw new ValidationError('siteUrl must be an absolute URL or sc-domain property.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ValidationError('siteUrl must use http or https.');
  }
  return parsed.toString();
}

export function httpUrl(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new ValidationError(`${field} is required.`);
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new ValidationError(`${field} must be an absolute URL.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.toString().length > 2_000) {
    throw new ValidationError(`${field} must be a bounded http or https URL.`);
  }
  return parsed.toString();
}

export function placeId(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('placeId is required.');
  const normalized = value.trim().replace(/^places\//, '');
  if (!PLACE.test(normalized)) throw new ValidationError('placeId is invalid.');
  return normalized;
}

export function coordinate(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ValidationError(`${field} must be between ${min} and ${max}.`);
  }
  return value;
}

export function identifiers(value: unknown, field: string, max = 10): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) {
    throw new ValidationError(`${field} must contain 1 to ${max} entries.`);
  }
  const entries = value.map((entry) => {
    if (typeof entry !== 'string' || !IDENTIFIER.test(entry.trim())) {
      throw new ValidationError(`${field} contains an invalid API name.`);
    }
    return entry.trim();
  });
  return [...new Set(entries)];
}

export function gaql(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('query is required.');
  const query = value.trim().replace(/\s+/g, ' ');
  if (query.length < 10 || query.length > 2_000) {
    throw new ValidationError('The GAQL query must be between 10 and 2000 characters.');
  }
  if (
    !/^SELECT\s/i.test(query) ||
    query.includes(';') ||
    /--|\/\*|\*\//.test(query) ||
    /\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)\b/i.test(query)
  ) {
    throw new ValidationError('Only one bounded read-only GAQL SELECT query is accepted.');
  }
  const from = query.match(/\bFROM\s+([a-z_]+)/i)?.[1]?.toLowerCase();
  const allowed = new Set([
    'campaign',
    'campaign_budget',
    'ad_group',
    'ad_group_ad',
    'keyword_view',
    'search_term_view',
    'customer',
    'customer_client',
  ]);
  if (!from || !allowed.has(from)) {
    throw new ValidationError('The GAQL resource is not in the read allowlist.');
  }
  return query;
}

export function micros(value: unknown, field: string): string {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ValidationError(`${field} must be an integer micros value.`);
  }
  const text = String(value);
  if (!/^\d{1,15}$/.test(text)) {
    throw new ValidationError(`${field} must be a non-negative integer micros value.`);
  }
  return text;
}
