import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { identitySchema, type Identity } from '../domain';
import { officialFetch, numeric } from '../nyc/client';
import { plutoCount } from '../nyc/sources';
import { boundsSchema, boroughCodes, type Bounds, type BoroughCode, type Neighborhood } from './model';
import { ExpiringCache, SharedOperations } from './operations';

export type Charge = (cost: number) => Promise<unknown>;
export type Lot = { identity: Identity; tract: string; neighborhood?: Neighborhood };
const rawRows = z.array(z.record(z.string(), z.unknown())).max(3000);
const lotCache = new ExpiringCache<Lot[]>(145, 15 * 60_000);
const lotOperations = new SharedOperations<Lot[]>();
const neighborhoodCache = new ExpiringCache<Map<string, Neighborhood>>(1, 24 * 60 * 60_000);
const neighborhoodOperations = new SharedOperations<Map<string, Neighborhood>>();

async function rows(dataset: '64uk-42ks' | 'hm78-6dwm', query: Record<string, string>, signal: AbortSignal) {
  const url = new URL('https://data.cityofnewyork.us/resource/' + dataset + '.json');
  url.search = new URLSearchParams(query).toString();
  return rawRows.parse(await officialFetch(url.toString(), signal));
}

const bblValue = (raw: unknown) => String(raw ?? '').replace(/\.0+$/, '');
const hasBuilding = '(numbldgs > 0 OR unitsres > 0)';
const fields = 'borough,bbl,address,latitude,longitude,unitsres,numbldgs,bct2020';
function parseLot(row: Record<string, unknown>): Lot[] {
  const bbl = bblValue(row.bbl);
  const borough = typeof row.borough === 'string' && Object.hasOwn(boroughCodes, row.borough)
    ? boroughCodes[row.borough as BoroughCode] : undefined;
  const address = typeof row.address === 'string' ? row.address.trim() : '';
  const residentialUnits = plutoCount(row.unitsres);
  const buildingCount = plutoCount(row.numbldgs);
  if (!/^[1-5]\d{9}$/.test(bbl) || !borough || !address || (!(residentialUnits ?? 0) && !(buildingCount ?? 0))) return [];
  const identity = identitySchema.safeParse({
    id: 'nyc-' + createHash('sha256').update('pluto:' + bbl).digest('hex').slice(0, 24),
    address: address + ', ' + borough + ', NY', borough, bbl,
    lat: Number(row.latitude), lng: Number(row.longitude), confidence: 'tax_lot',
    lotUnits: residentialUnits, lotBuildings: buildingCount,
  });
  if (!identity.success) return [];
  return [{ identity: identity.data, tract: bblValue(row.bct2020) }];
}

async function getLots(key: string, query: Record<string, string>, signal: AbortSignal, charge: Charge) {
  signal.throwIfAborted();
  const cached = lotCache.get(key);
  if (cached) return cached;
  return lotOperations.run(key, async operationSignal => {
    await charge(3);
    const result = (await rows('64uk-42ks', {$select: fields, ...query}, operationSignal)).flatMap(parseLot);
    lotCache.set(key, result);
    return result;
  }, signal);
}

export async function lotsIn(bounds: Bounds, limit: number, signal: AbortSignal, charge: Charge, borough?: BoroughCode, tracts?: string[]) {
  const [west, south, east, north] = boundsSchema.parse(bounds);
  const boroughFilter = borough && Object.hasOwn(boroughCodes, borough) ? ` AND borough='${borough}'` : '';
  const tractFilter = tracts?.length ? ' AND bct2020 in (' + tracts.map(value => "'" + numeric(value) + "'").join(',') + ')' : '';
  const where = `latitude between ${south} and ${north} AND longitude between ${west} and ${east} AND ${hasBuilding} AND address IS NOT NULL` + boroughFilter + tractFilter;
  const size = Math.max(1, Math.min(140, Math.floor(limit)));
  return getLots(JSON.stringify([where, size]), {$where: where, $limit: String(size), $order: 'bbl'}, signal, charge);
}

export async function lotByBbl(bbl: string, signal: AbortSignal, charge: Charge) {
  if (!/^[1-5]\d{9}$/.test(bbl)) return null;
  return (await getLots('bbl:' + bbl, {$where: `bbl=${bbl} AND ${hasBuilding}`, $limit: '1'}, signal, charge))[0] ?? null;
}

export async function tractNeighborhoods(signal: AbortSignal, charge: Charge) {
  signal.throwIfAborted();
  const cached = neighborhoodCache.get('tract-nta');
  if (cached) return cached;
  return neighborhoodOperations.run('tract-nta', async operationSignal => {
    await charge(3);
    const census = await rows('hm78-6dwm', {
      $select: 'boroct2020,ntacode,ntaname,boroname', $limit: '3000', $order: 'boroct2020',
    }, operationSignal);
    const names = new Map<string, Neighborhood>();
    for (const row of census) {
      const tract = bblValue(row.boroct2020);
      if (!/^[1-5]\d{6}$/.test(tract) || typeof row.ntacode !== 'string' ||
          !/^[A-Z]{2}\d{4}$/.test(row.ntacode) || typeof row.ntaname !== 'string' || typeof row.boroname !== 'string') continue;
      names.set(tract, { id: row.ntacode, label: row.ntaname.slice(0, 150), borough: row.boroname.slice(0, 50) });
    }
    if (!names.size) throw new Error('Neighborhood source unavailable.');
    neighborhoodCache.set('tract-nta', names);
    return names;
  }, signal);
}
