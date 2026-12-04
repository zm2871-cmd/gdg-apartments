import { listNeighborhoods } from '@/lib/discovery/engine';
import { protect, verifiedRateUser } from '@/lib/rate-limit';
import { failure, guard, json } from '@/lib/security';

export async function GET(request: Request) {
  try {
    guard(request);
    const userId = await verifiedRateUser(request);
    await protect(request, 'map', {userId, cost: 0});
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
    const areas = await listNeighborhoods(signal, cost => protect(request, 'map-source', {userId, cost}));
    return json({ areas });
  } catch (error) { return failure(error); }
}
