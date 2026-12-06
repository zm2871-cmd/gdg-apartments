import {beforeEach, describe, expect, it, vi} from 'vitest';
import {authSchema, isRecentRecovery, safeDestination, saveSchema} from '@/lib/auth-flow';
import {ServiceError} from '@/lib/security';

const {auth, protect, claimCaptchaToken, verifyTurnstile} = vi.hoisted(() => ({
  auth: {
    getClaims: vi.fn(), updateUser: vi.fn(), signUp: vi.fn(), signOut: vi.fn(), verifyOtp: vi.fn(),
    resend: vi.fn(), signInWithOAuth: vi.fn(), exchangeCodeForSession: vi.fn(), signInWithPassword: vi.fn(),
  },
  protect: vi.fn(), claimCaptchaToken: vi.fn(), verifyTurnstile: vi.fn(),
}));
vi.mock('@/lib/db', () => ({session: async () => ({auth})}));
vi.mock('@/lib/rate-limit', () => ({protect, claimCaptchaToken, verifyTurnstile}));
import {POST} from '@/app/api/auth/route';
import {GET as callback} from '@/app/auth/callback/route';

const email = 'renter@example.com';
const password = 'Sky!wave';
const authUser = {email_confirmed_at: '2026-12-03T12:00:00Z', is_anonymous: false};
const request = (data: Record<string, unknown>) => new Request('https://home.example/api/auth', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data),
});
const recoveryClaims = () => {
  const now = Math.floor(Date.now() / 1000);
  return {sub: 'authenticated-user', exp: now + 3600, amr: [{method: 'recovery', timestamp: now}]};
};

describe('authentication and intended saves', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'synthetic-test-site-key');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://home.example');
  });

  it.each(['//outside.invalid', '/\\outside.invalid', 'https://outside.invalid', '/auth/callback?next=/saved', '/api/auth', '/%2F%2Foutside.invalid'])(
    'blocks an unsafe callback destination %s', value => expect(safeDestination(value)).toBe('/account'),
  );

  it('preserves an allowlisted destination including query and fragment', () => {
    expect(safeDestination('/discover?sample=true#results')).toBe('/discover?sample=true#results');
  });

  it.each(['register', 'update'])('enforces the same password policy for %s', action => {
    const valid = (value: string, confirmation = value) =>
      authSchema.safeParse({action, email, password: value, confirmation}).success;
    expect(valid(password)).toBe(true);
    expect(valid('Aa!' + 'x'.repeat(61))).toBe(true);
    expect(valid('Sky!wav')).toBe(false);
    expect(valid('sky!wave')).toBe(false);
    expect(valid('SKY!WAVE')).toBe(false);
    expect(valid('Sky wave')).toBe(false);
    expect(valid('Aa!' + '🔑'.repeat(18))).toBe(false);
    expect(valid(password, 'Sea!wave')).toBe(false);
  });

  it('accepts existing passwords during sign-in', () => {
    expect(authSchema.safeParse({action: 'login', email, password: 'oldpass'}).success).toBe(true);
  });

  it('uses Supabase-confirmed signup with a one-time verification step and bounded provider token', async () => {
    auth.signUp.mockResolvedValue({data: {session: null}, error: null});
    const response = await POST(request({action: 'register', email, password, confirmation: password, captcha: 'test-token'}));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({message: expect.stringContaining('confirmation link or a six-digit code')});
    expect(claimCaptchaToken).toHaveBeenCalledWith(expect.any(Request), 'test-token', 'register');
    expect(auth.signUp).toHaveBeenCalledWith({email, password, options: {
      captchaToken: 'test-token', emailRedirectTo: 'https://home.example/auth/callback?next=%2F',
    }});
  });

  it('requires the signup OTP and application-verified CAPTCHA before returning to the original page', async () => {
    auth.verifyOtp.mockResolvedValue({data: {user: authUser, session: {}}, error: null});
    const response = await POST(request({action: 'verify', email, code: '012345', captcha: 'test-token', destination: '/map#area'}));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({destination: '/map#area'});
    expect(verifyTurnstile).toHaveBeenCalledWith(expect.any(Request), 'test-token', 'verify');
    expect(auth.verifyOtp).toHaveBeenCalledWith({email, token: '012345', type: 'email'});
  });

  it.each(['otp_expired', 'validation_failed'])('reports an unusable code without revealing account existence (%s)', async code => {
    auth.verifyOtp.mockResolvedValue({data: {user: null, session: null}, error: {code}});
    const response = await POST(request({action: 'verify', email, code: '012345', captcha: 'test-token'}));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({error: {code: 'CODE_INVALID', message: expect.stringContaining('expired')}});
  });

  it('rejects CAPTCHA failure before starting verification', async () => {
    verifyTurnstile.mockRejectedValue(new ServiceError('CAPTCHA_INVALID', 403, 'Try again.'));
    const response = await POST(request({action: 'verify', email, code: '012345', captcha: 'replayed'}));
    expect(response.status).toBe(403);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('honors both resend windows and the limiter’s Retry-After response', async () => {
    protect.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ServiceError('RATE_LIMIT', 429, 'Try later.', {retryAfter: 1200}));
    const response = await POST(request({action: 'resend', email, captcha: 'test-token'}));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('1200');
    expect(protect.mock.calls.map(call => call[1])).toEqual(['verification-resend-minute', 'verification-resend-hour']);
    expect(auth.resend).not.toHaveBeenCalled();
  });

  it('keeps the requested destination when resending the signup email', async () => {
    auth.resend.mockResolvedValue({error: null});
    const response = await POST(request({action: 'resend', email, captcha: 'test-token', destination: '/saved'}));
    expect(response.status).toBe(200);
    expect(auth.resend).toHaveBeenCalledWith({type: 'signup', email, options: {
      captchaToken: 'test-token', emailRedirectTo: 'https://home.example/auth/callback?next=%2Fsaved',
    }});
  });

  it('uses the callback flow ID to select the matching PKCE verifier', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({data: {user: authUser}, error: null});
    auth.getClaims.mockResolvedValue({data: {claims: {}}, error: null});
    const response = await callback(new Request('https://home.example/auth/callback?code=fake&sb_flow_id=signup-flow&next=/saved'));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('fake', {flowId: 'signup-flow'});
    expect(response.headers.get('Location')).toBe('https://home.example/saved');
  });

  it('uses a single Google PKCE flow for account creation and sign-in', async () => {
    auth.signInWithOAuth.mockResolvedValue({data: {url: 'https://auth.example/authorize'}, error: null});
    const response = await POST(request({action: 'oauth', destination: '/compare?ids=demo-1,demo-2'}));
    expect(response.status).toBe(200);
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google', options: {redirectTo: expect.stringContaining('next=%2Fcompare'), skipBrowserRedirect: true},
    });
    auth.exchangeCodeForSession.mockResolvedValue({data: {user: authUser}, error: null});
    auth.getClaims.mockResolvedValue({data: {claims: {}}, error: null});
    const result = await callback(new Request('https://forwarded.invalid/auth/callback?code=fake&next=/saved'));
    expect(result.headers.get('Location')).toBe('https://home.example/saved');
    expect(result.headers.get('Cache-Control')).toContain('no-store');
  });

  it('separates the signed recovery flow from ordinary login and limits it in time', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({data: {user: authUser}, error: null});
    auth.getClaims.mockResolvedValue({data: {claims: recoveryClaims()}, error: null});
    const response = await callback(new Request('https://home.example/auth/callback?code=fake&next=/map'));
    expect(response.headers.get('Location')).toContain('mode=update');
    auth.getClaims.mockResolvedValue({data: {claims: {}}, error: null});
    expect((await POST(request({action: 'update', password, confirmation: password}))).status).toBe(401);
    expect(isRecentRecovery(recoveryClaims(), Date.now() / 1000 + 3601)).toBe(false);
  });

  it('validates intended save cardinality and an idempotency key', () => {
    const id = 'nyc-' + 'a'.repeat(24);
    expect(saveSchema.safeParse({kind: 'building', ids: [id], operation: '11111111-2222-4333-8888-555555555555'}).success).toBe(true);
    expect(saveSchema.safeParse({kind: 'comparison', ids: [id, id]}).success).toBe(false);
    expect(saveSchema.safeParse({kind: 'building', ids: ['demo-1']}).success).toBe(false);
  });
});
