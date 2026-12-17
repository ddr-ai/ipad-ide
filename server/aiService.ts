import { GoogleGenAI } from '@google/genai';

export type AiProvider = 'gemini' | 'mistral';
export type AiGenerateMode = 'generate' | 'refactor' | 'fix' | 'explain';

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

export interface AiCompleteInput {
  provider: AiProvider;
  fileName: string;
  language: string;
  prefix: string;
  suffix: string;
  apiKeyOverride?: string;
}

export interface AiGenerateInput {
  provider: AiProvider;
  prompt: string;
  mode?: AiGenerateMode;
  apiKeyOverride?: string;
  activeFile?: {
    name: string;
    language: string;
    content: string;
  };
  projectFiles?: Array<{
    name: string;
    language: string;
    content?: string;
  }>;
  history?: Array<{
    role: 'user' | 'assistant';
    text: string;
  }>;
}

const GEMINI_MODEL = 'gemini-4-hydrogen';
const MISTRAL_CHAT_MODEL = 'mistral-small-latest';
const MISTRAL_FIM_MODEL = 'codestral-latest';

function getGeminiApiKey(): string {
  return (process.env['GEMINI_API_KEY'] || '').trim();
}

function getMistralApiKey(): string {
  return (process.env['MISTRAL_API_KEY'] || '').trim();
}

export function getAiProviderStatus(): AiProviderStatus {
  return {
    gemini: {
      configured: Boolean(getGeminiApiKey()),
      model: GEMINI_MODEL,
    },
    mistral: {
      configured: Boolean(getMistralApiKey()),
      model: MISTRAL_CHAT_MODEL,
      fimModel: MISTRAL_FIM_MODEL,
    },
  };
}

function createGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = (apiKeyOverride || '').trim() || getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      'Gemini API key is missing. Enter your Gemini API key in the AI panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const record = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof record.output_text === 'string' && record.output_text.length > 0) {
    return record.output_text;
  }
  if (Array.isArray(record.outputs)) {
    return record.outputs
      .filter((o) => o && o.type === 'text' && typeof o.text === 'string')
      .map((o) => o.text || '')
      .join('');
  }
  return '';
}

function cleanCompletionOutput(raw: string, prefix: string): string {
  let text = raw.replace(/\r\n/g, '\n');

  // Strip surrounding markdown code fences if the model wrapped the completion
  const fenceMatch = text.match(/^\s*```[a-zA-Z0-9_-]*\n?([\s\S]*?)\n?```\s*$/);
  if (fenceMatch) {
    text = fenceMatch[1];
  } else {
    text = text.replace(/^```[a-zA-Z0-9_-]*\n?/, '').replace(/\n?```$/, '');
  }

  // Avoid repeating the exact tail of the current line
  const lastLine = prefix.split('\n').pop() || '';
  if (lastLine.length >= 3 && text.startsWith(lastLine)) {
    text = text.slice(lastLine.length);
  }

  // Cap overly long inline completions to keep ghost text crisp
  const lines = text.split('\n');
  if (lines.length > 10) {
    text = lines.slice(0, 10).join('\n');
  }

  return text.replace(/\s+$/, '');
}

async function runGeminiAutocomplete(input: AiCompleteInput): Promise<string> {
  const ai = createGeminiClient(input.apiKeyOverride);
  const boundedPrefix = input.prefix.slice(-3000);
  const boundedSuffix = input.suffix.slice(0, 1200);

  const systemInstruction = [
    'You are an inline code autocomplete engine inside an IDE.',
    'Predict ONLY the exact code that should be inserted at <CURSOR> to complete the user\'s current statement or block.',
    'Output raw code only — no markdown fences, no commentary, no explanations.',
    'Keep completions concise (1 to 6 lines) and syntactically valid for the language.',
    'Do not repeat text already present right before <CURSOR>.',
  ].join(' ');

  const prompt = [
    `File: ${input.fileName} (${input.language})`,
    'Complete the code at <CURSOR>:',
    `${boundedPrefix}<CURSOR>${boundedSuffix}`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const raw = extractGeminiInteractionText(interaction);
  return cleanCompletionOutput(raw, boundedPrefix);
}

async function callMistralChat(
  apiKey: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens: number
): Promise<string> {
  const res = await fetch('https://api.mistral.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MISTRAL_CHAT_MODEL,
      messages,
      max_tokens: maxTokens,
      temperature: 0.2,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    message?: string;
    error?: { message?: string };
  };

  if (!res.ok) {
    const detail = data.error?.message || data.message || `Mistral API error (${res.status})`;
    throw new Error(detail);
  }

  return data.choices?.[0]?.message?.content || '';
}

async function runMistralAutocomplete(input: AiCompleteInput): Promise<string> {
  const apiKey = (input.apiKeyOverride || '').trim() || getMistralApiKey();
  if (!apiKey) {
    throw new Error(
      'Mistral API key is missing. Enter your Mistral API key in the AI panel.'
    );
  }

  const boundedPrefix = input.prefix.slice(-3000);
  const boundedSuffix = input.suffix.slice(0, 1200);

  // Try Mistral's dedicated Codestral Fill-in-the-Middle endpoint first
  try {
    const fimRes = await fetch('https://api.mistral.ai/v1/fim/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MISTRAL_FIM_MODEL,
        prompt: boundedPrefix,
        suffix: boundedSuffix,
        max_tokens: 180,
        temperature: 0.1,
        stop: ['\n\n\n'],
      }),
    });

    if (fimRes.ok) {
      const fimData = (await fimRes.json()) as {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
      };
      const raw =
        fimData.choices?.[0]?.message?.content ?? fimData.choices?.[0]?.text ?? '';
      if (raw) {
        return cleanCompletionOutput(raw, boundedPrefix);
      }
    }
  } catch {
    // Fall back to Mistral chat completion below
  }

  const raw = await callMistralChat(
    apiKey,
    [
      {
        role: 'system',
        content:
          'You are an inline code autocomplete engine. Output ONLY the raw code to insert at <CURSOR>. No markdown fences, no commentary, max 6 lines, do not repeat text before <CURSOR>.',
      },
      {
        role: 'user',
        content: `File: ${input.fileName} (${input.language})\nComplete at <CURSOR>:\n${boundedPrefix}<CURSOR>${boundedSuffix}`,
      },
    ],
    180
  );

  return cleanCompletionOutput(raw, boundedPrefix);
}

export async function runAiAutocomplete(input: AiCompleteInput): Promise<{
  completion: string;
  provider: AiProvider;
  model: string;
}> {
  if (input.provider === 'mistral') {
    const completion = await runMistralAutocomplete(input);
    return { completion, provider: 'mistral', model: MISTRAL_FIM_MODEL };
  }
  const completion = await runGeminiAutocomplete(input);
  return { completion, provider: 'gemini', model: GEMINI_MODEL };
}

function buildGeneratePrompts(input: AiGenerateInput): {
  systemInstruction: string;
  userPrompt: string;
} {
  const mode = input.mode || 'generate';
  const modeInstructions: Record<AiGenerateMode, string> = {
    generate:
      'Generate clean, production-ready code that directly fulfills the user request. Include complete runnable code inside a fenced markdown block with the language tag.',
    refactor:
      'Refactor the active file for clarity, maintainability, and best practices while preserving behavior. Return the updated complete code in a fenced markdown block.',
    fix:
      'Diagnose and fix bugs, syntax issues, or runtime errors in the active file. Briefly explain the fix and return the corrected complete code in a fenced markdown block.',
    explain:
      'Clearly and concisely explain how the active file works, highlighting key functions, data flow, and any potential edge cases.',
  };

  const systemInstruction = [
    'You are an expert senior software engineer embedded inside a web/iPad IDE.',
    modeInstructions[mode],
    'Keep explanations brief and scannable.',
    'Whenever providing code to create a new file, mention the suggested file path on the line above the code block like `File: path/to/file.ext`.',
  ].join(' ');

  const contextParts: string[] = [];

  if (Array.isArray(input.projectFiles) && input.projectFiles.length > 0) {
    const fileList = input.projectFiles
      .slice(0, 40)
      .map((f) => `- ${f.name} (${f.language})`)
      .join('\n');
    contextParts.push(`Project files:\n${fileList}`);
  }

  if (input.activeFile) {
    const snippet = input.activeFile.content.slice(0, 12_000);
    contextParts.push(
      `Active file: ${input.activeFile.name} (${input.activeFile.language})\n\`\`\`${input.activeFile.language}\n${snippet}\n\`\`\``
    );
  }

  if (Array.isArray(input.history) && input.history.length > 0) {
    const recent = input.history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 1500)}`)
      .join('\n\n');
    contextParts.push(`Recent conversation:\n${recent}`);
  }

  contextParts.push(`User request:\n${input.prompt}`);

  return {
    systemInstruction,
    userPrompt: contextParts.join('\n\n'),
  };
}

export async function runAiGenerate(input: AiGenerateInput): Promise<{
  text: string;
  provider: AiProvider;
  model: string;
}> {
  const { systemInstruction, userPrompt } = buildGeneratePrompts(input);

  if (input.provider === 'mistral') {
    const apiKey = (input.apiKeyOverride || '').trim() || getMistralApiKey();
    if (!apiKey) {
      throw new Error(
        'Mistral API key is missing. Enter your Mistral API key in the AI panel.'
      );
    }
    const text = await callMistralChat(
      apiKey,
      [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
      2048
    );
    return {
      text: text.trim() || 'No response generated.',
      provider: 'mistral',
      model: MISTRAL_CHAT_MODEL,
    };
  }

  const ai = createGeminiClient(input.apiKeyOverride);
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    system_instruction: systemInstruction,
    input: userPrompt,
    store: false,
  });

  const text = extractGeminiInteractionText(interaction).trim();
  return {
    text: text || 'No response generated.',
    provider: 'gemini',
    model: GEMINI_MODEL,
  };
}
