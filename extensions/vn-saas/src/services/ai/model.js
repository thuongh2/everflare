import { createModels, createProvider } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import { fail, settings } from '../../lib/core.js';
import { credential } from '../config.js';

/** Any server that speaks the OpenAI chat API: OpenRouter, vLLM, Ollama, LM Studio, a company gateway... */
function openAiCompatible(id, name, baseUrl, modelId) {
  return createProvider({
    id,
    name,
    baseUrl,
    auth: { apiKey: { name, resolve: async () => ({ auth: {} }) } },
    api: openAICompletionsApi(),
    models: [
      {
        id: modelId,
        name: modelId,
        api: 'openai-completions',
        provider: id,
        baseUrl,
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128000,
        maxTokens: 4096
      }
    ]
  });
}

export const aiReady = () =>
  Boolean(
    credential('aiModel') && (settings().aiProvider === 'custom' ? credential('aiBaseUrl') : credential('aiApiKey'))
  );

/** The chosen model and the pi function that talks to it. */
export function chosenModel() {
  const id = credential('aiModel');
  if (!aiReady()) fail(400, 'AI_NOT_CONFIGURED', 'Choose an AI model and enter its key first');
  const models = createModels();
  const custom = settings().aiProvider === 'custom';
  if (custom) models.setProvider(openAiCompatible('custom', 'Custom server', credential('aiBaseUrl'), id));
  else {
    models.setProvider(openrouterProvider());
    // pi ships OpenRouter's catalog; a model newer than this pi version still works through the OpenAI-style address.
    if (!models.getModel('openrouter', id))
      models.setProvider(openAiCompatible('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', id));
  }
  const apiKey = credential('aiApiKey') || 'none';
  return {
    model: models.getModel(custom ? 'custom' : 'openrouter', id),
    stream: (model, context, options) => models.streamSimple(model, context, { ...options, apiKey, maxTokens: 2048 })
  };
}

let catalog;
/** Model names to suggest on the settings screen. */
export function knownModels() {
  if (!catalog) {
    const models = createModels();
    models.setProvider(openrouterProvider());
    catalog = models
      .getModels('openrouter')
      .map(m => m.id)
      .sort();
  }
  return catalog;
}
