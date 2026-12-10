import { createHash } from 'node:crypto';

import { GoogleGenAI, RawReferenceImage } from '@google/genai';

import { OWNER_ID } from '@/lib/modules/account';
import { resolveCredentialSync } from '@/lib/modules/vault/resolver';
import { getServerEnv } from '@/lib/platform/env';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow } from '@/lib/modules/waterflow/bus';

import { IntelligenceProviderError, isProviderError } from './errors';
import type {
  GenerateRequest,
  GenerateResult,
  GenerationUsage,
  ImageEditRequest,
  ImageGenerationRequest,
  ImageGenerationResult,
  IntelligenceProvider,
  ProviderConnectionState,
  ProviderFailure,
  ProviderModalityStatus,
  ProviderStatus,
  ProviderStreamEvent,
  SpeechGenerationRequest,
  SpeechGenerationResult,
  VerifyResult,
} from './types';

const DISPLAY_NAME = 'Gemini';
const VERIFY_PROMPT = 'Reply with the single word OK.';

export type GeminiClient = Pick<GoogleGenAI, 'interactions' | 'models'>;

export interface GeminiConfig {
  apiKey: string | null;
  model: string;
  baseUrl: string | null;
  timeoutMs: number;
  verifyTimeoutMs: number;
  imageModel: string;
  imageEditModel: string | null;
  imageTimeoutMs: number;
  imageMaxOutputs: number;
  ttsModel: string | null;
  ttsTimeoutMs: number;
  ttsMaxChars: number;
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
  imageVerifiedAt: string | null;
  ttsVerifiedAt: string | null;
}

function readConfig(): GeminiConfig {
  const env = getServerEnv();
  const vault = (name: string): string | null => {
    const resolved = resolveCredentialSync(OWNER_ID, name);
    return resolved?.source === 'vault' ? resolved.value : null;
  };
  return {
    apiKey: env.GEMINI_API_KEY ?? vault('GEMINI_API_KEY'),
    model: process.env.GEMINI_MODEL?.trim() || vault('GEMINI_MODEL') || env.GEMINI_MODEL,
    baseUrl: env.GEMINI_API_BASE_URL ?? null,
    timeoutMs: env.GEMINI_TIMEOUT_MS,
    verifyTimeoutMs: env.GEMINI_VERIFY_TIMEOUT_MS,
    imageModel:
      process.env.GEMINI_IMAGE_MODEL?.trim() ||
      vault('GEMINI_IMAGE_MODEL') ||
      env.GEMINI_IMAGE_MODEL,
    imageEditModel:
      process.env.GEMINI_IMAGE_EDIT_MODEL?.trim() ||
      vault('GEMINI_IMAGE_EDIT_MODEL') ||
      env.GEMINI_IMAGE_EDIT_MODEL ||
      null,
    imageTimeoutMs: env.GEMINI_IMAGE_TIMEOUT_MS,
    imageMaxOutputs: env.GEMINI_IMAGE_MAX_OUTPUTS,
    ttsModel:
      process.env.GEMINI_TTS_MODEL?.trim() ||
      vault('GEMINI_TTS_MODEL') ||
      env.GEMINI_TTS_MODEL ||
      null,
    ttsTimeoutMs: env.GEMINI_TTS_TIMEOUT_MS,
    ttsMaxChars: env.GEMINI_TTS_MAX_CHARS,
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

function buildModalities(
  state: ProviderConnectionState,
  configValue: GeminiConfig,
  imageVerifiedAt: string | null,
  ttsVerifiedAt: string | null,
): ProviderModalityStatus[] {
  const env = getServerEnv();
  const configured = Boolean(configValue.apiKey);
  const live = state === 'connected';
  const imageConfigured = configured && Boolean(configValue.imageModel);
  const inputState = !configured ? 'implemented' : live ? 'connected' : 'configured';
  const outputState = !configured ? 'implemented' : live ? 'connected' : 'configured';
  const imageOutputState: ProviderModalityStatus['state'] = !configured
    ? 'implemented'
    : !configValue.imageModel
      ? 'blocked'
      : imageVerifiedAt
        ? 'verified'
        : 'configured';
  const ttsSupported = Boolean(configValue.ttsModel);
  const ttsConfigured = configured && ttsSupported;
  const speechOutputState: ProviderModalityStatus['state'] = !ttsSupported
    ? 'blocked'
    : !configured
      ? 'implemented'
      : ttsVerifiedAt
        ? 'verified'
        : live
          ? 'configured'
          : 'implemented';

  return [
    {
      modality: 'text',
      direction: 'input',
      state: inputState,
      providerSupported: true,
      configured,
      available: live,
      formats: ['text/plain'],
      maxBytes: env.GEMINI_MAX_INPUT_CHARS,
      maxDurationSeconds: null,
      permissions: [],
      limitations: [],
    },
    {
      modality: 'text',
      direction: 'output',
      state: outputState,
      providerSupported: true,
      configured,
      available: live,
      formats: ['text/plain', 'text/markdown'],
      maxBytes: null,
      maxDurationSeconds: null,
      permissions: [],
      limitations: [],
    },
    {
      modality: 'image',
      direction: 'input',
      state: inputState,
      providerSupported: true,
      configured,
      available: live,
      formats: ['image/jpeg', 'image/png', 'image/webp'],
      maxBytes: env.A_E_ATTACHMENT_MAX_IMAGE_BYTES,
      maxDurationSeconds: null,
      permissions: ['conversation attachment access'],
      limitations: ['Visual interpretation can be uncertain; A E must not invent unseen detail.'],
    },
    {
      modality: 'audio',
      direction: 'input',
      state: inputState,
      providerSupported: true,
      configured,
      available: live,
      formats: ['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/mp4'],
      maxBytes: env.A_E_ATTACHMENT_MAX_AUDIO_BYTES,
      maxDurationSeconds: env.A_E_ATTACHMENT_MAX_AUDIO_SECONDS,
      permissions: ['explicit browser microphone permission', 'conversation attachment access'],
      limitations: [
        'Audio is sent to Gemini only after an explicit recording and send action.',
        'No confidence score is exposed unless the provider supplies one.',
      ],
    },
    {
      modality: 'document',
      direction: 'input',
      state: inputState,
      providerSupported: true,
      configured,
      available: live,
      formats: [
        'application/pdf',
        'text/plain',
        'text/markdown',
        'text/csv',
        'application/json',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
      maxBytes: env.A_E_ATTACHMENT_MAX_DOCUMENT_BYTES,
      maxDurationSeconds: null,
      permissions: ['conversation attachment access'],
      limitations: [
        'Local text extraction is limited to UTF-8 text formats. PDF and Office files are sent as provider-native documents without local indexing.',
      ],
    },
    {
      modality: 'image',
      direction: 'output',
      state: imageOutputState,
      providerSupported: true,
      configured: imageConfigured,
      available: live && imageConfigured,
      formats: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: env.A_E_ATTACHMENT_MAX_IMAGE_BYTES,
      maxDurationSeconds: null,
      permissions: ['owner-only image generation'],
      limitations: [
        `Image generation uses ${configValue.imageModel || 'no configured image model'} through the Gemini API.`,
        imageVerifiedAt
          ? `Verified by a successful image artifact at ${imageVerifiedAt}.`
          : 'Not live-verified until a real image artifact is produced.',
        configValue.imageEditModel
          ? `Image editing uses ${configValue.imageEditModel}.`
          : 'Image editing requires GEMINI_IMAGE_EDIT_MODEL; no edit model is configured.',
      ],
    },
    {
      modality: 'audio',
      direction: 'output',
      state: speechOutputState,
      providerSupported: ttsSupported,
      configured: ttsConfigured,
      available: ttsConfigured && live && Boolean(ttsVerifiedAt),
      formats: ttsSupported ? ['audio/wav'] : [],
      maxBytes: env.A_E_ATTACHMENT_MAX_AUDIO_BYTES,
      maxDurationSeconds: env.A_E_AUDIO_MAX_SOURCE_SECONDS,
      permissions: ['owner-only speech generation'],
      limitations: [
        configValue.ttsModel
          ? `Speech generation uses ${configValue.ttsModel}. It stays unverified until a real audio artifact is returned.`
          : 'Speech generation is not configured. Set GEMINI_TTS_MODEL to enable genuine provider speech output.',
        'Browser SpeechSynthesis is separate and never creates a downloadable audio file.',
        'Generated speech is stored only after the returned PCM audio is wrapped in a validated WAV container.',
      ],
    },
  ];
}

function statusDetail(state: ProviderConnectionState, model: string): string {
  switch (state) {
    case 'unconfigured':
      return 'GEMINI_API_KEY is not set in the environment or encrypted vault. Add it to configure Gemini.';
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

const SPEECH_MAX_SECONDS = 600;

function writeAscii(target: Uint8Array, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    target[offset + index] = value.charCodeAt(index);
  }
}

function writeUint16(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
  target[offset + 2] = (value >> 16) & 0xff;
  target[offset + 3] = (value >> 24) & 0xff;
}

function wavFromPcm(pcm: Uint8Array, sampleRate: number, channels: number): Uint8Array {
  const bytes = new Uint8Array(44 + pcm.length);
  writeAscii(bytes, 0, 'RIFF');
  writeUint32(bytes, 4, 36 + pcm.length);
  writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt ');
  writeUint32(bytes, 16, 16);
  writeUint16(bytes, 20, 1);
  writeUint16(bytes, 22, channels);
  writeUint32(bytes, 24, sampleRate);
  writeUint32(bytes, 28, sampleRate * channels * 2);
  writeUint16(bytes, 32, channels * 2);
  writeUint16(bytes, 34, 16);
  writeAscii(bytes, 36, 'data');
  writeUint32(bytes, 40, pcm.length);
  bytes.set(pcm, 44);
  return bytes;
}

function pcmMime(value: string): { sampleRate: number; channels: number } | null {
  const lower = value.toLowerCase();
  // Gemini speech returns signed 16-bit little-endian PCM. Other bit depths are rejected.
  if (!lower.startsWith('audio/l16')) return null;
  const rate = /rate=(\d+)/.exec(lower)?.[1];
  const channels = /channels=(\d+)/.exec(lower)?.[1];
  const sampleRate = rate ? Number(rate) : 24_000;
  const count = channels ? Number(channels) : 1;
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || sampleRate > 192_000) return null;
  if (!Number.isInteger(count) || count < 1 || count > 2) return null;
  return { sampleRate, channels: count };
}

function wavDetails(bytes: Uint8Array): {
  durationSeconds: number;
  sampleRate: number;
  channels: number;
} | null {
  if (bytes.length < 44) return null;
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (!text.startsWith('RIFF') || !text.includes('WAVE')) return null;
  let offset = 12;
  let byteRate = 0;
  let sampleRate = 0;
  let channels = 0;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size =
      bytes[offset + 4]! +
      bytes[offset + 5]! * 256 +
      bytes[offset + 6]! * 65_536 +
      bytes[offset + 7]! * 16_777_216;
    if (id === 'fmt ' && offset + 16 <= bytes.length) {
      channels = bytes[offset + 10]! + bytes[offset + 11]! * 256;
      sampleRate =
        bytes[offset + 12]! +
        bytes[offset + 13]! * 256 +
        bytes[offset + 14]! * 65_536 +
        bytes[offset + 15]! * 16_777_216;
      byteRate =
        bytes[offset + 16]! +
        bytes[offset + 17]! * 256 +
        bytes[offset + 18]! * 65_536 +
        bytes[offset + 19]! * 16_777_216;
    }
    if (id === 'data') {
      dataSize = Math.min(size, bytes.length - offset - 8);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (byteRate <= 0 || dataSize <= 0 || sampleRate <= 0 || channels <= 0) return null;
  return { durationSeconds: dataSize / byteRate, sampleRate, channels };
}

function speechResult(
  response: unknown,
  voice: string,
  language: string | null,
  model: string,
): SpeechGenerationResult {
  const root = isRecord(response) ? response : {};
  const candidates = Array.isArray(root.candidates) ? (root.candidates as unknown[]) : [];
  const candidate = candidates.find(isRecord);
  const content = candidate && isRecord(candidate.content) ? candidate.content : null;
  const parts = content && Array.isArray(content.parts) ? (content.parts as unknown[]) : [];
  for (const part of parts) {
    if (!isRecord(part)) continue;
    const inline = isRecord(part.inlineData) ? part.inlineData : null;
    if (!inline || typeof inline.data !== 'string' || typeof inline.mimeType !== 'string') {
      continue;
    }
    const decoded = Buffer.from(inline.data, 'base64');
    if (decoded.length === 0) continue;
    if (inline.mimeType.toLowerCase() === 'audio/wav') {
      const details = wavDetails(decoded);
      if (!details || details.durationSeconds > SPEECH_MAX_SECONDS) continue;
      return {
        provider: 'gemini',
        model,
        speech: {
          mimeType: 'audio/wav',
          data: decoded.toString('base64'),
          format: 'wav',
          sampleRate: details.sampleRate,
          channels: details.channels,
          durationSeconds: details.durationSeconds,
          voice,
          language,
        },
      };
    }
    const pcm = pcmMime(inline.mimeType);
    if (!pcm || decoded.length % (2 * pcm.channels) !== 0) continue;
    const duration = decoded.length / (pcm.sampleRate * pcm.channels * 2);
    if (duration <= 0 || duration > SPEECH_MAX_SECONDS) continue;
    const wav = wavFromPcm(decoded, pcm.sampleRate, pcm.channels);
    return {
      provider: 'gemini',
      model,
      speech: {
        mimeType: 'audio/wav',
        data: Buffer.from(wav).toString('base64'),
        format: 'wav',
        sampleRate: pcm.sampleRate,
        channels: pcm.channels,
        durationSeconds: duration,
        voice,
        language,
      },
    };
  }
  throw new IntelligenceProviderError('invalid_response', {
    message: 'Gemini returned no usable audio artifact.',
  });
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
    imageVerifiedAt: null,
    ttsVerifiedAt: null,
  };
  let publishedState: ProviderConnectionState | null = null;
  let publishedAudioBlocked = false;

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
        imageVerifiedAt: null,
        ttsVerifiedAt: null,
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
      modalities: buildModalities(
        state,
        configValue,
        runtimeState.imageVerifiedAt,
        runtimeState.ttsVerifiedAt,
      ),
    };
  }

  function publish(status: ProviderStatus): void {
    const speechConfigured =
      status.modalities?.some(
        (entry) => entry.modality === 'audio' && entry.direction === 'output' && entry.configured,
      ) === true;
    if (!publishedAudioBlocked && !speechConfigured) {
      publishedAudioBlocked = true;
      void waterflow.publish(
        createEnvelope(WATERFLOW_TOPICS.multimodalAudioOutputBlocked, 'intelligence.gemini', {
          model: status.model,
          reason: 'No text-to-speech model is configured.',
        }),
      );
    }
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
    const steps = request.messages.map((message) => {
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: message.content }];
      for (const part of message.parts ?? []) {
        if (part.type === 'image') {
          content.push({ type: 'image', mime_type: part.mimeType, data: part.data });
        } else if (part.type === 'audio') {
          content.push({ type: 'audio', mime_type: part.mimeType, data: part.data });
        } else if (part.type === 'document') {
          content.push({ type: 'document', mime_type: part.mimeType, data: part.data });
        } else if (part.type === 'text') {
          content.push({ type: 'text', text: part.text });
        }
      }
      return message.role === 'user'
        ? { type: 'user_input', content }
        : { type: 'model_output', content };
    });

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

  function imageResult(
    response: unknown,
    current: GeminiConfig,
    model: string,
  ): ImageGenerationResult {
    const record = isRecord(response) ? response : {};
    const entries = Array.isArray(record.generatedImages)
      ? (record.generatedImages as unknown[])
      : [];
    const images: ImageGenerationResult['images'] = [];
    let filtered = 0;
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      const image = isRecord(entry.image) ? entry.image : null;
      const data = image && typeof image.imageBytes === 'string' ? image.imageBytes : '';
      const mimeType = image && typeof image.mimeType === 'string' ? image.mimeType : '';
      if (!data || !['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
        if (typeof entry.raiFilteredReason === 'string' && entry.raiFilteredReason.trim()) {
          filtered += 1;
        }
        continue;
      }
      images.push({
        mimeType,
        data,
        revisedPrompt:
          typeof entry.enhancedPrompt === 'string' && entry.enhancedPrompt.trim()
            ? entry.enhancedPrompt.trim().slice(0, 4_000)
            : null,
        filteredReason:
          typeof entry.raiFilteredReason === 'string' && entry.raiFilteredReason.trim()
            ? entry.raiFilteredReason.trim().slice(0, 500)
            : null,
      });
    }
    if (images.length === 0) {
      throw new IntelligenceProviderError('blocked', {
        message:
          filtered > 0
            ? 'Gemini returned no image because its safety filter removed the result.'
            : 'Gemini returned no image artifact.',
      });
    }
    runtime = { ...runtime, imageVerifiedAt: now().toISOString() };
    const verifiedStatus = buildStatus(current);
    publish(verifiedStatus);
    return { provider: 'gemini', model, images };
  }

  async function generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const current = config();
    syncRuntime(current);
    if (!current.apiKey) throw new IntelligenceProviderError('unconfigured');
    if (runtime.state !== 'connected') {
      throw new IntelligenceProviderError('unavailable', {
        message: 'Verify the Gemini text connection before generating an image.',
      });
    }
    if (!current.imageModel) {
      throw new IntelligenceProviderError('invalid_model', {
        message: 'No image generation model is configured. Set GEMINI_IMAGE_MODEL.',
      });
    }
    const requested =
      typeof request.numberOfImages === 'number' && Number.isFinite(request.numberOfImages)
        ? Math.trunc(request.numberOfImages)
        : 1;
    const numberOfImages = Math.max(1, Math.min(current.imageMaxOutputs, requested));
    try {
      const response = await withTimeout(request.signal, current.imageTimeoutMs, (signal) => {
        const models = getClient(current).models;
        if (!models) {
          throw new IntelligenceProviderError('unavailable', {
            message: 'The Gemini SDK image client is unavailable.',
          });
        }
        return models.generateImages({
          model: current.imageModel,
          prompt: request.prompt,
          config: {
            numberOfImages,
            aspectRatio: request.aspectRatio ?? '1:1',
            includeRaiReason: true,
            abortSignal: signal,
          },
        });
      });
      return imageResult(response, current, current.imageModel);
    } catch (caught) {
      const error = mapSdkError(caught);
      logger.warn('intelligence.image_generation_failed', {
        provider: 'gemini',
        code: error.code,
        model: current.imageModel,
      });
      throw error;
    }
  }

  async function editImage(request: ImageEditRequest): Promise<ImageGenerationResult> {
    const current = config();
    syncRuntime(current);
    if (!current.apiKey) throw new IntelligenceProviderError('unconfigured');
    if (runtime.state !== 'connected') {
      throw new IntelligenceProviderError('unavailable', {
        message: 'Verify the Gemini text connection before editing an image.',
      });
    }
    if (!current.imageEditModel) {
      throw new IntelligenceProviderError('invalid_model', {
        message:
          'Image editing is not configured. Set GEMINI_IMAGE_EDIT_MODEL to a model that supports editing.',
      });
    }
    const imageEditModel = current.imageEditModel;
    try {
      const response = await withTimeout(request.signal, current.imageTimeoutMs, (signal) => {
        const models = getClient(current).models;
        if (!models) {
          throw new IntelligenceProviderError('unavailable', {
            message: 'The Gemini SDK image client is unavailable.',
          });
        }
        const reference = new RawReferenceImage();
        reference.referenceImage = {
          imageBytes: request.source.data,
          mimeType: request.source.mimeType,
        };
        reference.referenceId = 1;
        return models.editImage({
          model: imageEditModel,
          prompt: request.prompt,
          referenceImages: [reference],
          config: {
            numberOfImages: 1,
            aspectRatio: request.aspectRatio ?? '1:1',
            includeRaiReason: true,
            abortSignal: signal,
          },
        });
      });
      return imageResult(response, current, imageEditModel);
    } catch (caught) {
      const error = mapSdkError(caught);
      logger.warn('intelligence.image_edit_failed', {
        provider: 'gemini',
        code: error.code,
        model: imageEditModel,
      });
      throw error;
    }
  }

  async function generateSpeech(request: SpeechGenerationRequest): Promise<SpeechGenerationResult> {
    const current = config();
    syncRuntime(current);
    if (!current.apiKey) throw new IntelligenceProviderError('unconfigured');
    if (runtime.state !== 'connected') {
      throw new IntelligenceProviderError('unavailable', {
        message: 'Verify the Gemini text connection before generating speech.',
      });
    }
    if (!current.ttsModel) {
      throw new IntelligenceProviderError('invalid_model', {
        message: 'Speech generation is not configured. Set GEMINI_TTS_MODEL.',
      });
    }
    const text = request.text.trim();
    if (!text || text.length > current.ttsMaxChars) {
      throw new IntelligenceProviderError('invalid_response', {
        message: `Narration must contain between 1 and ${current.ttsMaxChars} characters.`,
      });
    }
    try {
      const response = await withTimeout(request.signal, current.ttsTimeoutMs, (signal) => {
        const models = getClient(current).models;
        if (!models) {
          throw new IntelligenceProviderError('unavailable', {
            message: 'The Gemini SDK speech client is unavailable.',
          });
        }
        return models.generateContent({
          model: current.ttsModel!,
          contents: text,
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: request.voice },
              },
              ...(request.language ? { languageCode: request.language } : {}),
            },
            abortSignal: signal,
          },
        });
      });
      const result = speechResult(
        response,
        request.voice,
        request.language ?? null,
        current.ttsModel,
      );
      runtime = { ...runtime, ttsVerifiedAt: now().toISOString() };
      publish(buildStatus(current));
      return result;
    } catch (caught) {
      const error = mapSdkError(caught);
      logger.warn('intelligence.speech_generation_failed', {
        provider: 'gemini',
        code: error.code,
        model: current.ttsModel,
      });
      throw error;
    }
  }

  return {
    id: 'gemini',
    displayName: DISPLAY_NAME,
    status,
    verify,
    stream,
    generate,
    generateImage,
    editImage,
    generateSpeech,
  };
}
