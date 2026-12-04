import {randomUUID} from 'node:crypto';
import {discoveryPreferencesSchema, discoveryProfileUpdateSchema} from '../../../../../shared/discovery-profile';
import {protect, requireRateAccount} from '@/lib/rate-limit';
import {failure, guard, json, readJson} from '@/lib/security';

async function account(req: Request) {
  guard(req);
  const verified = await requireRateAccount(req);
  await protect(req, 'account', {userId: verified.user.id});
  return verified;
}

async function profile(db: Awaited<ReturnType<typeof account>>['db'], id: string) {
  const {data, error} = await db.from('user_profiles').select('discovery_preferences,discovery_revision').eq('owner_id',id).maybeSingle();
  if (error) throw new Error('PERSISTENCE_UNAVAILABLE');
  const preferences = discoveryPreferencesSchema.safeParse(data?.discovery_preferences);
  return {preferences: preferences.success ? preferences.data : null, revision: data?.discovery_revision ?? null};
}

export async function GET(req: Request) {
  try {
    const {db,user} = await account(req);
    return json(await profile(db,user.id));
  } catch (error) { return failure(error); }
}

export async function PUT(req: Request) {
  try {
    const {db,user} = await account(req);
    const input = discoveryProfileUpdateSchema.parse(await readJson(req));
    const revision = randomUUID();
    const change = {discovery_preferences:input.preferences,discovery_revision:revision};
    const result = input.revision
      ? await db.from('user_profiles').update(change).eq('owner_id',user.id).eq('discovery_revision',input.revision).select('owner_id').maybeSingle()
      : await db.from('user_profiles').insert({owner_id:user.id,...change}).select('owner_id').single();
    if (result.error && result.error.code !== '23505') throw new Error('PERSISTENCE_UNAVAILABLE');
    if (!result.data) return json(await profile(db,user.id),409);
    return json({preferences:input.preferences,revision});
  } catch (error) { return failure(error); }
}
