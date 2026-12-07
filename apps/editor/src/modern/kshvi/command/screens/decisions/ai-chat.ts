import { LlmClient, LlmUnavailable, type ChatMessage } from '@def-ops/staff-service/llm';
import { loadLlm } from '../../../../../shared';
import { AI_DECISION_SCHEMA } from './model/ai-decisions';

/** Запрос к локальной модели. Состав решения она не пишет: только ключ из каталога. */
export async function askDecisionModel(messages: ChatMessage[], signal: AbortSignal): Promise<unknown> {
  const llm = loadLlm();
  const url = /^https?:/.test(llm.url)
    ? llm.url.replace(/\/+$/, '')
    : new URL(llm.url, location.origin).href.replace(/\/+$/, '');
  const client = new LlmClient({
    url,
    model: llm.advModel || llm.model,
    thinking: 'off',
    timeoutMs: 90_000,
    maxTokens: 700,
    temperature: 0.2,
  }, fetch.bind(globalThis));
  const run = (loose: boolean) => client.chat({
    messages,
    thinking: 'off',
    schema: { name: 'kshvi_decisions', schema: AI_DECISION_SCHEMA },
    schemaLoose: loose,
    signal,
  });
  try {
    const first = await run(false);
    return first.json !== undefined ? first.json : first.content;
  } catch (error) {
    if (error instanceof LlmUnavailable || signal.aborted) throw error;
    const second = await run(true);
    return second.json !== undefined ? second.json : second.content;
  }
}
