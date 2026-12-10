import { createHash } from 'node:crypto';

import { GoogleGenAI } from '@google/genai';

import { OWNER_ID } from '@/lib/modules/account';
import { resolveCredentialSync } from '@/lib/modules/vault/resolver';
import { getServerEnv } from '@/lib/platform/env';

import type { KnowledgeEmbeddingProvider, KnowledgeEmbeddingState } from './types';

const DISPLAY_MODEL_VERSION = 'gemini-embedding-001/v1';
const VERIFY_TEXT = 'A E knowledge embedding verification';

export type GeminiEmbeddingClient = Pick<GoogleGenAI, 'models'>;

export interface GeminiEmbeddingOptions {
  apiKey?: string | null;
  model?: string;
  dimensions?: number;
  client?: GeminiEmbeddingClient;
  embed?: (texts: readonly string[], task: 'query' | 'document') => Promise<number[][]>;
  now?: () => Date;
}

interface Runtime {
  state: KnowledgeEmbeddingState;
  checkedAt: string;
  lastVerifiedAt: string | null;
  keyFingerprint: string | null;
  detail: string;
}

function fingerprint(key: string | null): string | null {
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null;
}

function detailFor(state: KnowledgeEmbeddingState, model: string): string {
  switch (state) {
    case 'unconfigured':
      return `GEMINI_API_KEY is not set. ${model} embeddings are unavailable; lexical and conceptual retrieval remain active.`;
    case 'configured_unverified':
      return `A Gemini key is present, but ${model} embeddings have not been verified. Verify before indexing.`;
    case 'connected':
      return `${model} embeddings are verified and ready for owner-scoped indexing.`;
    case 'degraded':
      return `${model} embeddings responded but the vector shape could not be validated.`;
    case 'unavailable':
      return `${model} embeddings are unavailable. Lexical and conceptual retrieval remain active.`;
  }
}

export function createGeminiEmbeddingProvider(
  options: GeminiEmbeddingOptions = {},
): KnowledgeEmbeddingProvider {
  const env = getServerEnv();
  const model = options.model ?? env.GEMINI_EMBEDDING_MODEL;
  const dimensions = options.dimensions ?? env.GEMINI_EMBEDDING_DIMENSIONS;
  const now = options.now ?? (() => new Date());
  let client = options.client ?? null;
  let runtime: Runtime = {
    state: 'unconfigured',
    checkedAt: now().toISOString(),
    lastVerifiedAt: null,
    keyFingerprint: null,
    detail: detailFor('unconfigured', model),
  };

  function currentKey(): string | null {
    return options.apiKey === undefined
      ? (env.GEMINI_API_KEY ?? resolveCredentialSync(OWNER_ID, 'GEMINI_API_KEY')?.value ?? null)
      : options.apiKey;
  }

  function sync(): Runtime {
    const key = currentKey();
    const currentFingerprint = fingerprint(key);
    if (runtime.keyFingerprint !== currentFingerprint) {
      const state: KnowledgeEmbeddingState = key ? 'configured_unverified' : 'unconfigured';
      runtime = {
        state,
        checkedAt: now().toISOString(),
        lastVerifiedAt: null,
        keyFingerprint: currentFingerprint,
        detail: detailFor(state, model),
      };
      client = options.client ?? null;
    }
    return runtime;
  }

  function clientFor(): GeminiEmbeddingClient {
    if (client) return client;
    const key = currentKey();
    if (!key) throw new Error('Gemini embeddings are not configured.');
    client = new GoogleGenAI({ apiKey: key });
    return client;
  }

  async function callEmbed(
    texts: readonly string[],
    task: 'query' | 'document',
  ): Promise<number[][]> {
    if (options.embed) return options.embed(texts, task);
    const current = clientFor();
    const response = await current.models.embedContent({
      model,
      contents: texts.map((text) => ({ role: 'user', parts: [{ text }] })),
      config: {
        taskType: task === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
        outputDimensionality: dimensions,
      },
    });
    return (response.embeddings ?? []).map((embedding) => embedding.values ?? []);
  }

  function status(): Promise<{
    state: KnowledgeEmbeddingState;
    configured: boolean;
    operational: boolean;
    model: string;
    dimensions: number;
    detail: string;
    checkedAt: string;
    lastVerifiedAt: string | null;
  }> {
    const current = sync();
    return Promise.resolve({
      state: current.state,
      configured: current.state !== 'unconfigured',
      operational: current.state === 'connected',
      model,
      dimensions,
      detail: current.detail,
      checkedAt: current.checkedAt,
      lastVerifiedAt: current.lastVerifiedAt,
    });
  }

  return {
    status,
    async verify() {
      sync();
      if (!currentKey() && !options.embed) {
        return status();
      }
      try {
        const vectors = await callEmbed([VERIFY_TEXT], 'document');
        const vector = vectors[0];
        if (
          !vector ||
          vector.length !== dimensions ||
          vector.some((value) => !Number.isFinite(value))
        ) {
          runtime = {
            ...runtime,
            state: 'degraded',
            checkedAt: now().toISOString(),
            detail: detailFor('degraded', model),
          };
        } else {
          const checkedAt = now().toISOString();
          runtime = {
            ...runtime,
            state: 'connected',
            checkedAt,
            lastVerifiedAt: checkedAt,
            detail: detailFor('connected', model),
          };
        }
      } catch {
        runtime = {
          ...runtime,
          state: 'unavailable',
          checkedAt: now().toISOString(),
          detail: detailFor('unavailable', model),
        };
      }
      return status();
    },
    async embed(texts, task) {
      const current = sync();
      if (current.state !== 'connected') {
        throw new Error('Gemini embeddings are not verified. Verify the embedding provider first.');
      }
      const cleaned = texts.map((text) => text.trim());
      if (cleaned.length === 0) return [];
      const vectors = await callEmbed(cleaned, task);
      if (vectors.length !== cleaned.length) {
        throw new Error('The embedding provider returned an unexpected number of vectors.');
      }
      for (const vector of vectors) {
        if (vector.length !== dimensions || vector.some((value) => !Number.isFinite(value))) {
          throw new Error('The embedding provider returned an invalid vector shape.');
        }
      }
      return vectors;
    },
  };
}

let provider: KnowledgeEmbeddingProvider | null = null;

export function getKnowledgeEmbeddingProvider(): KnowledgeEmbeddingProvider {
  provider ??= createGeminiEmbeddingProvider();
  return provider;
}

export function resetKnowledgeEmbeddingProviderForTests(): void {
  provider = null;
}

export const KNOWLEDGE_EMBEDDING_MODEL_VERSION = DISPLAY_MODEL_VERSION;
