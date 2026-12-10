import type { IntegrationEntry } from './types';

export const integrationCatalog: readonly IntegrationEntry[] = [
  {
    id: 'google-drive',
    name: 'Google Drive',
    category: 'workspace',
    description: 'Connect Drive with least-privilege file access and index small text documents.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'OAuth, encrypted tokens, verification and metadata sync are implemented. Binary and Google-native content indexing is not yet available.',
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    category: 'workspace',
    description: 'Schedule, inspect and reason about your calendar.',
    status: 'planned',
    auth: 'oauth2',
    availabilityNote: 'OAuth connection arrives in a later prompt.',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'communication',
    description:
      'Read-only email account discovery, with broader mail operations available separately.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'Read-only Gmail discovery is available in Discovered accounts after Google OAuth is configured and the owner authorises an account. Discovery does not grant access to any discovered service.',
  },
  {
    id: 'web-research',
    name: 'Web research',
    category: 'research',
    description: 'Retrieve and synthesise current information from the web.',
    status: 'unconfigured',
    auth: 'api_key',
    availabilityNote:
      'Internal research is available. External retrieval requires A_E_SEARCH_PROVIDER=tavily and a verified Tavily key.',
  },
  {
    id: 'image-generation',
    name: 'Image generation',
    category: 'creation',
    description: 'Generate and refine images from conversation.',
    status: 'planned',
    auth: 'api_key',
    availabilityNote: 'Image pipeline arrives in a later prompt.',
  },
  {
    id: 'voice',
    name: 'Voice',
    category: 'communication',
    description: 'Capture microphone audio and transcribe it with the verified provider.',
    status: 'unconfigured',
    auth: 'none',
    availabilityNote:
      'Microphone transcription requires verified Gemini. Spoken replies are not implemented.',
  },
  {
    id: 'code-execution',
    name: 'Code execution',
    category: 'development',
    description: 'Run and test code in an isolated execution environment.',
    status: 'unconfigured',
    auth: 'none',
    availabilityNote:
      'Requires an available Docker runtime. Commands are allowlisted and never run on the host.',
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'development',
    description: 'Inspect repositories, issues and pull requests.',
    status: 'planned',
    auth: 'oauth2',
    availabilityNote: 'Connection arrives in a later prompt.',
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'workspace',
    description: 'Read and update pages and databases you authorise.',
    status: 'planned',
    auth: 'oauth2',
    availabilityNote: 'Connection arrives in a later prompt.',
  },
  {
    id: 'slack',
    name: 'Slack',
    category: 'communication',
    description: 'Summarise channels and send messages you approve.',
    status: 'planned',
    auth: 'oauth2',
    availabilityNote: 'Connection arrives in a later prompt.',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'digital',
    description: 'Read channel, video, playlist and comment evidence with approved Studio actions.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'Reads and reports are implemented. Metadata, playlist and comment mutations require exact owner approval. Upload and publishing are not implemented.',
  },
  {
    id: 'google-analytics',
    name: 'Google Analytics 4',
    category: 'digital',
    description: 'Inspect GA4 accounts, properties, metadata, reports and realtime rows.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'Read-only reporting is implemented. A GA4 property and the Admin and Data APIs are required.',
  },
  {
    id: 'google-search-console',
    name: 'Google Search Console',
    category: 'digital',
    description: 'Read verified search performance, inspect URLs and manage sitemap entries.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'Reads are implemented. Sitemap submit and delete are approved mutations. Only verified properties are available.',
  },
  {
    id: 'google-ads',
    name: 'Google Ads',
    category: 'digital',
    description:
      'Read campaign performance and apply approved campaign, budget and keyword changes.',
    status: 'unconfigured',
    auth: 'oauth2',
    availabilityNote:
      'Requires OAuth project access and an explicit API version; the developer token is optional. Campaign, budget and keyword changes are financially consequential and require exact approval.',
  },
  {
    id: 'google-maps',
    name: 'Google Maps Platform',
    category: 'digital',
    description: 'Search places, inspect details, geocode addresses and estimate routes.',
    status: 'unconfigured',
    auth: 'api_key',
    availabilityNote:
      'Requires a server-only Maps key with billing and the Places, Geocoding and Routes APIs enabled. Provider usage may incur charges.',
  },
  {
    id: 'caravan',
    name: 'CARAVAN',
    category: 'administration',
    description: 'Funding operations, reached only through CARAVAN’s authorised API.',
    status: 'unconfigured',
    auth: 'api_key',
    availabilityNote:
      'Requires CARAVAN_API_BASE_URL and CARAVAN_API_TOKEN. A E never touches CARAVAN’s database.',
  },
];

export function integrationsByCategory(): Map<string, IntegrationEntry[]> {
  const grouped = new Map<string, IntegrationEntry[]>();
  for (const entry of integrationCatalog) {
    const bucket = grouped.get(entry.category) ?? [];
    bucket.push(entry);
    grouped.set(entry.category, bucket);
  }
  return grouped;
}
