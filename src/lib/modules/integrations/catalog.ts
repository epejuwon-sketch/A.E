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
    description: 'Search and draft mail with explicit confirmation before sending.',
    status: 'planned',
    auth: 'oauth2',
    availabilityNote: 'OAuth connection arrives in a later prompt.',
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
