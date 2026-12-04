import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

export class ServiceError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly details: { retryAfter?: number; action?: string } = {},
  ) {
    super(message);
  }
}

// Legacy per-process limits for the separate private PDF workflow.
const buckets = new Map<string, { count: number; expires: number }>();

export function limit(key: string, max = 40, window = 60_000) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.expires <= now) {
    bucket = { count: 0, expires: now + window };
    buckets.set(key, bucket);
  }
  if (buckets.size > 10_000) {
    for (const [id, entry] of buckets) if (entry.expires <= now) buckets.delete(id);
    if (buckets.size > 10_000) throw new Error('RATE_LIMIT');
  }
  if (++bucket.count > max) {
    throw new ServiceError('RATE_LIMIT', 429, 'Too many requests. Please try again shortly.', {
      retryAfter: Math.ceil((bucket.expires - now) / 1000),
    });
  }
}

export function guard(req: Request) {
  if (req.url.length > 4096) throw new ServiceError('INVALID_REQUEST', 414, 'Request URL is too long.');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;

  const origin = req.headers.get('origin');
  const allowed = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin : new URL(req.url).origin;
  if (req.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== allowed)) {
    throw new Error('FORBIDDEN');
  }
}

export async function readJson(req: Request, maxBytes = 16_384): Promise<unknown> {
  const size = Number(req.headers.get('content-length'));
  const tooLarge = () => new ServiceError('PAYLOAD_TOO_LARGE', 413, 'The request is too large.');
  const badJson = () => new ServiceError('INVALID_REQUEST', 400, 'Provide a valid JSON request.');
  if (size > maxBytes) throw tooLarge();
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ServiceError('UNSUPPORTED_MEDIA_TYPE', 415, 'Send the request as JSON.');
  }
  if (!req.body) throw badJson();
  const reader = req.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset)));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw badJson();
  } finally {
    reader.releaseLock();
  }
}

const errors: Record<string, [number, string]> = {
  UNAUTHORIZED: [401, 'Sign in with a verified account to continue.'],
  FORBIDDEN: [403, 'This request is not allowed.'],
  NOT_FOUND: [404, 'This item was not found.'],
  RATE_LIMIT: [429, 'Too many requests. Please try again shortly.'],
  AUTH_UNAVAILABLE: [503, 'The account service is temporarily unavailable.'],
  PERSISTENCE_UNAVAILABLE: [503, 'The storage service is temporarily unavailable.'],
};

export function failure(error: unknown) {
  const key = error instanceof Error ? error.message : '';
  let safe = error instanceof ServiceError ? error : undefined;
  if (!safe && error instanceof ZodError) safe = new ServiceError('INVALID_REQUEST', 400, 'Invalid request.');
  if (!safe && Object.hasOwn(errors, key)) safe = new ServiceError(key, ...errors[key]);
  if (!safe && /^PDF_[A-Z_]+$/.test(key)) safe = new ServiceError(key, 422, key.replaceAll('_', ' ').toLowerCase());
  safe ??= new ServiceError('SOURCE_ERROR', 502, 'The service could not complete this request. Please retry.');
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (safe.status === 429 || safe.details.retryAfter) headers['Retry-After'] = String(safe.details.retryAfter ?? 60);
  return NextResponse.json({ error: { code: safe.code, message: safe.message, action: safe.details.action } }, {
    status: safe.status,
    headers,
  });
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
