import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiHttpError, formatApiError } from './handlers';

type VercelLikeRequest = IncomingMessage & {
  body?: unknown;
};

async function readJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body) as Record<string, unknown>;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function createPostHandler(
  handlerFn: (body: Record<string, unknown>) => Promise<unknown>
) {
  return async function vercelHandler(req: VercelLikeRequest, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
      return;
    }

    try {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch {
        throw new ApiHttpError(400, 'Invalid JSON request body.');
      }

      const result = await handlerFn(body);
      sendJson(res, 200, result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      sendJson(res, status, { error: message });
    }
  };
}
