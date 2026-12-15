import type { AppConfig } from '../../core/config/env';
import type { AppLogger } from '../../core/logging/app-logger';
import type { LlmProvider } from './llm-provider';
import { MockProvider } from './mock.provider';
import { OpenAiCompatibleProvider } from './openai-compatible.provider';

/** Picks the provider from configuration (FR-AI-016). Without a key the mock is used; production refuses that at boot. */
export function createLlmProvider(config: AppConfig, logger: AppLogger): LlmProvider {
  if (config.LLM_PROVIDER === 'openai-compatible') {
    if (config.LLM_API_KEY && config.LLM_BASE_URL && config.LLM_MODEL) {
      return new OpenAiCompatibleProvider({
        baseUrl: config.LLM_BASE_URL,
        apiKey: config.LLM_API_KEY,
        model: config.LLM_MODEL,
        maxTokens: config.LLM_MAX_TOKENS,
        responseFormat: config.LLM_RESPONSE_FORMAT,
      });
    }
    logger.warn('LLM_PROVIDER=openai-compatible but LLM_API_KEY is not set; using the mock provider');
  }
  return new MockProvider(config.LLM_MOCK_DELAY_MS);
}
