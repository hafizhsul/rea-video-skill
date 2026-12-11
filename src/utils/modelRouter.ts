export type AnalysisModelChoice =
  | 'auto'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-hydrogen'
  | 'custom';

export interface ModelOption {
  id: AnalysisModelChoice;
  label: string;
  shortLabel: string;
}

export const DEFAULT_MODEL_CHOICE: AnalysisModelChoice = 'auto';

export const AUTO_FALLBACK_CHAIN: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
];

export const ANALYSIS_MODEL_OPTIONS: readonly ModelOption[] = [
  {
    id: 'auto',
    label: 'Auto (Flash Lite → Hydrogen)',
    shortLabel: 'Auto',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    shortLabel: 'Flash Lite',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen',
  },
  {
    id: 'custom',
    label: 'Custom model ID...',
    shortLabel: 'Custom',
  },
];

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

const CUSTOM_MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,79}$/;

export function normalizeCustomModelId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^models\//i, '');
}

export function resolveModelCandidates(
  choice?: unknown,
  customModel?: unknown
): { candidates: string[]; error?: string } {
  const mode = typeof choice === 'string' ? choice.trim() : DEFAULT_MODEL_CHOICE;

  if (!mode || mode === 'auto') {
    return { candidates: [...AUTO_FALLBACK_CHAIN] };
  }

  if (mode === 'gemini-3.5-flash-lite') {
    return { candidates: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] };
  }

  if (mode === 'gemini-4-hydrogen') {
    return { candidates: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] };
  }

  if (mode === 'custom') {
    const cleaned = normalizeCustomModelId(customModel);
    if (!cleaned) {
      return {
        candidates: [],
        error: 'Enter a custom model ID (for example: gemini-3.5-flash-lite).',
      };
    }
    if (!CUSTOM_MODEL_PATTERN.test(cleaned)) {
      return {
        candidates: [],
        error: 'Invalid custom model ID format. Use letters, numbers, dots, or hyphens.',
      };
    }
    if (DEPRECATED_MODELS.has(cleaned.toLowerCase())) {
      return {
        candidates: [],
        error: `"${cleaned}" is deprecated. Choose Auto, gemini-3.5-flash-lite, or gemini-4-hydrogen.`,
      };
    }
    return { candidates: [cleaned] };
  }

  // Fallback for direct model string passed programmatically
  const cleanedDirect = normalizeCustomModelId(mode);
  if (CUSTOM_MODEL_PATTERN.test(cleanedDirect) && !DEPRECATED_MODELS.has(cleanedDirect.toLowerCase())) {
    return { candidates: [cleanedDirect] };
  }

  return { candidates: [...AUTO_FALLBACK_CHAIN] };
}

export function isTransientModelError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return /\b(503|500|504)\b|UNAVAILABLE|high demand|overloaded|DEADLINE_EXCEEDED|INTERNAL|ECONNRESET|ETIMEDOUT/i.test(
    raw
  );
}

export function formatGeminiApiError(
  err: unknown,
  attemptedModels: string[] = []
): { status: number; message: string; retryable: boolean } {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const triedSuffix =
    attemptedModels.length > 0 ? ` (tried: ${attemptedModels.join(' → ')})` : '';

  if (/API_KEY_INVALID|PERMISSION_DENIED|\b403\b|not configured/i.test(rawMessage)) {
    return {
      status: 401,
      message:
        'Gemini API access failed. Check your GEMINI_API_KEY in Settings > Secrets and retry.',
      retryable: false,
    };
  }

  if (/RESOURCE_EXHAUSTED|\b429\b/i.test(rawMessage)) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached. Switch to Gemini 3.5 Flash Lite or check your billing-enabled key in Settings > Secrets.',
      retryable: true,
    };
  }

  if (/\b503\b|UNAVAILABLE|high demand|overloaded/i.test(rawMessage)) {
    return {
      status: 503,
      message: `Model is temporarily busy due to high demand${triedSuffix}. Switch models or retry in a few seconds.`,
      retryable: true,
    };
  }

  if (/NOT_FOUND|\b404\b/i.test(rawMessage)) {
    return {
      status: 404,
      message: `Model was not found${triedSuffix}. Switch to Auto or Gemini 3.5 Flash Lite, or check your custom model ID.`,
      retryable: false,
    };
  }

  return {
    status: 500,
    message: rawMessage || 'Unexpected server error during Gemini request.',
    retryable: isTransientModelError(err),
  };
}

export function parseJsonObjectSafely<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Model returned an empty response.');
  }

  // Strip optional markdown code fences (```json ... ``` or ``` ... ```)
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    // Try extracting the outermost JSON object if the model added brief prose around it
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = unfenced.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(slice) as T;
      } catch {
        // Fall through to descriptive error
      }
    }
    throw new Error('Model returned malformed JSON. Please retry or switch models.');
  }
}

export function parseApiResponsePayload<T = Record<string, unknown>>(
  status: number,
  ok: boolean,
  bodyText: string
): { ok: true; data: T } | { ok: false; error: string; retryable: boolean } {
  const trimmed = bodyText.trim();
  let parsed: Record<string, unknown> | null = null;

  if (trimmed) {
    try {
      const candidate = JSON.parse(trimmed);
      if (candidate && typeof candidate === 'object') {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  if (ok && parsed) {
    return { ok: true, data: parsed as T };
  }

  if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
    return {
      ok: false,
      error: parsed.error.trim(),
      retryable: Boolean(parsed.retryable) || status === 503 || status === 429 || status === 504,
    };
  }

  if (status === 413) {
    return {
      ok: false,
      error: 'Video file is too large for the upload limit. Try a shorter clip under 15 MB.',
      retryable: false,
    };
  }

  if (status === 502 || status === 503 || status === 504) {
    return {
      ok: false,
      error: `Request timed out or the server is temporarily busy (HTTP ${status}). Try a shorter clip or retry with Flash Lite.`,
      retryable: true,
    };
  }

  if (status === 401 || status === 403) {
    return {
      ok: false,
      error: 'Session or API authorization failed. Refresh the page and retry.',
      retryable: false,
    };
  }

  return {
    ok: false,
    error: `Unexpected server response (HTTP ${status || 'network'}). Please retry or switch models.`,
    retryable: true,
  };
}
