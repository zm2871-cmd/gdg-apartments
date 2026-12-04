import 'server-only';
import { z } from 'zod';
import { admin, configured } from './db';
import { ServiceError } from './security';

export type Rule = {
  key: string;
  window: number;
  max: number;
  charge: number;
  challenge?: number;
  cooldown?: boolean;
};

export type Slot = { key: string; max: number };
export type Reservation = {
  rules: Rule[];
  challenged?: boolean;
  lease?: { id: string; ttl: number; slots: Slot[] };
};

const decisionSchema = z.object({
  status: z.enum(['accepted', 'limited', 'challenge']),
  retryAfter: z.number().int().positive().optional(),
});
type Decision = z.infer<typeof decisionSchema>;

export function limiterUnavailable() {
  return new ServiceError('RATE_LIMIT_UNAVAILABLE', 503, 'Request protection is temporarily unavailable. Please try again.', { retryAfter: 30 });
}

type Counter = { count: number; rejected: number; expires: number; blocked: number; strikesExpire: number };
type ActiveLease = { until: number; slots: Slot[] };
const counters = new Map<string, Counter>();
const leases = new Map<string, ActiveLease>();

function localReserve({ rules, challenged, lease }: Reservation): Decision {
  const now = Date.now();
  if (counters.size >= 10_000) {
    for (const [key, counter] of counters) {
      if (Math.max(counter.expires, counter.blocked, counter.strikesExpire) <= now) counters.delete(key);
    }
    if (counters.size >= 10_000) throw limiterUnavailable();
  }
  if (lease) {
    for (const [id, current] of leases) if (current.until <= now) leases.delete(id);
    for (const slot of lease.slots) {
      const active = [...leases.values()].filter(item => item.slots.some(used => used.key === slot.key));
      if (active.length >= slot.max) {
        return { status: 'limited', retryAfter: Math.max(1, Math.ceil((Math.min(...active.map(item => item.until)) - now) / 1000)) };
      }
    }
  }
  const bundles = rules.map(rule => {
    const previous = counters.get(rule.key);
    const counter = {
      count: previous && previous.expires > now ? previous.count : 0,
      expires: previous && previous.expires > now ? previous.expires : now + rule.window * 1000,
      rejected: previous && previous.strikesExpire > now ? previous.rejected : 0,
      strikesExpire: previous?.strikesExpire ?? 0,
      blocked: previous?.blocked ?? 0,
    };
    return { rule, counter };
  });
  let retryAfter = 0;
  for (const { rule, counter } of bundles) {
    if (counter.blocked <= now && counter.count + rule.charge <= rule.max) continue;
    if (rule.cooldown && counter.blocked <= now) {
      counter.rejected++;
      counter.strikesExpire = now + 3_600_000;
      if (counter.rejected >= 3) {
        const cooldown = Math.min(1800, 30 * 2 ** Math.floor((counter.rejected - 3) / 3));
        counter.blocked = now + cooldown * 1000;
      }
      counters.set(rule.key, counter);
    }
    retryAfter = Math.max(retryAfter, 1, Math.ceil((Math.max(counter.expires, counter.blocked) - now) / 1000));
  }
  if (retryAfter) return { status: 'limited', retryAfter };
  if (!challenged && bundles.some(({ rule, counter }) => rule.challenge && counter.count >= rule.challenge)) {
    return { status: 'challenge' };
  }
  for (const { rule, counter } of bundles) {
    counter.count += rule.charge;
    counters.set(rule.key, counter);
  }
  if (lease) leases.set(lease.id, { until: now + lease.ttl * 1000, slots: lease.slots });
  return { status: 'accepted' };
}

function localStoreAllowed(fixture: boolean) {
  return !configured() && (process.env.NODE_ENV !== 'production'
    || (fixture && process.env.RATE_LIMIT_DEMO_ONLY === 'true'));
}

export async function reserve(request: Reservation, fixture = false): Promise<Decision> {
  const db = admin();
  if (!db) {
    if (localStoreAllowed(fixture)) return localReserve(request);
    throw limiterUnavailable();
  }
  const { data, error } = await db.rpc('reserve_service_budget', {
    rules: request.rules,
    challenge_passed: request.challenged ?? false,
    lease_id: request.lease?.id ?? null,
    lease_ttl: request.lease?.ttl ?? 0,
    slots: request.lease?.slots ?? [],
  }).abortSignal(AbortSignal.timeout(3000));
  const result = decisionSchema.safeParse(data);
  if (error || !result.success) throw limiterUnavailable();
  return result.data;
}

export async function releaseLease(id: string, fixture = false) {
  const db = admin();
  if (!db) {
    if (localStoreAllowed(fixture)) leases.delete(id);
    return;
  }
  // A failed release leaves the hold in place only until its bounded expiration.
  await db.rpc('release_service_budget', { lease_id: id }).abortSignal(AbortSignal.timeout(3000));
}
