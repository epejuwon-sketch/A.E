export { createGeminiProvider } from './gemini';
export type { GeminiClient, GeminiConfig, GeminiProviderOptions } from './gemini';
export {
  DEFAULT_PROVIDER_ID,
  getDefaultProvider,
  getProvider,
  listProviders,
  resetProviderForTests,
} from './registry';
export {
  AE_SYSTEM_INSTRUCTION,
  AE_SYSTEM_INSTRUCTION_VERSION,
  buildSystemInstruction,
} from './system-instruction';
export { buildConversationContext, DEFAULT_CONTEXT_LIMITS } from './context';
export { streamAssistantReply } from './chat';
export type { ChatEvent, StreamAssistantOptions } from './chat';
export { IntelligenceProviderError, isProviderError } from './errors';
export {
  acquireGenerationSlot,
  assertChatRateLimit,
  resetIntelligenceLimitsForTests,
} from './limits';
export { IMAGE_ASPECT_RATIOS } from './types';
export type {
  GenerateRequest,
  GenerateResult,
  ImageArtifact,
  ImageAspectRatio,
  ImageEditRequest,
  ImageGenerationRequest,
  ImageGenerationResult,
  GenerationUsage,
  IntelligenceProvider,
  ProviderConnectionState,
  ProviderContentPart,
  ProviderFailure,
  ProviderFailureCode,
  ProviderId,
  ProviderMessage,
  ProviderModality,
  ProviderModalityDirection,
  ProviderModalityState,
  ProviderModalityStatus,
  ProviderStatus,
  ProviderStreamEvent,
  SpeechArtifact,
  SpeechGenerationRequest,
  SpeechGenerationResult,
  VerifyResult,
} from './types';
