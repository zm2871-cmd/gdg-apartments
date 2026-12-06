import 'server-only';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { cookies } from 'next/headers';
import { requireUser, type session } from './db';
import type {User} from '@supabase/supabase-js';
import { limiterUnavailable, releaseLease, reserve, type Rule } from './rate-limit-store';
import { ServiceError } from './security';

const minute = 60;
const hour = 3600;
const day = 86_400;

// Counts are per window.
const policies = {
  autocomplete: [30, 60, minute],
  'address-resolve': [10, 20, minute],
  'report-entry': [80, 160, minute],
  'cached-report': [60, 120, minute],
  'uncached-report': [10, 20, minute],
  map: [60, 120, minute],
  'map-source': [300, 600, minute],
  'quick-discovery': [10, 30, hour],
  'comprehensive-discovery': [3, 10, hour],
  'discovery-source': [200, 600, hour],
  advisor: [10, 30, hour],
  // Match shortlist's visitor cap; the authenticated UTC-day RPC remains authoritative.
  shortlist: [5, 10, hour],
  summary: [15, 40, hour],
  // Registration lookups: a few city queries each, cached for a day per building.
  landlord: [30, 90, hour],
  // One street-centerline query when a renter opens Street View; cached per building.
  'street-view': [60, 120, hour],
  login: [5, 5, 5 * minute],
  register: [5, 5, hour],
  recover: [3, 3, hour],
  verify: [5, 5, 15 * minute],
  'verification-resend-minute': [1, 1, minute],
  'verification-resend-hour': [3, 3, hour],
  oauth: [10, 10, 5 * minute],
  saved: [30, 60, minute],
  account: [30, 60, minute],
  'lease-upload': [5, 5, hour],
  'lease-analysis': [10, 10, hour],
} as const;

export type Service = keyof typeof policies;
export type Protection = {
  /** The caller may pass only an already verified user ID, or null to skip session verification. */
  userId?: string | null;
  /** A normalized application scope (for example an email address for authentication). */
  subject?: string;
  /** Amount of shared upstream or compute budget to reserve. */
  cost?: number;
  /** Number of individual calls represented by a batched endpoint. */
  units?: number;
  concurrency?: boolean;
  /** Set only when serving a synthetic fixture which cannot call an external resource. */
  fixture?: boolean;
};

const secretInDevelopment = randomBytes(32);
const anonymousCookie = 'hs_rate';
type VerifiedAccount = {db: NonNullable<Awaited<ReturnType<typeof session>>>; user: User};
const verifiedRequests = new WeakMap<Request, Promise<VerifiedAccount | null>>();

function setting(name: string, fallback: number, min = 1, max = 10_000_000) {
  const env = process.env[`RATE_LIMIT_${name}`];
  if (env === undefined || env === '') return fallback;
  const value = Number(env);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw limiterUnavailable();
  return value;
}

function digest(value: string, fixture = false) {
  const secret = process.env.RATE_LIMIT_HASH_SECRET;
  const local = process.env.NODE_ENV !== 'production' || (fixture && process.env.RATE_LIMIT_DEMO_ONLY === 'true');
  if ((secret?.length ?? 0) < 32 && !local) throw limiterUnavailable();
  return createHmac('sha256', secret || secretInDevelopment).update(value).digest('hex');
}

export function trustedClientIp(req: Request) {
  const header = process.env.RATE_LIMIT_TRUSTED_IP_HEADER || (process.env.VERCEL === '1' ? 'x-vercel-forwarded-for' : undefined);
  if (!header) return null;
  const raw = req.headers.get(header)?.trim();
  if (!raw || raw.includes('%') || !isIP(raw)) return null;
  if (isIP(raw) === 4) return raw;
  const normalized = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
  const mapped = normalized.match(/^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/);
  if (!mapped) return normalized;
  return mapped.slice(1).flatMap(part => {
    const value = Number.parseInt(part, 16);
    return [value >>> 8, value & 255];
  }).join('.');
}

function ipNetwork(ip: string | null) {
  if (!ip || isIP(ip) === 4) return ip;
  const [leading, trailing] = ip.split('::');
  const left = leading ? leading.split(':') : [];
  const right = trailing ? trailing.split(':') : [];
  const padded = trailing === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  // Group IPv6 privacy addresses from the same subnet in the broader network budget.
  return `${padded.slice(0, 4).join(':')}::/64`;
}

function scope(value: string, fixture = false) {
  return digest(`${process.env.RATE_LIMIT_NAMESPACE || 'heart-stone-hub'}|${value}`, fixture);
}

async function anonymousId(req: Request, fixture: boolean) {
  const now = Math.floor(Date.now() / 1000);
  const raw = req.headers.get('cookie')?.match(/(?:^|;\s*)hs_rate=([^;]+)/)?.[1];
  const match = raw?.match(/^([0-9a-f]{32})\.(\d{10})\.([0-9a-f]{64})$/);
  if (match) {
    const [, id, expiry, signature] = match;
    const signed = Buffer.from(scope(`signature:${id}.${expiry}`, fixture), 'hex');
    if (Number(expiry) > now && Number(expiry) <= now + day
      && timingSafeEqual(Buffer.from(signature, 'hex'), signed)) return id;
  }

  try {
    const jar = await cookies();
    const id = randomBytes(16).toString('hex');
    const value = `${id}.${now + day}`;
    jar.set(anonymousCookie, `${value}.${scope(`signature:${value}`, fixture)}`, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: day,
    });
  } catch {
    // Background and server-component callers may be unable to set a response cookie.
  }
  // A freshly minted ID cannot add an allowance before a browser accepts it.
  return null;
}

async function checkRateUser(req: Request): Promise<VerifiedAccount | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || (!req.headers.has('authorization') &&
    !/(?:^|;\s*)sb-[\w-]+-auth-token(?:\.\d+)?=/.test(req.headers.get('cookie') ?? ''))) return null;
  const network = ipNetwork(trustedClientIp(req)) ?? 'unavailable';
  const check = await reserve({
    rules: [
      { key: scope(`session-check:${network}`), window: minute, max: setting('SESSION_NETWORK', 300), charge: 1 },
      { key: scope('session-check:global'), window: minute, max: setting('SESSION_GLOBAL', 3000), charge: 1 },
    ],
  });
  if (check.status !== 'accepted') throw quotaError(check.retryAfter);
  try {
    const account = await requireUser(req);
    return account.user.email_confirmed_at && !account.user.is_anonymous ? account : null;
  } catch (error) {
    if (error instanceof Error && ['UNAUTHORIZED','AUTH_UNAVAILABLE'].includes(error.message)) return null;
    throw error;
  }
}

function verifiedAccount(req: Request) {
  const previous = verifiedRequests.get(req);
  if (previous) return previous;
  const result = checkRateUser(req);
  verifiedRequests.set(req, result);
  return result;
}

export async function verifiedRateUser(req: Request) {
  return (await verifiedAccount(req))?.user.id ?? null;
}

export async function requireRateAccount(req: Request) {
  const account = await verifiedAccount(req);
  if (!account) throw new Error('UNAUTHORIZED');
  const expected = req.headers.get('x-hearthstone-account');
  if (expected && expected !== account.user.id) throw new Error('FORBIDDEN');
  return account;
}

function quotaError(retryAfter?: number) {
  const seconds = retryAfter ?? 60;
  const duration = seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} sec`;
  return new ServiceError('RATE_LIMIT', 429, `Too many requests. Try again in ${duration}.`, { retryAfter: seconds });
}

const noLease = async () => {};

export async function protect(req: Request, service: Service, options: Protection = {}) {
  const fixture = options.fixture ?? false;
  const userId = options.userId === undefined ? await verifiedRateUser(req) : options.userId;
  const signedId = userId ? null : await anonymousId(req, fixture);
  const network = ipNetwork(trustedClientIp(req)) ?? 'unavailable';
  const identity = userId ? `account:${userId}` : signedId ? `guest:${signedId}` : `network:${network}`;
  const envService = service.toUpperCase().replaceAll('-', '_');
  const [guest, member, defaultWindow] = policies[service];
  const max = userId ? setting(`${envService}_MEMBER`, member) : setting(`${envService}_GUEST`, guest);
  const window = setting(`${envService}_WINDOW`, defaultWindow, 1, day);
  const charge = options.units ?? 1;
  const cost = options.cost ?? charge;
  if (!Number.isSafeInteger(charge) || !Number.isSafeInteger(cost) || charge < 1 || cost < 0) throw limiterUnavailable();
  const scoped = (key: string) => scope(key, fixture);

  const rules: Rule[] = [
    { key: scoped(`${service}:${identity}`), window, max, charge, cooldown: true },
    { key: scoped(`${service}:global`), window, max: setting(`${envService}_GLOBAL`, Math.max(guest * 100, 300)), charge },
  ];
  if (options.subject) {
    rules.push({ key: scoped(`${service}:subject:${options.subject}`), window, max, charge, cooldown: true });
  }
  const multiplier = setting('NETWORK_MULTIPLIER', 8, 2);
  const ipMax = setting(`${envService}_GUEST`, guest) * multiplier;
  rules.push({
    key: scoped(`${service}:shared-network:${network}`),
    window, max: ipMax, charge,
  });
  if (cost > 0 && !fixture) {
    rules.push({ key: scoped('infrastructure:global'), window: minute, max: setting('GLOBAL_PER_MINUTE', 1000), charge: cost });
  }
  const lease = options.concurrency ? {
    id: randomUUID(),
    ttl: setting('DISCOVERY_LEASE_SECONDS', 180, 60, 900),
    slots: [
      { key: scoped(`discovery:concurrency:${identity}`), max: userId ? setting('DISCOVERY_CONCURRENT_MEMBER', 2) : setting('DISCOVERY_CONCURRENT_GUEST', 1) },
      { key: scoped(`discovery:concurrency-network:${network}`), max: setting('DISCOVERY_CONCURRENT_NETWORK', 16) },
      { key: scoped('discovery:concurrency-global'), max: setting('DISCOVERY_CONCURRENT_GLOBAL', 25) },
    ],
  } : undefined;
  const decision = await reserve({ rules, lease }, fixture);
  if (decision.status !== 'accepted') throw quotaError(decision.retryAfter);
  return lease ? () => releaseLease(lease.id, fixture) : noLease;
}
