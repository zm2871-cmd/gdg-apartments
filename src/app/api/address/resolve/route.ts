import { z } from 'zod';
import type { Identity } from '@/lib/domain';
import { geocode, reconcile } from '@/lib/nyc/geocode';
import { protect } from '@/lib/rate-limit';
import { remember } from '@/lib/reports';
import { failure, guard, json, ServiceError } from '@/lib/security';

const resolving = new Map<string, Promise<Identity>>();

function resolveAddress(query: string) {
  const key = query.toLowerCase();
  const pending = resolving.get(key);
  if (pending) return pending;
  const signal = AbortSignal.timeout(20_000);
  const resolve = async () => {
    const matches = await geocode(query, true, signal);
    const selected = matches.find(match => match.address.toLowerCase() === key);
    if (!selected) throw new ServiceError('NO_EXACT_MATCH', 404, 'Select a complete NYC address from the suggestions.');
    return remember(await reconcile(selected, signal));
  };
  const result = resolve().finally(() => resolving.delete(key));
  resolving.set(key, result);
  return result;
}

export async function GET(req: Request) {
  try {
    guard(req);
    const query = z.string().trim().min(3).max(120).parse(new URL(req.url).searchParams.get('q'));
    await protect(req, 'address-resolve', { cost: 9 });
    return json(await resolveAddress(query));
  } catch (error) {
    return failure(error);
  }
}
