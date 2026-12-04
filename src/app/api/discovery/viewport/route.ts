import { z } from 'zod';
import { resolveLot, viewport } from '@/lib/discovery/engine';
import { boundsSchema } from '@/lib/discovery/model';
import { protect, verifiedRateUser } from '@/lib/rate-limit';
import { failure, guard, json, readJson } from '@/lib/security';

const coordinate = z.string().trim().regex(/^-?\d+(?:\.\d+)?$/).transform(Number);
const queryBounds = z.tuple([coordinate, coordinate, coordinate, coordinate]).pipe(boundsSchema);

export async function GET(request: Request) {
  try {
    guard(request);
    const search = new URL(request.url).searchParams;
    const bounds = queryBounds.parse(search.get('bounds')?.split(',') ??
      ['west', 'south', 'east', 'north'].map(direction => search.get(direction)));
    const zoom = coordinate.pipe(z.number().min(0).max(24)).parse(search.get('zoom'));
    const sample = ['1', 'true'].includes(search.get('sample') ?? '');
    const userId = await verifiedRateUser(request);
    await protect(request, 'map', { userId, fixture: sample, cost: 0 });
    return json(await viewport(bounds, zoom, sample, request.signal, cost => protect(request, 'map-source', {userId, cost})));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    guard(request);
    const {bbl} = z.object({bbl: z.string().regex(/^[1-5]\d{9}$/)}).parse(await readJson(request, 1024));
    const userId = await verifiedRateUser(request);
    await protect(request, 'address-resolve', {userId, cost: 0});
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
    const reportId = await resolveLot(bbl, signal, cost => protect(request, 'map-source', {userId, cost}));
    if (!reportId) throw new Error('NOT_FOUND');
    return json({reportId});
  } catch (error) { return failure(error); }
}
