import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const clients = vi.hoisted(() => ({
  bearer: vi.fn(),
  cookie: vi.fn(),
  getBearerUser: vi.fn(),
  getCookieUser: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: clients.bearer }));
vi.mock('@supabase/ssr', () => ({ createServerClient: clients.cookie }));

import { requireUser } from '../../src/lib/db';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://housing.example.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key');
  clients.bearer.mockReturnValue({ auth: { getUser: clients.getBearerUser } });
  clients.cookie.mockReturnValue({ auth: { getUser: clients.getCookieUser } });
});

afterEach(() => vi.unstubAllEnvs());

it('uses the verified OAuth token for both user lookup and row-level database access', async () => {
  const user = { id: 'oauth-renter' };
  clients.getBearerUser.mockResolvedValue({ data: { user }, error: null });
  const request = new Request('http://localhost/api/saved', {
    headers: { Authorization: 'Bearer test-access-token', Cookie: 'legacy=cookie' },
  });

  const result = await requireUser(request);
  expect(result).toEqual({ db: clients.bearer.mock.results[0].value, user });
  expect(clients.getBearerUser).toHaveBeenCalledWith('test-access-token');
  expect(clients.bearer).toHaveBeenCalledWith(
    'https://housing.example.test',
    'test-public-key',
    expect.objectContaining({ global: { headers: { Authorization: 'Bearer test-access-token' } } }),
  );
  expect(clients.cookie).not.toHaveBeenCalled();
});

it('rejects unverified or malformed authorization without falling back to a cookie', async () => {
  clients.getBearerUser.mockResolvedValue({ data: { user: null }, error: new Error('invalid token') });
  for (const authorization of ['Bearer expired-token', 'Basic unsupported']) {
    const request = new Request('http://localhost/api/account', { headers: { authorization } });
    await expect(requireUser(request)).rejects.toThrow('UNAUTHORIZED');
  }
  expect(clients.getBearerUser).toHaveBeenCalledTimes(1);
  expect(clients.cookie).not.toHaveBeenCalled();
});

it('preserves cookie authentication for requests without an Authorization header', async () => {
  const user = { id: 'email-renter' };
  clients.getCookieUser.mockResolvedValue({ data: { user }, error: null });
  const result = await requireUser(new Request('http://localhost/api/account'));
  expect(result.user).toEqual(user);
  expect(clients.bearer).not.toHaveBeenCalled();
});
