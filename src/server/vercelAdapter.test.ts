import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPostHandler } from './vercelAdapter';
import { ApiHttpError } from './handlers';
import { parseApiResponse } from '../utils/apiResponse';

function createMockReqRes(method: string, body?: unknown, rawBody?: string) {
  const req = new PassThrough() as unknown as IncomingMessage & {
    body?: unknown;
    method: string;
    end: (chunk?: string) => void;
  };
  req.method = method;
  if (body !== undefined) {
    req.body = body;
  }

  let statusCode = 200;
  const headers: Record<string, string> = {};
  let responseBody = '';

  const res = {
    set statusCode(code: number) {
      statusCode = code;
    },
    get statusCode() {
      return statusCode;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk?: string) {
      if (chunk) responseBody += chunk;
    },
  } as unknown as ServerResponse;

  if (rawBody !== undefined) {
    (req as unknown as PassThrough).end(rawBody);
  } else if (body === undefined) {
    (req as unknown as PassThrough).end();
  }

  return {
    req,
    res,
    getResult: () => ({
      statusCode,
      headers,
      json: responseBody ? JSON.parse(responseBody) : null,
    }),
  };
}

test('createPostHandler rejects non-POST requests with 405', async () => {
  const handler = createPostHandler(async () => ({ ok: true }));
  const { req, res, getResult } = createMockReqRes('GET');

  await handler(req, res);
  const result = getResult();
  assert.equal(result.statusCode, 405);
  assert.equal(result.headers['allow'], 'POST');
  assert.match(result.json.error, /Method not allowed/);
});

test('createPostHandler passes parsed body and formats ApiHttpError', async () => {
  const handler = createPostHandler(async (body) => {
    if (!body.valid) {
      throw new ApiHttpError(400, 'Missing valid flag');
    }
    return { echo: body.valid };
  });

  const okCase = createMockReqRes('POST', { valid: 'yes' });
  await handler(okCase.req, okCase.res);
  assert.equal(okCase.getResult().statusCode, 200);
  assert.deepEqual(okCase.getResult().json, { echo: 'yes' });

  const errCase = createMockReqRes('POST', undefined, '{"valid":false}');
  await handler(errCase.req, errCase.res);
  assert.equal(errCase.getResult().statusCode, 400);
  assert.equal(errCase.getResult().json.error, 'Missing valid flag');
});

test('parseApiResponse surfaces clear message for Vercel 413 payload limit', async () => {
  const res = new Response('Request Entity Too Large', { status: 413 });
  await assert.rejects(
    () => parseApiResponse(res, 'Analysis failed'),
    /4\.5 MB Vercel Serverless request limit/
  );
});
