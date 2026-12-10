import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import { requestGoogleEmpty } from '../http';
import type {
  ContactInput,
  ContactPerson,
  ContactSearchResult,
  ContactUpdateInput,
} from '../types';

const BASE = 'https://people.googleapis.com/v1';
const READ_FIELDS = 'names,emailAddresses,phoneNumbers,organizations';
const WRITE_FIELDS = 'names,emailAddresses,phoneNumbers,organizations';

interface ApiPerson {
  resourceName: string;
  etag?: string;
  names?: {
    displayName?: string;
    givenName?: string;
    familyName?: string;
    metadata?: { primary?: boolean };
  }[];
  emailAddresses?: { value?: string; type?: string }[];
  phoneNumbers?: { value?: string; type?: string }[];
  organizations?: { name?: string; title?: string; department?: string }[];
}

function personFromApi(person: ApiPerson): ContactPerson {
  const name = person.names?.find((entry) => entry.metadata?.primary) ?? person.names?.[0] ?? {};
  return {
    resourceName: person.resourceName,
    etag: person.etag ?? null,
    displayName: name.displayName ?? null,
    givenName: name.givenName ?? null,
    familyName: name.familyName ?? null,
    emails: (person.emailAddresses ?? [])
      .filter((entry) => entry.value)
      .map((entry) => ({ value: entry.value!, type: entry.type ?? null })),
    phones: (person.phoneNumbers ?? [])
      .filter((entry) => entry.value)
      .map((entry) => ({ value: entry.value!, type: entry.type ?? null })),
    organizations: (person.organizations ?? []).map((entry) => ({
      name: entry.name ?? null,
      title: entry.title ?? null,
      department: entry.department ?? null,
    })),
    metadata: {},
  };
}

function contactBody(input: ContactInput): Record<string, unknown> {
  const displayName =
    input.displayName ?? [input.givenName, input.familyName].filter(Boolean).join(' ').trim();
  return {
    ...(displayName
      ? {
          names: [
            {
              displayName,
              ...(input.givenName ? { givenName: input.givenName } : {}),
              ...(input.familyName ? { familyName: input.familyName } : {}),
            },
          ],
        }
      : {}),
    ...(input.emails?.length
      ? {
          emailAddresses: input.emails.map((email) => ({
            value: email.value,
            ...(email.type ? { type: email.type } : {}),
          })),
        }
      : {}),
    ...(input.phones?.length
      ? {
          phoneNumbers: input.phones.map((phone) => ({
            value: phone.value,
            ...(phone.type ? { type: phone.type } : {}),
          })),
        }
      : {}),
    ...(input.organizations?.length
      ? {
          organizations: input.organizations.map((org) => ({
            ...(org.name ? { name: org.name } : {}),
            ...(org.title ? { title: org.title } : {}),
            ...(org.department ? { department: org.department } : {}),
          })),
        }
      : {}),
  };
}

export interface ContactSearchInput {
  query?: string;
  maxResults?: number;
  pageToken?: string;
}

export interface ContactAdapter {
  search(token: string, input: ContactSearchInput): Promise<ContactSearchResult>;
  getContact(token: string, resourceName: string): Promise<ContactPerson>;
  createContact(token: string, input: ContactInput): Promise<ContactPerson>;
  updateContact(token: string, input: ContactUpdateInput): Promise<ContactPerson>;
  deleteContact(token: string, resourceName: string): Promise<void>;
}

export function createContactAdapter(transport: WorkspaceTransport): ContactAdapter {
  return {
    async search(token, input) {
      const pageSize = String(Math.min(input.maxResults ?? 25, 100));
      if (input.query?.trim()) {
        const searchParams = new URLSearchParams({
          query: input.query.trim(),
          readMask: READ_FIELDS,
          pageSize,
        });
        if (input.pageToken) searchParams.set('pageToken', input.pageToken);
        const result = await requestGoogleJson<{ results?: { person?: ApiPerson }[] }>(
          transport,
          {
            method: 'GET',
            url: `${BASE}/people:searchContacts?${searchParams.toString()}`,
            accessToken: token,
          },
          'google-contacts',
        );
        return {
          contacts: (result.results ?? [])
            .map((entry) => entry.person)
            .filter((person): person is ApiPerson => Boolean(person))
            .map(personFromApi),
          nextPageToken: null,
          totalPeople: null,
        };
      }
      const params = new URLSearchParams({
        personFields: READ_FIELDS,
        pageSize,
        sortOrder: 'LAST_MODIFIED_DESCENDING',
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        connections?: ApiPerson[];
        totalPeople?: number;
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/people/me/connections?${params.toString()}`,
          accessToken: token,
        },
        'google-contacts',
      );
      return {
        contacts: (result.connections ?? []).map(personFromApi),
        nextPageToken: result.nextPageToken ?? null,
        totalPeople: result.totalPeople ?? null,
      };
    },

    async getContact(token, resourceName) {
      const result = await requestGoogleJson<ApiPerson>(
        transport,
        {
          method: 'GET',
          url: `${BASE}/${encodeURIComponent(resourceName)}?personFields=${READ_FIELDS}`,
          accessToken: token,
        },
        'google-contacts',
      );
      return personFromApi(result);
    },

    async createContact(token, input) {
      const result = await requestGoogleJson<ApiPerson>(
        transport,
        {
          method: 'POST',
          url: `${BASE}/people:createContact?personFields=${READ_FIELDS}`,
          accessToken: token,
          ...googleJsonBody(contactBody(input)),
        },
        'google-contacts',
      );
      return personFromApi(result);
    },

    async updateContact(token, input) {
      if (!input.resourceName) throw new Error('A contact resource name is required.');
      const body = {
        ...(input.etag ? { etag: input.etag } : {}),
        ...contactBody(input),
      };
      const result = await requestGoogleJson<ApiPerson>(
        transport,
        {
          method: 'PATCH',
          url: `${BASE}/${encodeURIComponent(input.resourceName)}:updateContact?updatePersonFields=${WRITE_FIELDS}&personFields=${READ_FIELDS}`,
          accessToken: token,
          ...googleJsonBody(body),
        },
        'google-contacts',
      );
      return personFromApi(result);
    },

    async deleteContact(token, resourceName) {
      await requestGoogleEmpty(
        transport,
        {
          method: 'DELETE',
          url: `${BASE}/${encodeURIComponent(resourceName)}:deleteContact`,
          accessToken: token,
        },
        'google-contacts',
      );
    },
  };
}
