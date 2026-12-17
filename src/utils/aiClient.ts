export type AiProvider = 'gemini' | 'mistral';
export type AiGenerateMode = 'generate' | 'refactor' | 'fix' | 'explain';

export interface AiApiKeys {
  gemini: string;
  mistral: string;
}

export interface AiProviderStatus {
  gemini: {
    configured: boolean;
    model: string;
  };
  mistral: {
    configured: boolean;
    model: string;
    fimModel: string;
  };
}

function buildKeyHeader(provider: AiProvider, apiKey?: string): Record<string, string> {
  const trimmed = (apiKey || '').trim();
  if (!trimmed) return {};
  return provider === 'mistral'
    ? { 'X-Mistral-Api-Key': trimmed }
    : { 'X-Gemini-Api-Key': trimmed };
}

export async function fetchAiProviderStatus(): Promise<AiProviderStatus> {
  const res = await fetch('/api/ai/status');
  if (!res.ok) {
    throw new Error('Failed to check AI provider status');
  }
  const data = (await res.json()) as { providers: AiProviderStatus };
  return data.providers;
}

export async function requestAiAutocomplete(
  params: {
    provider: AiProvider;
    fileName: string;
    language: string;
    prefix: string;
    suffix: string;
    apiKey?: string;
  },
  signal?: AbortSignal
): Promise<{ completion: string; provider: AiProvider; model?: string }> {
  const { apiKey, ...payload } = params;
  const res = await fetch('/api/ai/complete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildKeyHeader(params.provider, apiKey),
    },
    body: JSON.stringify(payload),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as {
    completion?: string;
    provider?: AiProvider;
    model?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'AI autocomplete failed');
  }
  return {
    completion: data.completion || '',
    provider: data.provider || params.provider,
    model: data.model,
  };
}

export async function requestAiGenerate(params: {
  provider: AiProvider;
  prompt: string;
  mode?: AiGenerateMode;
  apiKey?: string;
  activeFile?: {
    name: string;
    language: string;
    content: string;
  };
  projectFiles?: Array<{
    name: string;
    language: string;
  }>;
  history?: Array<{
    role: 'user' | 'assistant';
    text: string;
  }>;
}): Promise<{ text: string; provider: AiProvider; model?: string }> {
  const { apiKey, ...payload } = params;
  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildKeyHeader(params.provider, apiKey),
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    text?: string;
    provider?: AiProvider;
    model?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'AI generation failed');
  }
  return {
    text: data.text || '',
    provider: data.provider || params.provider,
    model: data.model,
  };
}
