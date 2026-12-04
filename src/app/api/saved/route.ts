import {z} from 'zod';
import {saveSchema, buildingId} from '@/lib/auth-flow';
import {configured} from '@/lib/db';
import {protect, requireRateAccount} from '@/lib/rate-limit';
import {guard, json, failure, readJson} from '@/lib/security';

async function owner(req: Request) {
  guard(req);
  if (!configured()) throw new Error('UNAUTHORIZED');
  const account = await requireRateAccount(req);
  await protect(req, 'saved', {userId: account.user.id});
  return account;
}

export async function GET(req: Request) {
  try {
    const {db, user} = await owner(req);
    const [buildings, comparisons] = await Promise.all([
      db.from('saved_buildings').select('building_id, buildings(canonical_address)').eq('owner_id', user.id),
      db.from('saved_comparisons').select('id, name, building_ids').eq('owner_id', user.id),
    ]);
    if (buildings.error || comparisons.error) throw new Error('PERSISTENCE_UNAVAILABLE');
    return json({buildings: buildings.data, comparisons: comparisons.data});
  } catch (error) { return failure(error); }
}

export async function POST(req: Request) {
  try {
    const {db, user} = await owner(req);
    const input = saveSchema.parse(await readJson(req));
    if (input.kind === 'comparison') {
      const found = await db.from('buildings').select('id').in('id', input.ids);
      if (found.error) throw new Error('PERSISTENCE_UNAVAILABLE');
      if (found.data.length !== input.ids.length) throw new Error('NOT_FOUND');
    }
    const result = input.kind === 'building'
      ? await db.from('saved_buildings').upsert({owner_id: user.id, building_id: input.ids[0]}, {onConflict: 'owner_id,building_id', ignoreDuplicates: true})
      : await db.from('saved_comparisons').upsert({
        owner_id: user.id, building_ids: input.ids, name: input.name, operation: input.operation ?? null,
      }, {onConflict: 'owner_id,operation', ignoreDuplicates: true});
    if (result.error?.code === '23503') throw new Error('NOT_FOUND');
    if (result.error) throw new Error('PERSISTENCE_UNAVAILABLE');
    return json({saved: true});
  } catch (error) { return failure(error); }
}

export async function DELETE(req: Request) {
  try {
    const {db, user} = await owner(req);
    const input = z.discriminatedUnion('kind', [
      z.object({kind: z.literal('building'), id: buildingId}),
      z.object({kind: z.literal('comparison'), id: z.uuid()}),
    ]).parse(await readJson(req));
    const result = await db.from(input.kind === 'building' ? 'saved_buildings' : 'saved_comparisons')
      .delete().eq('owner_id', user.id).eq(input.kind === 'building' ? 'building_id' : 'id', input.id);
    if (result.error) throw new Error('PERSISTENCE_UNAVAILABLE');
    return json({deleted: true});
  } catch (error) { return failure(error); }
}
