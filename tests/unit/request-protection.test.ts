import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimCaptchaToken, protect, trustedClientIp, verifyTurnstile } from '../../src/lib/rate-limit';
import { failure, guard, readJson } from '../../src/lib/security';
import { getProtectedReports, remember } from '../../src/lib/reports';

const origin = 'http://localhost:3000';
const request = (headers?: HeadersInit) => new Request(`${origin}/api/map`, { headers });

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  vi.stubEnv('RATE_LIMIT_NAMESPACE', randomUUID());
  vi.stubEnv('VERCEL', '');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('request budgets', () => {
  it('sends a positive Retry-After and ignores untrusted forwarding, identity, and cookie values', async () => {
    vi.stubEnv('RATE_LIMIT_AUTOCOMPLETE_GUEST', '2');
    const forged = (index: number) => request({
      'x-forwarded-for': `192.0.2.${index}`,
      'x-user-id': randomUUID(),
      cookie: `hs_rate=${randomUUID()}`,
    });
    await protect(forged(1), 'autocomplete');
    await protect(forged(2), 'autocomplete');
    const error = await protect(forged(3), 'autocomplete').catch(value => value);
    const response = failure(error);
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('trusts only the configured infrastructure header and normalizes single addresses', () => {
    vi.stubEnv('RATE_LIMIT_TRUSTED_IP_HEADER', 'x-platform-client-ip');
    expect(trustedClientIp(request({ 'x-forwarded-for': '192.0.2.1' }))).toBeNull();
    expect(trustedClientIp(request({ 'x-platform-client-ip': '192.0.2.1, 192.0.2.2' }))).toBeNull();
    expect(trustedClientIp(request({ 'x-platform-client-ip': '::ffff:192.0.2.1' }))).toBe('192.0.2.1');
    expect(trustedClientIp(request({ 'x-platform-client-ip': '2001:db8:00:0000::1' }))).toBe('2001:db8::1');
  });

  it('varies per-account limits and enforces a global cost limit before paid work', async () => {
    vi.stubEnv('RATE_LIMIT_MAP_MEMBER', '2');
    vi.stubEnv('RATE_LIMIT_GLOBAL_PER_MINUTE', '10');
    await protect(request(), 'map', { userId: 'verified-user-1', cost: 5 });
    await protect(request(), 'map', { userId: 'verified-user-2', cost: 5 });
    await expect(protect(request(), 'map', { userId: 'verified-user-3', cost: 1 }))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
    await protect(request(), 'map', { userId: 'verified-user-1', cost: 0 });
    await expect(protect(request(), 'map', { userId: 'verified-user-1', cost: 0 }))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
  });

  it('holds discovery concurrency across modes and releases the slot after cancellation', async () => {
    const release = await protect(request(), 'quick-discovery', { concurrency: true });
    await expect(protect(request(), 'comprehensive-discovery', { concurrency: true }))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
    await release();
    const releaseNext = await protect(request(), 'comprehensive-discovery', { concurrency: true });
    await releaseNext();
  });

  it('applies per-subject verification and resend quotas across different infrastructure IPs', async () => {
    vi.stubEnv('RATE_LIMIT_TRUSTED_IP_HEADER', 'x-platform-client-ip');
    const options = { userId: null, subject: 'sample@example.com' };
    for (let index = 1; index <= 5; index++) {
      await protect(request({ 'x-platform-client-ip': `192.0.2.${index}` }), 'verify', options);
    }
    await expect(protect(request({ 'x-platform-client-ip': '192.0.2.6' }), 'verify', options))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
    await protect(request({ 'x-platform-client-ip': '192.0.2.1' }), 'verification-resend-minute', options);
    await expect(protect(request({ 'x-platform-client-ip': '192.0.2.2' }), 'verification-resend-minute', options))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
    for (let index = 1; index <= 3; index++) {
      await protect(request({ 'x-platform-client-ip': `192.0.2.${index}` }), 'verification-resend-hour', options);
    }
    await expect(protect(request({ 'x-platform-client-ip': '192.0.2.4' }), 'verification-resend-hour', options))
      .rejects.toMatchObject({ code: 'RATE_LIMIT' });
  });

  it('escalates cooldowns across consecutive quota windows', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T09:00:00Z'));
    vi.stubEnv('RATE_LIMIT_MAP_GUEST', '1');
    vi.stubEnv('RATE_LIMIT_MAP_WINDOW', '10');
    await protect(request(), 'map');
    for (const retryAfter of [10, 10, 30]) {
      await expect(protect(request(), 'map')).rejects.toMatchObject({ details: { retryAfter } });
    }
    vi.advanceTimersByTime(30_000);
    await protect(request(), 'map');
    for (const retryAfter of [30, 30, 60]) {
      await expect(protect(request(), 'map')).rejects.toMatchObject({ details: { retryAfter } });
      vi.advanceTimersByTime(30_000);
      if (retryAfter === 30) await protect(request(), 'map');
    }
  });

  it('fails closed for live work without distributed protection in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RATE_LIMIT_DEMO_ONLY', 'true');
    const error = await protect(request(), 'map').catch(value => value);
    expect(failure(error).status).toBe(503);
    await expect(protect(request(), 'cached-report', { fixture: true })).resolves.toBeTypeOf('function');
  });
});

describe('Turnstile', () => {
  const secret = '1x0000000000000000000000000000000AA';

  function turnstile(overrides: Record<string, unknown> = {}) {
    return vi.fn().mockResolvedValue(Response.json({
      success: true,
      hostname: 'localhost',
      challenge_ts: new Date().toISOString(),
      action: 'oauth',
      ...overrides,
    }));
  }

  it('challenges suspicious OAuth starts and never trusts a client success indicator', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', secret);
    const network = turnstile();
    vi.stubGlobal('fetch', network);
    const options = { userId: null };
    await protect(request(), 'oauth', options);
    await protect(request(), 'oauth', options);
    const error = await protect(request({ 'x-captcha-complete': 'true' }), 'oauth', options).catch(value => value);
    expect(await failure(error).json()).toMatchObject({ error: { code: 'CAPTCHA_REQUIRED', action: 'oauth' } });
    expect(network).not.toHaveBeenCalled();
    await protect(request({ 'x-turnstile-token': 'provider-test-success' }), 'oauth', options);
    await expect(protect(request({ 'x-turnstile-token': 'provider-test-success' }), 'oauth', options))
      .rejects.toMatchObject({ code: 'CAPTCHA_INVALID' });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([
    { success: false },
    { action: 'verify' },
    { hostname: 'other.example' },
    { challenge_ts: '2020-01-01T00:00:00Z' },
  ])('rejects invalid provider results %j', async overrides => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', secret);
    vi.stubGlobal('fetch', turnstile(overrides));
    await expect(verifyTurnstile(request(), 'provider-test-failure', 'oauth'))
      .rejects.toMatchObject({ code: 'CAPTCHA_INVALID' });
  });

  it('allows only one concurrent redemption of a Supabase-bound token', async () => {
    const token = 'provider-replay-test';
    const results = await Promise.allSettled([
      claimCaptchaToken(request(), token, 'register'), claimCaptchaToken(request(), token, 'register'),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: 'CAPTCHA_INVALID' } });
  });
});

describe('public request boundary', () => {
  it('rejects cross-origin writes and over-limit bodies without Content-Length', async () => {
    expect(() => guard(new Request(`${origin}/api/compare`, {
      method: 'POST', headers: { origin: 'https://other.example' },
    }))).toThrow('FORBIDDEN');
    const oversized = new Request(`${origin}/api/compare`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify('x'.repeat(99)),
    });
    await expect(readJson(oversized, 50)).rejects.toMatchObject({ status: 413 });
  });

  it('coalesces concurrent public report lookups and reuses the report cache', async () => {
    const id = 'nyc-111111111111111111111111';
    await remember({ id, address: 'Example Court, Queens', borough: 'Queens', confidence: 'unverified', lat: 40.742, lng: -73.94 });
    const network = vi.fn(() => Promise.resolve(Response.json([])));
    vi.stubGlobal('fetch', network);
    const reports = await Promise.all([getProtectedReports(request(), [id]), getProtectedReports(request(), [id])]);
    expect(reports[0][0]).toBe(reports[1][0]);
    expect((await getProtectedReports(request(), [id]))[0]?.identity.id).toBe(id);
    expect(network).toHaveBeenCalledTimes(1);
  });
});

it('enforces shortlist five/hour visitor budget with trusted identities, UTC quota remaining a separate layer',async()=>{
  vi.stubEnv('RATE_LIMIT_TRUSTED_IP_HEADER','x-platform-client-ip');
  const req=new Request('http://localhost/api/ai/shortlist',{headers:{'x-platform-client-ip':'192.0.2.10'}});
  for(let i=0;i<5;i++)await protect(req,'shortlist',{userId:null,cost:0});
  await expect(protect(req,'shortlist',{userId:null,cost:0})).rejects.toMatchObject({code:'RATE_LIMIT'});
  const other=new Request('http://localhost/api/ai/shortlist',{headers:{'x-platform-client-ip':'198.51.100.10'}});
  await expect(protect(other,'shortlist',{userId:null,cost:0})).resolves.toBeTypeOf('function');
});
