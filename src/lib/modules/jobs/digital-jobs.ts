import { z } from 'zod';

import { DIGITAL_OPERATIONS } from '@/lib/modules/google-digital';

import type { RegisteredJobType } from './types';

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);
const pageToken = z.string().trim().min(1).max(1_000).optional();
const pageSize = z.number().int().min(1).max(200).optional();
const dateRange = {
  startDate: isoDate,
  endDate: isoDate,
};
const site = z.string().trim().min(3).max(500);
const property = z
  .string()
  .trim()
  .regex(/^\d{3,20}$/);
const customer = z
  .string()
  .trim()
  .regex(/^[\d-]{3,20}$/);
const googleId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{2,128}$/);
const coordinate = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const schemas: Record<string, z.ZodType<Record<string, unknown>>> = {
  'google.youtube.channels.list': z.object({
    channelId: googleId.optional(),
    pageToken,
    maxResults: z.number().int().min(1).max(50).optional(),
  }),
  'google.youtube.videos.list': z.object({
    channelId: googleId.optional(),
    videoIds: z.array(googleId).min(1).max(50).optional(),
    pageToken,
    maxResults: z.number().int().min(1).max(50).optional(),
  }),
  'google.youtube.playlists.list': z.object({
    playlistId: googleId.optional(),
    pageToken,
    maxResults: z.number().int().min(1).max(50).optional(),
  }),
  'google.youtube.comments.list': z.object({
    videoId: googleId,
    pageToken,
    maxResults: z.number().int().min(1).max(100).optional(),
  }),
  'google.youtube.analytics.report': z.object({
    channelId: googleId.optional(),
    ...dateRange,
    metrics: z.array(z.string().trim().min(1).max(80)).min(1).max(10).optional(),
    dimensions: z.array(z.string().trim().min(1).max(80)).min(1).max(5).optional(),
    sort: z.array(z.string().trim().min(1).max(100)).max(5).optional(),
    maxResults: z.number().int().min(1).max(200).optional(),
  }),
  'google.youtube.metadata.update': z
    .object({
      videoId: googleId,
      title: z.string().trim().min(1).max(100).optional(),
      description: z.string().max(5_000).optional(),
      tags: z.array(z.string().max(100)).max(30).optional(),
    })
    .refine(
      (value) =>
        value.title !== undefined || value.description !== undefined || value.tags !== undefined,
      { message: 'A title, description or tags change is required.' },
    ),
  'google.youtube.playlist.items.update': z
    .object({
      action: z.enum(['add', 'remove']),
      playlistId: googleId,
      videoId: googleId,
      playlistItemId: googleId.optional(),
    })
    .refine((value) => value.action !== 'remove' || Boolean(value.playlistItemId), {
      message: 'playlistItemId is required when removing an item.',
    }),
  'google.youtube.comments.moderate': z.object({
    commentId: googleId,
    moderationStatus: z.enum(['published', 'heldForReview', 'rejected']),
  }),
  'google.analytics.accounts.list': z.object({ pageToken, pageSize }),
  'google.analytics.properties.list': z.object({ pageToken, pageSize }),
  'google.analytics.metadata': z.object({ propertyId: property }),
  'google.analytics.report': z.object({
    propertyId: property,
    ...dateRange,
    dimensions: z.array(z.string().trim().min(1).max(80)).min(1).max(8).optional(),
    metrics: z.array(z.string().trim().min(1).max(80)).min(1).max(10).optional(),
    limit: z.number().int().min(1).max(1_000).optional(),
    offset: z.number().int().min(0).max(100_000).optional(),
    orderByMetric: z.string().trim().min(1).max(80).optional(),
  }),
  'google.analytics.realtime': z.object({
    propertyId: property,
    dimensions: z.array(z.string().trim().min(1).max(80)).min(1).max(5).optional(),
    metrics: z.array(z.string().trim().min(1).max(80)).min(1).max(5).optional(),
    limit: z.number().int().min(1).max(1_000).optional(),
  }),
  'google.search_console.properties.list': z.object({}),
  'google.search_console.performance.query': z.object({
    siteUrl: site,
    ...dateRange,
    dimensions: z.array(z.string().trim().min(1).max(80)).min(1).max(5).optional(),
    rowLimit: z.number().int().min(1).max(1_000).optional(),
    startRow: z.number().int().min(0).max(100_000).optional(),
    searchType: z.enum(['web', 'image', 'video', 'news', 'discover', 'googleNews']).optional(),
  }),
  'google.search_console.url.inspect': z.object({
    siteUrl: site,
    inspectionUrl: z.string().trim().url().max(2_000),
  }),
  'google.search_console.sitemap.inspect': z.object({ siteUrl: site }),
  'google.search_console.sitemap.submit': z.object({
    siteUrl: site,
    feedpath: z.string().trim().url().max(2_000),
  }),
  'google.search_console.sitemap.delete': z.object({
    siteUrl: site,
    feedpath: z.string().trim().url().max(2_000),
  }),
  'google.ads.customers.list': z.object({}),
  'google.ads.campaigns.list': z.object({ customerId: customer, ...dateRange }),
  'google.ads.performance.report': z.object({ customerId: customer, ...dateRange }),
  'google.ads.campaign.update': z
    .object({
      customerId: customer,
      campaignId: z
        .string()
        .trim()
        .regex(/^\d{1,30}$/),
      status: z.enum(['ENABLED', 'PAUSED']).optional(),
      name: z.string().trim().min(1).max(128).optional(),
    })
    .refine((value) => Boolean(value.status || value.name), {
      message: 'A status or name change is required.',
    }),
  'google.ads.budget.update': z.object({
    customerId: customer,
    budgetResourceName: z
      .string()
      .trim()
      .regex(/^customers\/\d+\/campaignBudgets\/\d+$/),
    amountMicros: z.union([z.string().regex(/^\d{1,15}$/), z.number().int().min(0)]),
  }),
  'google.ads.keyword.update': z.object({
    customerId: customer,
    keywordResourceName: z
      .string()
      .trim()
      .regex(/^customers\/\d+\/adGroupCriteria\/\d+$/),
    status: z.enum(['ENABLED', 'PAUSED']),
  }),
  'google.maps.places.search': z
    .object({
      query: z.string().trim().min(2).max(200),
      maxResultCount: z.number().int().min(1).max(20).optional(),
      languageCode: z.string().trim().min(2).max(10).optional(),
      regionCode: z.string().trim().min(2).max(10).optional(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      radiusMeters: z.number().int().min(1).max(50_000).optional(),
    })
    .refine(
      (value) =>
        (value.latitude === undefined && value.longitude === undefined) ||
        (value.latitude !== undefined && value.longitude !== undefined),
      { message: 'latitude and longitude must be supplied together.' },
    ),
  'google.maps.places.details': z.object({
    placeId: z.string().trim().min(5).max(400),
    languageCode: z.string().trim().min(2).max(10).optional(),
  }),
  'google.maps.geocode': z.object({
    address: z.string().trim().min(3).max(300),
  }),
  'google.maps.routes.compute': z.object({
    origin: coordinate,
    destination: coordinate,
    travelMode: z.enum(['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT', 'TWO_WHEELER']),
    alternatives: z.boolean().optional(),
  }),
  'google.digital.website.report': z.object({
    propertyId: property,
    siteUrl: site,
    ...dateRange,
    dimensions: z.array(z.string().trim().min(1).max(80)).min(1).max(8).optional(),
    index: z.boolean().optional(),
  }),
  'google.digital.marketing.report': z.object({
    customerId: customer,
    propertyId: property,
    ...dateRange,
    index: z.boolean().optional(),
  }),
  'google.digital.youtube.report': z.object({
    channelId: googleId.optional(),
    ...dateRange,
    index: z.boolean().optional(),
  }),
};

function define(operation: string): RegisteredJobType {
  const summary = DIGITAL_OPERATIONS.find((entry) => entry.operation === operation);
  if (!summary) throw new Error(`Missing Google digital operation summary: ${operation}`);
  const payloadSchema = schemas[operation];
  if (!payloadSchema) throw new Error(`Missing Google digital operation schema: ${operation}`);
  return {
    id: operation,
    name: operation.replace(
      /^google\.(digital|youtube|analytics|search_console|ads|maps)\./,
      'Google digital ',
    ),
    description: summary.description,
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: summary.approvalRequired ? 'required' : 'none',
    requiredPermissions: [`${operation}.execute`],
    defaultTimeoutMs: summary.mutating ? 180_000 : 90_000,
    defaultMaxRetries: summary.mutating || summary.financial ? 0 : 1,
    notifyOnComplete: summary.mutating || operation.startsWith('google.digital.'),
    capabilityIds: [operation],
    payloadSchema,
  };
}

export const DIGITAL_JOB_TYPES: readonly RegisteredJobType[] = DIGITAL_OPERATIONS.map((entry) =>
  define(entry.operation),
);
