import { createHash } from 'node:crypto';

import { GoogleGenAI } from '@google/genai';

import { getServerEnv } from '@/lib/platform/env';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow } from '@/lib/modules/waterflow/bus';

import { IntelligenceProviderError, isProviderError } from './errors';
import type {
  GenerateRequest,
  GenerateResult,
  GenerationUsage,
  IntelligenceProvider,
  ProviderConnectionState,
  ProviderFailure,
  ProviderStatus,
  ProviderStreamEvent,
  VerifyResult,
} from './types';

const DISPLAY_NAME = 'Gemini';
const VERIFY_PROMPT = 'Reply with the single word OK.';

export type GeminiClient = Pick<GoogleGenAI, 'interactions'>;

export interface GeminiConfig {
  apiKey: string | null;
  model: string;
  baseUrl: string | null;
  timeoutMs: number;
  verifyTimeoutMs: number;
  maxOutputTokens: number;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
}

export interface GeminiProviderOptions {
  config?: Partial<GeminiConfig> & { apiKey?: string | null };
  client?: GeminiClient;
  now?: () => Date;
  publishStatus?: (status: ProviderStatus) => void;
}

interface RuntimeState {
  state: ProviderConnectionState;
  checkedAt: string;
  lastVerifiedAt: string | null;
  lastFailure: ProviderFailure | null;
  keyFingerprint: string | null;
}

function readConfig(): GeminiConfig {
  const env = getServerEnv();
  return {
    apiKey: env.GEMINI_API_KEY ?? null,
    model: env.GEMINI_MODEL,
    baseUrl: env.GEMINI_API_BASE_URL ?? null,
    timeoutMs: env.GEMINI_TIMEOUT_MS,
    verifyTimeoutMs: env.GEMINI_VERIFY_TIMEOUT_MS,
    maxOutputTokens: env.GEMINI_MAX_OUTPUT_TOKENS,
    thinkingLevel: env.GEMINI_THINKING_LEVEL,
  };
}

function fingerprint(key: string | null): string | null {
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function readUsage(value: unknown): GenerationUsage | null {
  if (!isRecord(value)) return null;
  return {
    inputTokens: readNumber(value.total_input_tokens),
    outputTokens: readNumber(value.total_output_tokens),
    totalTokens: readNumber(value.total_tokens),
    thoughtTokens: readNumber(value.total_thought_tokens),
  };
}

function statusDetail(state: ProviderConnectionState, model: string): string {
  switch (state) {
    case 'unconfigured':
      return 'GEMINI_API_KEY is not set. Add it to the server environment to configure Gemini.';
    case 'configured_unverified':
      return `A key is present for ${model}, but the connection has not been verified. Use Verify connection in Settings.`;
    case 'connecting':
      return `Verifying ${model} with a bounded live request.`;
    case 'connected':
      return `Gemini ${model} is verified and usable.`;
    case 'degraded':
      return `Gemini ${model} responded, but its output could not be validated.`;
    case 'authentication_failed':
      return 'Gemini rejected the API key. Check the server credential.';
    case 'unavailable':
      return `Gemini ${model} is unavailable right now.`;
    case 'rate_limited':
      return 'Gemini rate limit reached. Wait briefly, then verify again.';
    case 'blocked':
      return 'Gemini blocked the verification request.';
    default:
      return 'Gemini status is unknown.';
  }
}

function mapSdkError(error: unknown): IntelligenceProviderError {
  if (isProviderError(error)) return error;

  if (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'RequestAbortedError')
  ) {
    return new IntelligenceProviderError('cancelled', { cause: error });
  }

  const record = isRecord(error) ? error : null;
  const status = record && typeof record.status === 'number' ? record.status : null;
  const text = error instanceof Error ? error.message.toLowerCase() : '';

  if (status === 401 || status === 403 || /api key|unauthenticated|permission denied/.test(text)) {
    return new IntelligenceProviderError('authentication_failed', { cause: error });
  }
  if (status === 429 || /resource_exhausted|rate limit|quota/.test(text)) {
    return new IntelligenceProviderError('rate_limited', { cause: error });
  }
  if (status === 404 || /model.*(not found|not available|does not exist)/.test(text)) {
    return new IntelligenceProviderError('invalid_model', { cause: error });
  }
  if (status === 400 && /safety|blocked|policy/.test(text)) {
    return new IntelligenceProviderError('blocked', { cause: error });
  }
  if (status !== null && status >= 500) {
    return new IntelligenceProviderError('unavailable', { cause: error });
  }
  if (/timed? ?out|deadline exceeded|timeout/.test(text)) {
    return new IntelligenceProviderError('timeout', { cause: error });
  }
  if (/fetch failed|network|econn|socket/.test(text)) {
    return new IntelligenceProviderError('network', { cause: error });
  }
  return new IntelligenceProviderError('unavailable', { cause: error });
}

export function createGeminiProvider(options: GeminiProviderOptions = {}): IntelligenceProvider {
  const now = options.now ?? (() => new Date());
  let client: GeminiClient | null = options.client ?? null;
  let runtime: RuntimeState = {
    state: 'configured_unverified',
    checkedAt: now().toISOString(),
    lastVerifiedAt: null,
    lastFailure: null,
    keyFingerprint: null,
  };
  let publishedState: ProviderConnectionState | null = null;

  function config(): GeminiConfig {
    return { ...readConfig(), ...options.config };
  }

  function getClient(current: GeminiConfig): GeminiClient {
    if (client) return client;
    if (!current.apiKey) throw new IntelligenceProviderError('unconfigured');
    client = new GoogleGenAI({
      apiKey: current.apiKey,
      ...(current.baseUrl ? { httpOptions: { baseUrl: current.baseUrl } } : {}),
    });
    return client;
  }

  function syncRuntime(current: GeminiConfig): RuntimeState {
    const currentFingerprint = fingerprint(current.apiKey);
    if (runtime.keyFingerprint !== currentFingerprint) {
      runtime = {
        state: current.apiKey ? 'configured_unverified' : 'unconfigured',
        checkedAt: now().toISOString(),
        lastVerifiedAt: null,
        lastFailure: null,
        keyFingerprint: currentFingerprint,
      };
      client = options.client ?? null;
    }
    return runtime;
  }

  function buildStatus(configValue: GeminiConfig): ProviderStatus {
    const runtimeState = syncRuntime(configValue);
    const state = configValue.apiKey ? runtimeState.state : 'unconfigured';
    return {
      id: 'gemini',
      displayName: DISPLAY_NAME,
      state,
      verified: state === 'connected',
      usable: state === 'connected',
      detail: statusDetail(state, configValue.model),
      model: configValue.model,
      checkedAt: runtimeState.checkedAt,
      lastVerifiedAt: runtimeState.lastVerifiedAt,
      lastFailure: runtimeState.lastFailure,
    };
  }

  function publish(status: ProviderStatus): void {
    if (publishedState === status.state) return;
    publishedState = status.state;
    if (options.publishStatus) {
      options.publishStatus(status);
      return;
    }
    void waterflow.publish(
      createEnvelope(WATERFLOW_TOPICS.providerStatusChanged, 'intelligence.gemini', {
        state: status.state,
        model: status.model,
        verified: status.verified,
      }),
    );
  }

  function markFailure(error: IntelligenceProviderError): ProviderStatus {
    const current = config();
    const at = now().toISOString();
    runtime = {
      ...syncRuntime(current),
      state: error.providerState,
      checkedAt: at,
      lastFailure: error.toFailure(at),
    };
    const status = buildStatus(current);
    publish(status);
    return status;
  }

  function withTimeout<T>(
    external: AbortSignal | undefined,
    timeoutMs: number,
    operation: (signal: AbortSignal) => Promise<T> | T,
  ): Promise<T> {
    const controller = new AbortController();
    if (external?.aborted) {
      controller.abort(external.reason);
      return Promise.reject(new IntelligenceProviderError('cancelled'));
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;

      const timer = setTimeout(() => {
        controller.abort(new Error('Gemini request timed out.'));
        fail(new IntelligenceProviderError('timeout'));
      }, timeoutMs);
      timer.unref?.();

      const cleanup = () => {
        clearTimeout(timer);
        external?.removeEventListener('abort', onAbort);
      };
      const settle = (action: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        action();
      };
      const fail = (error: unknown) =>
        settle(() => reject(error instanceof Error ? error : new Error(String(error))));
      const onAbort = () => {
        controller.abort(external?.reason);
        fail(new IntelligenceProviderError('cancelled'));
      };

      external?.addEventListener('abort', onAbort, { once: true });
      Promise.resolve()
        .then(() => operation(controller.signal))
        .then(
          (value) => settle(() => resolve(value)),
          (error: unknown) =>
            fail(
              external?.aborted
                ? new IntelligenceProviderError('cancelled', { cause: error })
                : error,
            ),
        );
    });
  }

  function status(): Promise<ProviderStatus> {
    return Promise.resolve(buildStatus(config()));
  }

  async function verify(): Promise<VerifyResult> {
    const current = config();
    syncRuntime(current);

    if (!current.apiKey) {
      const error = new IntelligenceProviderError('unconfigured');
      markFailure(error);
      throw error;
    }

    const startedAt = Date.now();
    runtime = {
      ...runtime,
      state: 'connecting',
      checkedAt: now().toISOString(),
      lastFailure: null,
    };
    publish(buildStatus(current));

    try {
      const result = (await withTimeout(undefined, current.verifyTimeoutMs, (signal) =>
        getClient(current).interactions.create(
          {
            model: current.model,
            input: VERIFY_PROMPT,
            system_instruction: 'You are a connection check. Reply briefly.',
            generation_config: {
              max_output_tokens: 32,
              thinking_level: 'low',
            },
            store: false,
          } as never,
          { signal, timeout_ms: current.verifyTimeoutMs },
        ),
      )) as unknown;

      const text =
        isRecord(result) && typeof result.output_text === 'string' ? result.output_text.trim() : '';
      if (text.length === 0) {
        throw new IntelligenceProviderError('invalid_response', {
          message: 'Gemini returned an empty verification response.',
        });
      }

      const verifiedAt = now().toISOString();
      runtime = {
        ...syncRuntime(current),
        state: 'connected',
        checkedAt: verifiedAt,
        lastVerifiedAt: verifiedAt,
        lastFailure: null,
      };
      const verifiedStatus = buildStatus(current);
      publish(verifiedStatus);

      logger.info('intelligence.verified', {
        provider: 'gemini',
        model: current.model,
        latencyMs: Date.now() - startedAt,
      });

      return { status: verifiedStatus, latencyMs: Date.now() - startedAt };
    } catch (caught) {
      const error = mapSdkError(caught);
      markFailure(error);
      logger.warn('intelligence.verification_failed', {
        provider: 'gemini',
        code: error.code,
        state: error.providerState,
        status: isRecord(caught) && typeof caught.status === 'number' ? caught.status : undefined,
      });
      throw error;
    }
  }

  async function* stream(request: GenerateRequest): AsyncIterable<ProviderStreamEvent> {
    const current = config();
    syncRuntime(current);

    if (!current.apiKey) throw new IntelligenceProviderError('unconfigured');
    if (runtime.state !== 'connected') {
      throw new IntelligenceProviderError('unavailable', {
        message: 'Gemini must be verified before generation.',
      });
    }

    const maxOutputTokens = request.maxOutputTokens ?? current.maxOutputTokens;
    const steps = request.messages.map((message) =>
      message.role === 'user'
        ? { type: 'user_input', content: [{ type: 'text', text: message.content }] }
        : { type: 'model_output', content: [{ type: 'text', text: message.content }] },
    );

    let usage: GenerationUsage | null = null;
    let finishReason = 'completed';
    let sawCompleted = false;

    try {
      const streamResult = (await withTimeout(request.signal, current.timeoutMs, (signal) =>
        getClient(current).interactions.create(
          {
            model: current.model,
            input: steps,
            system_instruction: request.systemInstruction,
            generation_config: {
              max_output_tokens: maxOutputTokens,
              thinking_level: current.thinkingLevel,
            },
            store: false,
            stream: true,
          } as never,
          { signal, timeout_ms: current.timeoutMs },
        ),
      )) as unknown as AsyncIterable<unknown>;

      for await (const raw of streamResult) {
        if (request.signal?.aborted) throw new IntelligenceProviderError('cancelled');

        if (!isRecord(raw) || typeof raw.event_type !== 'string') {
          throw new IntelligenceProviderError('invalid_response');
        }

        if (raw.event_type === 'error') {
          const detail = isRecord(raw.error) ? raw.error : null;
          const message = detail && typeof detail.message === 'string' ? detail.message : '';
          const code = detail && typeof detail.code === 'string' ? detail.code : '';
          if (/quota|resource_exhausted|rate/i.test(`${code} ${message}`)) {
            throw new IntelligenceProviderError('rate_limited');
          }
          if (/safety|blocked|policy/i.test(`${code} ${message}`)) {
            throw new IntelligenceProviderError('blocked');
          }
          throw new IntelligenceProviderError('unavailable');
        }

        if (raw.event_type === 'step.delta') {
          const delta = isRecord(raw.delta) ? raw.delta : null;
          if (delta?.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
            yield { type: 'text', text: delta.text };
          }
          const metadata = isRecord(raw.metadata) ? raw.metadata : null;
          const chunkUsage = readUsage(metadata?.total_usage);
          if (chunkUsage) {
            usage = chunkUsage;
            yield { type: 'usage', usage: chunkUsage };
          }
          continue;
        }

        if (raw.event_type === 'step.stop') {
          const stopUsage = readUsage(raw.step_usage);
          if (stopUsage) {
            usage = stopUsage;
            yield { type: 'usage', usage: stopUsage };
          }
          continue;
        }

        if (raw.event_type === 'interaction.completed') {
          const interaction = isRecord(raw.interaction) ? raw.interaction : null;
          const status =
            interaction && typeof interaction.status === 'string'
              ? interaction.status
              : 'completed';
          finishReason = status;
          sawCompleted = true;
          const completedUsage = readUsage(interaction?.usage);
          if (completedUsage) {
            usage = completedUsage;
            yield { type: 'usage', usage: completedUsage };
          }
        }
      }

      if (!sawCompleted && finishReason === 'completed') finishReason = 'end_of_stream';
      yield { type: 'done', finishReason, usage };
    } catch (caught) {
      const error = mapSdkError(caught);
      if (error.code === 'authentication_failed' || error.code === 'rate_limited') {
        markFailure(error);
      }
      throw error;
    }
  }

  async function generate(request: GenerateRequest): Promise<GenerateResult> {
    let text = '';
    let usage: GenerationUsage | null = null;
    let finishReason = 'completed';

    for await (const event of stream(request)) {
      if (event.type === 'text') text += event.text;
      else if (event.type === 'usage') usage = event.usage;
      else if (event.type === 'done') finishReason = event.finishReason;
    }

    if (text.trim().length === 0) {
      throw new IntelligenceProviderError('invalid_response', {
        message: 'Gemini returned an empty response.',
      });
    }

    return { text, provider: 'gemini', model: config().model, usage, finishReason };
  }

  return { id: 'gemini', displayName: DISPLAY_NAME, status, verify, stream, generate };
}
