import { readFile, rename, writeFile } from 'node:fs/promises';
import { geocode, reconcile } from '../src/lib/nyc/geocode';
import { adapters } from '../src/lib/nyc/adapters';
import { officialFetch } from '../src/lib/nyc/client';
import { score } from '../src/lib/scoring';
import { DISCOVERY_VERSION, reportDiscoveryEvidence } from '../shared/discovery';
import type { Identity, Report } from '../src/lib/domain';
import type { Footprint, FeaturedProperty } from '../shared/featured-types';

const addresses = [
  { address: '4610 CENTER BOULEVARD', borough: 'Queens' },
  { address: '175 KENT AVENUE', borough: 'Brooklyn' },
  { address: '350 GRAND STREET', borough: 'Manhattan' },
] as const;

async function footprint(identity: Identity, signal: AbortSignal): Promise<Footprint | null> {
  if (!identity.bin || !/^\d{7}$/.test(identity.bin) || !identity.bbl) return null;
  const url = new URL('https://data.cityofnewyork.us/resource/5zhs-2jue.json');
  url.search = new URLSearchParams({ bin: identity.bin, '$select': 'the_geom,height_roof,base_bbl,mappluto_bbl', '$limit': '2' }).toString();
  const matched = await officialFetch(url.toString(), signal) as Record<string, unknown>[];
  if (matched.length !== 1 || ![matched[0].base_bbl, matched[0].mappluto_bbl].map(String).includes(identity.bbl)) return null;
  const shape = matched[0].the_geom as { type?: string; coordinates?: number[][][][] } | undefined;
  const roofFeet = Number(matched[0].height_roof);
  if (shape?.type !== 'MultiPolygon' || !shape.coordinates || !(roofFeet > 0 && roofFeet <= 2000)) return null;
  const lngMeters = 111_320 * Math.cos(identity.lat * Math.PI / 180);
  const outlines = shape.coordinates.map(polygon => polygon.map(ring => ring.map(([lng, lat]) => [
    Math.round((lng - identity.lng) * lngMeters * 100) / 100,
    Math.round((lat - identity.lat) * 111_320 * 100) / 100,
  ] as [number, number])));
  const rings = outlines.flat();
  if (!rings.length || rings.some(ring => ring.length < 4) || rings.reduce((sum, ring) => sum + ring.length, 0) > 600 ||
    rings.some(ring => ring.some(point => point.some(n => !Number.isFinite(n) || Math.abs(n) > 350)))) return null;
  return { outlines, roofMeters: Math.round(roofFeet * .3048 * 100) / 100 };
}

async function featuredProperty({ address, borough }: typeof addresses[number]): Promise<FeaturedProperty> {
  const query = address + ' ' + borough;
  const signal = AbortSignal.timeout(55_000);
  const matches = await geocode(query, true, signal);
  const matched = matches.find(identity => identity.address.split(',')[0] === address && identity.borough === borough);
  if (!matched?.bbl) throw new Error('Unable to verify address: ' + query);
  const url = new URL('https://geosearch.planninglabs.nyc/v2/search');
  url.search = new URLSearchParams({ text: query, size: '8' }).toString();
  const { features } = await officialFetch(url.toString(), signal) as {
    features: { properties: { label: string; neighbourhood?: string; addendum?: { pad?: { bin?: string; bbl?: string } } } }[]
  };
  const source = features.find(feature => feature.properties.label === matched.address && feature.properties.addendum?.pad?.bbl === matched.bbl)?.properties;
  if (!source?.neighbourhood) throw new Error('Unable to verify neighborhood: ' + query);
  const identity = await reconcile(matched, signal);
  const padBin = source.addendum?.pad?.bin;
  const geometryIdentity = !identity.bin && padBin ? { ...identity, bin: padBin } : identity;
  const [shape, ...results] = await Promise.all([
    footprint(geometryIdentity, signal).catch(() => null),
    ...adapters.map(adapter => adapter.fetchForBuilding(identity, signal)),
  ]);
  const records = results.flatMap(result => result.records);
  const coverage = results.map(result => result.coverage);
  if (!coverage.some(row => row.status === 'ok' || row.status === 'truncated')) throw new Error('No usable report sources: ' + query);
  const checkedAt = new Date().toISOString();
  const report: Report = { identity, checkedAt, coverage, records, demo: false, scores: score(records) };
  const evidence = reportDiscoveryEvidence(report);
  return { identity, neighborhood: source.neighbourhood, address, checkedAt, footprint: shape,
    coverage: coverage.map(({ source, status }) => ({ source, status })), scoringVersion: DISCOVERY_VERSION, evidence: { ...evidence, warnings: [] } };
}

async function main() {
  const destination = new URL('../shared/featured-properties.json', import.meta.url);
  const staging = new URL('../shared/featured-properties.json.tmp', import.meta.url);
  const previous: FeaturedProperty[] = JSON.parse(await readFile(destination, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '[]';
    throw error;
  }));
  const entries: FeaturedProperty[] = [];
  for (const address of addresses) {
    const entry = await featuredProperty(address).catch(error => {
      const cached = previous.find(property => property.address === address.address && property.identity.borough === address.borough);
      if (!cached) throw error;
      console.warn(`Retaining the ${cached.checkedAt} snapshot for ${address.address}: ${error.message}`);
      return { ...cached, evidence: { ...cached.evidence, warnings: [] } };
    });
    entries.push(entry);
    console.log(`${entry.identity.address} · ${entry.neighborhood} · ${entry.footprint ? 'city footprint' : 'model unavailable'} · ${Object.keys(entry.evidence.categories).length} rated categories`);
  }
  await writeFile(staging, JSON.stringify(entries, null, 2) + '\n');
  await rename(staging, destination);
}

void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
