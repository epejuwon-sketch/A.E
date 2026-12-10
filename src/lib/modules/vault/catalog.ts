import type { CredentialVariableDefinition, VaultProviderDefinition } from './types';

const tokenPattern = /^[A-Za-z0-9._~+/=-]+$/;

function variable(
  input: Omit<CredentialVariableDefinition, 'minLength' | 'maxLength'> & {
    minLength?: number;
    maxLength?: number;
  },
): CredentialVariableDefinition {
  return {
    minLength: input.minLength ?? 8,
    maxLength: input.maxLength ?? 8_192,
    ...input,
  };
}

export const CREDENTIAL_VARIABLES: readonly CredentialVariableDefinition[] = [
  variable({
    name: 'GEMINI_API_KEY',
    label: 'Gemini API key',
    providerId: 'gemini',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Server-only Google Gemini API key.',
    minLength: 16,
    maxLength: 512,
    pattern: tokenPattern,
    patternMessage: 'Use the API key exactly as issued; it must not contain whitespace.',
  }),
  variable({
    name: 'GEMINI_MODEL',
    label: 'Gemini text model',
    providerId: 'gemini',
    kind: 'text',
    required: false,
    secret: false,
    description: 'Optional text model override. Defaults to the application model.',
    minLength: 3,
    maxLength: 120,
    pattern: /^[A-Za-z0-9._-]+$/,
    patternMessage: 'Model ids may contain letters, numbers, dots, underscores and dashes.',
  }),
  variable({
    name: 'GEMINI_IMAGE_MODEL',
    label: 'Gemini image model',
    providerId: 'gemini',
    kind: 'text',
    required: false,
    secret: false,
    description:
      'Optional image generation model. Image output still requires a verified provider.',
    minLength: 3,
    maxLength: 120,
    pattern: /^[A-Za-z0-9._-]+$/,
    patternMessage: 'Model ids may contain letters, numbers, dots, underscores and dashes.',
  }),
  variable({
    name: 'GEMINI_IMAGE_EDIT_MODEL',
    label: 'Gemini image edit model',
    providerId: 'gemini',
    kind: 'text',
    required: false,
    secret: false,
    description: 'Optional edit-capable image model. Unset keeps image editing unavailable.',
    minLength: 3,
    maxLength: 120,
    pattern: /^[A-Za-z0-9._-]+$/,
    patternMessage: 'Model ids may contain letters, numbers, dots, underscores and dashes.',
  }),
  variable({
    name: 'GEMINI_TTS_MODEL',
    label: 'Gemini speech model',
    providerId: 'gemini',
    kind: 'text',
    required: false,
    secret: false,
    description: 'Optional server speech model. Unset keeps server narration unavailable.',
    minLength: 3,
    maxLength: 120,
    pattern: /^[A-Za-z0-9._-]+$/,
    patternMessage: 'Model ids may contain letters, numbers, dots, underscores and dashes.',
  }),
  variable({
    name: 'GOOGLE_OAUTH_CLIENT_ID',
    label: 'Google OAuth client ID',
    providerId: 'google-oauth',
    kind: 'identifier',
    required: true,
    secret: false,
    description: 'Web application OAuth client ID from Google Cloud.',
    minLength: 10,
    maxLength: 500,
    pattern: /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/,
    patternMessage: 'Google web client IDs end with .apps.googleusercontent.com.',
  }),
  variable({
    name: 'GOOGLE_OAUTH_CLIENT_SECRET',
    label: 'Google OAuth client secret',
    providerId: 'google-oauth',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Web application OAuth client secret from Google Cloud.',
    minLength: 8,
    maxLength: 500,
    pattern: tokenPattern,
    patternMessage: 'The client secret must not contain whitespace.',
  }),
  variable({
    name: 'GOOGLE_OAUTH_REDIRECT_URI',
    label: 'Google OAuth redirect URI',
    providerId: 'google-oauth',
    kind: 'url',
    required: false,
    secret: false,
    description: 'Optional exact callback URI. Defaults to APP_URL plus the Google callback path.',
    minLength: 8,
    maxLength: 2_000,
    pattern: /^https?:\/\/[^\s]+$/,
    patternMessage: 'Enter a complete HTTP or HTTPS redirect URI.',
  }),
  variable({
    name: 'TAVILY_API_KEY',
    label: 'Tavily API key',
    providerId: 'tavily',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Server-only Tavily search key. External search remains opt-in.',
    minLength: 8,
    maxLength: 512,
    pattern: tokenPattern,
    patternMessage: 'The Tavily key must not contain whitespace.',
  }),
  variable({
    name: 'GITHUB_CLIENT_ID',
    label: 'GitHub OAuth client ID',
    providerId: 'github-oauth',
    kind: 'identifier',
    required: true,
    secret: false,
    description: 'GitHub OAuth App client ID. This prompt validates the app only.',
    minLength: 8,
    maxLength: 200,
    pattern: /^[A-Za-z0-9._-]+$/,
    patternMessage: 'Use the client ID exactly as shown by GitHub.',
  }),
  variable({
    name: 'GITHUB_CLIENT_SECRET',
    label: 'GitHub OAuth client secret',
    providerId: 'github-oauth',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'GitHub OAuth App client secret. No GitHub data adapter is installed yet.',
    minLength: 8,
    maxLength: 500,
    pattern: tokenPattern,
    patternMessage: 'The GitHub client secret must not contain whitespace.',
  }),
  variable({
    name: 'CLOUDFLARE_API_TOKEN',
    label: 'Cloudflare API token',
    providerId: 'cloudflare',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Cloudflare API token with the minimum account permissions you intend to grant.',
    minLength: 8,
    maxLength: 512,
    pattern: tokenPattern,
    patternMessage: 'The Cloudflare token must not contain whitespace.',
  }),
  variable({
    name: 'GOOGLE_MAPS_API_KEY',
    label: 'Google Maps API key',
    providerId: 'google-maps',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Server-only Maps Platform key. Usage may incur Google charges.',
    minLength: 8,
    maxLength: 512,
    pattern: tokenPattern,
    patternMessage: 'The Maps key must not contain whitespace.',
  }),
  variable({
    name: 'CARAVAN_API_BASE_URL',
    label: 'CARAVAN API base URL',
    providerId: 'caravan',
    kind: 'url',
    required: true,
    secret: false,
    description: 'CARAVAN-owned API origin. A E never accesses CARAVAN storage directly.',
    minLength: 8,
    maxLength: 2_000,
    pattern: /^https?:\/\/[^\s]+$/,
    patternMessage: 'Enter the complete CARAVAN HTTP or HTTPS origin.',
  }),
  variable({
    name: 'CARAVAN_API_TOKEN',
    label: 'CARAVAN API token',
    providerId: 'caravan',
    kind: 'secret',
    required: true,
    secret: true,
    description: 'Bearer token for the authorised CARAVAN HTTP API.',
    minLength: 8,
    maxLength: 2_000,
    pattern: tokenPattern,
    patternMessage: 'The CARAVAN token must not contain whitespace.',
  }),
];

export const CREDENTIAL_VARIABLE_BY_NAME = new Map(
  CREDENTIAL_VARIABLES.map((entry) => [entry.name, entry]),
);

export const VAULT_PROVIDERS: readonly VaultProviderDefinition[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'intelligence',
    description:
      'The only configured intelligence provider. A live verification is required before generation.',
    adapterState: 'implemented',
    adapterNote:
      'Text, planning, research synthesis, multimodal input, image generation and studio assistance use the shared Gemini adapter.',
    validation: 'gemini',
    requiredCredentials: ['GEMINI_API_KEY'],
    optionalCredentials: [
      'GEMINI_MODEL',
      'GEMINI_IMAGE_MODEL',
      'GEMINI_IMAGE_EDIT_MODEL',
      'GEMINI_TTS_MODEL',
    ],
    capabilities: [
      'Assistant intelligence',
      'Planning and decomposition',
      'Research synthesis',
      'Game Studio assistance',
      '3D Studio assistance',
      'Creative and Video Studio drafts',
      'Image generation when the image model is configured',
      'Speech generation only when the speech model is configured',
    ],
    documentationUrl: 'https://ai.google.dev/gemini-api/docs',
  },
  {
    id: 'google-oauth',
    name: 'Google OAuth',
    category: 'workspace',
    description:
      'One Google OAuth application for Drive, Workspace, personal and digital services.',
    adapterState: 'implemented',
    adapterNote:
      'Configuring OAuth client credentials does not grant access to any Google account. The owner must still consent per service.',
    validation: 'google_oauth',
    requiredCredentials: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
    optionalCredentials: ['GOOGLE_OAUTH_REDIRECT_URI'],
    capabilities: [
      'Google Drive metadata',
      'Google Workspace documents',
      'Gmail, Calendar, Tasks and Contacts',
      'YouTube, Analytics, Search Console and Ads',
    ],
    documentationUrl: 'https://developers.google.com/identity/protocols/oauth2',
  },
  {
    id: 'tavily',
    name: 'Tavily Search',
    category: 'research',
    description: 'External research retrieval. External search remains opt-in.',
    adapterState: 'implemented',
    adapterNote:
      'The key is used only by the research search adapter. A_E_SEARCH_PROVIDER must select tavily in the server environment.',
    validation: 'tavily',
    requiredCredentials: ['TAVILY_API_KEY'],
    optionalCredentials: [],
    capabilities: ['External web search leads', 'Research source discovery'],
    documentationUrl: 'https://docs.tavily.com/',
  },
  {
    id: 'google-maps',
    name: 'Google Maps Platform',
    category: 'digital',
    description: 'Places, geocoding and route evidence through the server-only Maps adapter.',
    adapterState: 'implemented',
    adapterNote: 'Provider usage may incur charges. The key is sent in a header, never a URL.',
    validation: 'google_maps',
    requiredCredentials: ['GOOGLE_MAPS_API_KEY'],
    optionalCredentials: [],
    capabilities: ['Places search', 'Geocoding', 'Route estimates'],
    documentationUrl: 'https://developers.google.com/maps/documentation',
  },
  {
    id: 'github-oauth',
    name: 'GitHub OAuth App',
    category: 'development',
    description: 'Credential verification for a GitHub OAuth App.',
    adapterState: 'credential_only',
    adapterNote:
      'A E validates the OAuth app credentials. No GitHub repository, issue or pull-request adapter is installed, so no GitHub capability is activated.',
    validation: 'github_oauth',
    requiredCredentials: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    optionalCredentials: [],
    capabilities: [],
    documentationUrl: 'https://docs.github.com/en/apps/oauth-apps',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare API',
    category: 'development',
    description: 'Credential verification for a Cloudflare API token.',
    adapterState: 'credential_only',
    adapterNote:
      'A E validates the token with Cloudflare. No DNS, Workers or account-management adapter is installed, so no Cloudflare capability is activated.',
    validation: 'cloudflare',
    requiredCredentials: ['CLOUDFLARE_API_TOKEN'],
    optionalCredentials: [],
    capabilities: [],
    documentationUrl: 'https://developers.cloudflare.com/fundamentals/api/',
  },
  {
    id: 'caravan',
    name: 'CARAVAN',
    category: 'administration',
    description: 'Separately authorised funding operations API.',
    adapterState: 'implemented',
    adapterNote:
      'CARAVAN owns its repository, database, runtime and deployment. A E speaks HTTP only and never reads CARAVAN storage.',
    validation: 'configuration_only',
    requiredCredentials: ['CARAVAN_API_BASE_URL', 'CARAVAN_API_TOKEN'],
    optionalCredentials: [],
    capabilities: ['CARAVAN funding operations through its authorised API'],
    documentationUrl: null,
  },
];

export const VAULT_PROVIDER_BY_ID = new Map(
  VAULT_PROVIDERS.map((provider) => [provider.id, provider]),
);

export function providerForVariable(name: string): VaultProviderDefinition | null {
  const definition = CREDENTIAL_VARIABLE_BY_NAME.get(name);
  return definition ? (VAULT_PROVIDER_BY_ID.get(definition.providerId) ?? null) : null;
}

export function variablesForProvider(providerId: string): CredentialVariableDefinition[] {
  return CREDENTIAL_VARIABLES.filter((entry) => entry.providerId === providerId);
}

export function supportedCredentialNames(): string[] {
  return CREDENTIAL_VARIABLES.map((entry) => entry.name);
}
