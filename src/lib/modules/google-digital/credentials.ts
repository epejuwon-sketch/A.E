import { OWNER_ID } from '@/lib/modules/account';
import { decryptSecret } from '@/lib/modules/google-drive/crypto';
import { resolveCredentialSync } from '@/lib/modules/vault/resolver';
import { ConfigurationError } from '@/lib/platform/errors';

import type { DigitalCredentialStatus } from './types';

function mask(value: string): string {
  if (value.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
}

export interface AdsCredentialConfig {
  developerToken: string | null;
  loginCustomerId: string | null;
  apiVersion: string | null;
  present: boolean;
  detail: string;
}

export function adsCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): AdsCredentialConfig {
  const rawToken = env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim() ?? '';
  const login = env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.trim().replaceAll('-', '') ?? '';
  const apiVersion = env.GOOGLE_ADS_API_VERSION?.trim() ?? '';
  const validToken = rawToken.length >= 8 && rawToken.length <= 256 ? rawToken : null;
  const validLogin = login ? /^\d{3,20}$/.test(login) : true;
  if (!/^v\d{2,3}$/.test(apiVersion)) {
    return {
      developerToken: validToken,
      loginCustomerId: null,
      apiVersion: null,
      present: Boolean(rawToken),
      detail:
        'GOOGLE_ADS_API_VERSION is missing or invalid. Set the current Google Ads API version explicitly, for example v26.',
    };
  }
  if (!validLogin) {
    return {
      developerToken: validToken,
      loginCustomerId: null,
      apiVersion: null,
      present: Boolean(rawToken),
      detail:
        'GOOGLE_ADS_LOGIN_CUSTOMER_ID is invalid. Ads remains blocked until the manager customer id is corrected.',
    };
  }
  if (rawToken && !validToken) {
    return {
      developerToken: null,
      loginCustomerId: login || null,
      apiVersion,
      present: true,
      detail:
        'GOOGLE_ADS_DEVELOPER_TOKEN is present but invalid. It is optional and will be omitted; Google Ads access follows the OAuth project.',
    };
  }
  return {
    developerToken: validToken,
    loginCustomerId: login || null,
    apiVersion,
    present: Boolean(rawToken),
    detail: validToken
      ? `Google Ads API ${apiVersion} is configured. An optional developer token is included; Google now determines access from the OAuth project.`
      : `Google Ads API ${apiVersion} is configured. Developer tokens are optional after Google's September 2026 sunset; access follows the OAuth project.`,
  };
}

export function adsCredentialStatus(config: AdsCredentialConfig): DigitalCredentialStatus {
  return {
    configured: Boolean(config.developerToken),
    masked: config.developerToken ? mask(config.developerToken) : null,
    detail: config.detail,
  };
}

export interface MapsCredentialConfig {
  apiKey: string | null;
  present: boolean;
  encrypted: boolean;
  detail: string;
}

export function mapsCredentialsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  decrypt: (ciphertext: string, key: string) => string = decryptSecret,
): MapsCredentialConfig {
  const ciphertext = env.GOOGLE_MAPS_API_KEY_CIPHERTEXT?.trim() ?? '';
  const plaintext = env.GOOGLE_MAPS_API_KEY?.trim() ?? '';
  if (ciphertext) {
    const encryptionKey = env.A_E_TOKEN_ENCRYPTION_KEY?.trim();
    if (!encryptionKey) {
      return {
        apiKey: null,
        present: true,
        encrypted: true,
        detail:
          'GOOGLE_MAPS_API_KEY_CIPHERTEXT is present but A_E_TOKEN_ENCRYPTION_KEY is missing. Maps remains blocked.',
      };
    }
    try {
      const key = decrypt(ciphertext, encryptionKey).trim();
      if (!key || key.length < 8 || key.length > 512) throw new Error('invalid key');
      return {
        apiKey: key,
        present: true,
        encrypted: true,
        detail: 'An encrypted, server-only Google Maps API key is configured.',
      };
    } catch {
      return {
        apiKey: null,
        present: true,
        encrypted: true,
        detail: 'The encrypted Google Maps API key could not be decrypted. Maps remains blocked.',
      };
    }
  }
  if (!plaintext) {
    const stored = resolveCredentialSync(OWNER_ID, 'GOOGLE_MAPS_API_KEY')?.value ?? '';
    if (stored) {
      if (stored.length < 8 || stored.length > 512) {
        return {
          apiKey: null,
          present: true,
          encrypted: true,
          detail: 'The vaulted Google Maps API key is invalid. Maps remains blocked.',
        };
      }
      return {
        apiKey: stored,
        present: true,
        encrypted: true,
        detail: 'An encrypted, server-only Google Maps API key is stored in the vault.',
      };
    }
    return {
      apiKey: null,
      present: false,
      encrypted: false,
      detail:
        'No Google Maps API key is configured. Places, geocoding and routes remain unavailable.',
    };
  }
  if (plaintext.length < 8 || plaintext.length > 512) {
    return {
      apiKey: null,
      present: true,
      encrypted: false,
      detail: 'GOOGLE_MAPS_API_KEY is present but invalid. Maps remains blocked.',
    };
  }
  return {
    apiKey: plaintext,
    present: true,
    encrypted: false,
    detail:
      'A server-only Google Maps API key is configured. Encryption at rest in the app is not enabled; A_E_TOKEN_ENCRYPTION_KEY plus GOOGLE_MAPS_API_KEY_CIPHERTEXT is preferred.',
  };
}

export function mapsCredentialStatus(config: MapsCredentialConfig): DigitalCredentialStatus {
  return {
    configured: Boolean(config.apiKey),
    masked: config.apiKey ? mask(config.apiKey) : null,
    detail: config.detail,
  };
}

export function requireMapsKey(config: MapsCredentialConfig): string {
  if (!config.apiKey) {
    throw new ConfigurationError(config.detail);
  }
  return config.apiKey;
}
