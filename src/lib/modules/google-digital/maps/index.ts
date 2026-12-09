import { WorkspaceError } from '@/lib/modules/google-workspace/errors';

import { queryString, requestDigitalJson, type DigitalTransport } from '../http';
import type { MapsPlace, MapsRoute } from '../types';

const PLACES = 'https://places.googleapis.com/v1';
const GEOCODE = 'https://geocode.googleapis.com/v4/geocode/address';
const ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes';

const PLACE_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.types',
  'places.businessStatus',
  'places.websiteUri',
  'places.nationalPhoneNumber',
  'places.currentOpeningHours.openNow',
  'places.googleMapsUri',
  'places.photos.name',
  'places.photos.widthPx',
  'places.photos.heightPx',
].join(',');

interface PlacesResponse {
  places?: {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    rating?: number;
    userRatingCount?: number;
    types?: string[];
    businessStatus?: string;
    websiteUri?: string;
    nationalPhoneNumber?: string;
    currentOpeningHours?: { openNow?: boolean };
    googleMapsUri?: string;
    photos?: { name?: string; widthPx?: number; heightPx?: number }[];
  }[];
}

type PlaceResponse = NonNullable<PlacesResponse['places']>[number];

interface GeocodeResponse {
  results?: {
    placeId?: string;
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    types?: string[];
  }[];
}

interface RoutesResponse {
  routes?: {
    distanceMeters?: number;
    duration?: string;
    polyline?: { encodedPolyline?: string };
  }[];
}

function mapPlace(value: PlaceResponse): MapsPlace {
  if (!value.id) {
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: 'Maps returned a place without an id.',
      providerCode: 'invalid_provider_response',
      serviceId: 'google-maps',
    });
  }
  return {
    placeId: value.id,
    displayName: value.displayName?.text ?? null,
    formattedAddress: value.formattedAddress ?? null,
    latitude: value.location?.latitude ?? null,
    longitude: value.location?.longitude ?? null,
    rating: value.rating ?? null,
    userRatingCount: value.userRatingCount ?? null,
    types: value.types ?? [],
    businessStatus: value.businessStatus ?? null,
    websiteUri: value.websiteUri ?? null,
    nationalPhoneNumber: value.nationalPhoneNumber ?? null,
    openNow: value.currentOpeningHours?.openNow ?? null,
    googleMapsUri: value.googleMapsUri ?? null,
    photos: (value.photos ?? []).map((photo) => ({
      name: photo.name ?? '',
      widthPx: photo.widthPx ?? null,
      heightPx: photo.heightPx ?? null,
    })),
    observedAt: new Date().toISOString(),
  };
}

export interface MapsAdapter {
  searchText(
    key: string,
    input: {
      query: string;
      maxResultCount: number;
      languageCode?: string;
      regionCode?: string;
      latitude?: number;
      longitude?: number;
      radiusMeters?: number;
    },
  ): Promise<MapsPlace[]>;
  details(key: string, input: { placeId: string; languageCode?: string }): Promise<MapsPlace>;
  geocode(key: string, address: string): Promise<MapsPlace[]>;
  route(
    key: string,
    input: {
      origin: { latitude: number; longitude: number };
      destination: { latitude: number; longitude: number };
      travelMode: 'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT' | 'TWO_WHEELER';
      alternatives?: boolean;
    },
  ): Promise<MapsRoute[]>;
}

export function createMapsAdapter(transport: DigitalTransport): MapsAdapter {
  async function searchText(
    key: string,
    input: {
      query: string;
      maxResultCount: number;
      languageCode?: string;
      regionCode?: string;
      latitude?: number;
      longitude?: number;
      radiusMeters?: number;
    },
  ) {
    const body = {
      textQuery: input.query,
      maxResultCount: Math.min(20, Math.max(1, input.maxResultCount)),
      ...(input.languageCode ? { languageCode: input.languageCode } : {}),
      ...(input.regionCode ? { regionCode: input.regionCode } : {}),
      ...(input.latitude !== undefined && input.longitude !== undefined
        ? {
            locationBias: {
              circle: {
                center: { latitude: input.latitude, longitude: input.longitude },
                radius: Math.min(50_000, Math.max(1, input.radiusMeters ?? 5_000)),
              },
            },
          }
        : {}),
    };
    const response = await requestDigitalJson<PlacesResponse>(
      transport,
      {
        method: 'POST',
        url: `${PLACES}/places:searchText`,
        headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': PLACE_FIELDS },
        body: JSON.stringify(body),
      },
      'google-maps',
    );
    return (response.places ?? []).map(mapPlace);
  }

  async function details(key: string, input: { placeId: string; languageCode?: string }) {
    const response = await requestDigitalJson<PlaceResponse>(
      transport,
      {
        method: 'GET',
        url: `${PLACES}/places/${encodeURIComponent(input.placeId)}?${queryString({
          languageCode: input.languageCode,
        })}`,
        headers: {
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': PLACE_FIELDS.replaceAll('places.', ''),
        },
      },
      'google-maps',
    );
    return mapPlace(response);
  }

  async function geocode(key: string, address: string) {
    const response = await requestDigitalJson<GeocodeResponse>(
      transport,
      {
        method: 'GET',
        url: `${GEOCODE}/${encodeURIComponent(address)}`,
        headers: {
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask':
            'results.placeId,results.formattedAddress,results.location,results.types',
        },
      },
      'google-maps',
    );
    return (response.results ?? []).map((result) => ({
      placeId: result.placeId ?? '',
      displayName: result.formattedAddress ?? null,
      formattedAddress: result.formattedAddress ?? null,
      latitude: result.location?.latitude ?? null,
      longitude: result.location?.longitude ?? null,
      rating: null,
      userRatingCount: null,
      types: result.types ?? [],
      businessStatus: null,
      websiteUri: null,
      nationalPhoneNumber: null,
      openNow: null,
      googleMapsUri: null,
      photos: [],
      observedAt: new Date().toISOString(),
    }));
  }

  async function route(
    key: string,
    input: {
      origin: { latitude: number; longitude: number };
      destination: { latitude: number; longitude: number };
      travelMode: 'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT' | 'TWO_WHEELER';
      alternatives?: boolean;
    },
  ) {
    const response = await requestDigitalJson<RoutesResponse>(
      transport,
      {
        method: 'POST',
        url: ROUTES,
        headers: {
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask':
            'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify({
          origin: { location: { latLng: input.origin } },
          destination: { location: { latLng: input.destination } },
          travelMode: input.travelMode,
          computeAlternativeRoutes: input.alternatives === true,
        }),
      },
      'google-maps',
    );
    return (response.routes ?? []).map((value) => {
      const duration = value.duration?.match(/^(\d+(?:\.\d+)?)s$/)?.[1];
      return {
        origin: `${input.origin.latitude},${input.origin.longitude}`,
        destination: `${input.destination.latitude},${input.destination.longitude}`,
        travelMode: input.travelMode,
        distanceMeters: value.distanceMeters ?? null,
        durationSeconds: duration ? Number(duration) : null,
        encodedPolyline: value.polyline?.encodedPolyline ?? null,
        providerEstimate: true as const,
        observedAt: new Date().toISOString(),
        limitations: [
          'Duration and distance are provider estimates and may change with traffic and conditions.',
        ],
      };
    });
  }

  return { searchText, details, geocode, route };
}
