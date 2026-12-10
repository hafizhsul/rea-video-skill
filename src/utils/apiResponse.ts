export async function parseApiResponse<T>(response: Response, fallbackError: string): Promise<T> {
  const rawText = await response.text();
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 413) {
      throw new Error(
        'Video payload exceeds the 4.5 MB Vercel Serverless request limit. Trim the clip to ~3 MB or run locally with npm run dev.'
      );
    }
    const serverMessage =
      parsed && typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error
        : rawText.trim().slice(0, 200);
    throw new Error(serverMessage || `${fallbackError} (${response.status})`);
  }

  if (!parsed) {
    throw new Error('Server returned an invalid JSON response.');
  }

  return parsed as T;
}
