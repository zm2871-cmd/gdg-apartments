import 'server-only';
import { after } from 'next/server';
import { z } from 'zod';
import { type Identity, type Report, identitySchema } from './domain';
import { demoReport } from './demo';
import { adapters } from './nyc/adapters';
import { reconcile } from './nyc/geocode';
import { score } from './scoring';
import { admin } from './db';
import { protect, verifiedRateUser } from './rate-limit';
import { SharedOperations } from './shared-operations';
import featured from '../../shared/featured-properties.json';

export const reportIdSchema = z.string().regex(/^(nyc-[a-f0-9]{24}|demo-[123])$/);
const ttl = 15 * 60_000;
type CachedReport = { report: Report; expires: number };
const state = globalThis as typeof globalThis & {
  aptIdentities?: Map<string, Identity>;
  aptReports?: Map<string, CachedReport>;
};
const identities = state.aptIdentities ??= new Map<string, Identity>();
const cache = state.aptReports ??= new Map<string, CachedReport>();
const inFlight = new SharedOperations<Report | null>();

function cacheReport(id: string, entry: CachedReport) {
  cache.delete(id);
  cache.set(id, entry);
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
}

function rememberLocally(identity: Identity) {
  identities.set(identity.id, identity);
  if (identities.size > 1000) identities.delete(identities.keys().next().value!);
}

export async function remember(identity: Identity) {
  rememberLocally(identity);
  const db = admin();
  if (db) {
    const { error } = await db.from('buildings').upsert({
      id: identity.id,
      canonical_address: identity.address,
      identity,
      updated_at: new Date().toISOString(),
    }).abortSignal(AbortSignal.timeout(3000));
    if (error) throw new Error('PERSISTENCE_UNAVAILABLE');
  }
  return identity;
}

export async function getIdentity(id: string) {
  if (identities.has(id)) return identities.get(id)!;
  const featuredIdentity = identitySchema.safeParse(featured.find(entry => entry.identity.id === id)?.identity);
  const db = admin();
  if (!db) return featuredIdentity.data ?? null;
  const { data, error } = await db.from('buildings').select('identity').eq('id', id)
    .abortSignal(AbortSignal.timeout(3000)).maybeSingle();
  if (error) throw new Error('PERSISTENCE_UNAVAILABLE');
  const parsed = identitySchema.safeParse(data?.identity);
  if (parsed.success) return parsed.data;
  return featuredIdentity.success ? remember(featuredIdentity.data) : null;
}

async function cachedReport(id: string): Promise<CachedReport | undefined> {
  const memory = cache.get(id);
  if (memory && memory.expires > Date.now()) {
    cacheReport(id, memory);
    return memory;
  }
  const db = admin();
  if (db) {
    // Identity rides along so a rebuild does not need a second round trip in getIdentity.
    const { data } = await db.from('buildings').select('identity,report').eq('id', id)
      .abortSignal(AbortSignal.timeout(3000)).maybeSingle();
    const identity = identitySchema.safeParse(data?.identity);
    if (identity.success && !identities.has(id)) rememberLocally(identity.data);
    if (data?.report) {
      const expires = Date.parse(data.report.checkedAt) + ttl;
      if (Number.isFinite(expires) && expires > (memory?.expires ?? 0)) {
        const entry = { report: data.report as Report, expires };
        cacheReport(id, entry);
        return entry;
      }
    }
  }
  return memory;
}

async function collectReport(id: string, previous: CachedReport | undefined, parentSignal: AbortSignal): Promise<Report | null> {
  const initial = await getIdentity(id);
  if (!initial) return null;
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(25_000)]);
  const identity = await reconcile(initial, signal);
  const results = await Promise.all(adapters.map(adapter => adapter.fetchForBuilding(identity, signal)));
  parentSignal.throwIfAborted();
  const records = results.flatMap(result => result.coverage.status === 'error' && previous
    ? previous.report.records.filter(record => record.source === result.coverage.source)
    : result.records);
  const coverage = results.map(({ coverage }) => {
    if (coverage.status !== 'error') return coverage;
    const fallback = previous?.report.coverage.find(item => item.source === coverage.source);
    return fallback && ['ok', 'truncated', 'stale'].includes(fallback.status)
      ? { ...fallback, status: 'stale' as const, message: 'Source unavailable; showing previously retrieved records. Last successful check shown.' }
      : coverage;
  });
  const report: Report = { identity, records, coverage, scores: score(records), checkedAt: new Date().toISOString(), demo: false };
  cacheReport(id, { report, expires: Date.now() + ttl });
  const db = admin();
  if (db) {
    await db.from('buildings').update({ identity, report, updated_at: report.checkedAt }).eq('id', id)
      .abortSignal(AbortSignal.timeout(3000));
  }
  return report;
}

function reloadReport(id: string, previous?: CachedReport, signal?: AbortSignal) {
  return inFlight.run(id, operationSignal => collectReport(id, previous, operationSignal), signal);
}

function syntheticReport(id: string) {
  return process.env.DEMO_MODE === 'false' ? null : demoReport(id);
}

// Trusted, scheduled ingestion shares the report cache and in-flight lookups.
export async function getReport(id: string, refresh = false, signal?: AbortSignal): Promise<Report | null> {
  if (id.startsWith('demo-')) return syntheticReport(id);
  const cached = await cachedReport(id);
  if (refresh || !cached) return reloadReport(id, cached, signal);
  // Stale-while-revalidate: answer with the last report now and rebuild after the response, so only a building's first view waits on the city APIs.
  if (cached.expires <= Date.now()) after(() => reloadReport(id, cached).then(() => undefined, () => undefined));
  return cached.report;
}

export async function getProtectedReports(req: Request, ids: string[]) {
  const fixture = ids.every(id => id.startsWith('demo-'));
  const userId = await verifiedRateUser(req);
  await protect(req, 'report-entry', { userId, fixture, units: ids.length, cost: 0 });
  const entries = await Promise.all(ids.map(async id => id.startsWith('demo-')
    ? { id, fresh: true, report: syntheticReport(id), previous: undefined }
    : { id, ...await lookup(id) }));
  const missing = entries.filter(entry => !entry.fresh).length;
  const cached = entries.length - missing;
  if (cached) await protect(req, 'cached-report', { userId, fixture, units: cached, cost: cached });
  if (missing) await protect(req, 'uncached-report', { userId, units: missing, cost: missing * 42 });
  return Promise.all(entries.map(entry => entry.fresh ? entry.report : reloadReport(entry.id, entry.previous, req.signal)));
}

async function lookup(id: string) {
  const previous = await cachedReport(id);
  const fresh = Boolean(previous && previous.expires > Date.now());
  return { previous, fresh, report: previous?.report ?? null };
}

export function trends(report: Report, months: number) {
  const now = new Date();
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + index + 1, 1));
    const month = date.toISOString().slice(0, 7);
    return { month, count: report.records.filter(record => record.date.startsWith(month)).length };
  });
}
