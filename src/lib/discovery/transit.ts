import 'server-only';
import { z } from 'zod';
import { transportationEvidence, type DiscoveryEvidence } from '../../../shared/discovery';
import { officialFetch } from '../nyc/client';
import { ExpiringCache, SharedOperations } from './operations';
import type { Charge } from './source';

type Station = { lat: number; lng: number };
type Transit = { checkedAt: string; stations: Station[] };
const cache = new ExpiringCache<Transit>(1, 24 * 60 * 60_000);
const pending = new SharedOperations<Transit>();
const stationSchema = z.array(z.object({ latitude: z.coerce.number().min(40.4).max(41), longitude: z.coerce.number().min(-74.3).max(-73.6) })).min(300).max(799);

export const cachedTransit = () => cache.get('stations');

export async function getTransit(signal: AbortSignal, charge: Charge) {
  signal.throwIfAborted();
  const previous = cachedTransit();
  if (previous) return previous;
  return pending.run('stations', async operationSignal => {
    await charge(3);
    const url = new URL('https://data.ny.gov/resource/5f5g-n3cz.json');
    url.search = new URLSearchParams({$select: 'latitude,longitude', $limit: '800'}).toString();
    const rows = stationSchema.parse(await officialFetch(url.toString(), operationSignal));
    const stations = Array.from(new Map(rows.map(row =>
      [row.latitude + ':' + row.longitude, {lat: row.latitude, lng: row.longitude}],
    )).values());
    const result = { checkedAt: new Date().toISOString(), stations };
    cache.set('stations', result);
    return result;
  }, signal);
}

export function withTransit(evidence: DiscoveryEvidence, point: Station, transit?: Transit): DiscoveryEvidence {
  if (!transit?.stations.length) return evidence;
  const radians = Math.PI / 180;
  let nearestStationMeters = Infinity;
  let nearbyStations = 0;
  for (const station of transit.stations) {
    const lat = (point.lat + station.lat) * radians / 2;
    const dx = (station.lng - point.lng) * radians * Math.cos(lat);
    const dy = (station.lat - point.lat) * radians;
    const meters = Math.hypot(dx, dy) * 6_371_000;
    if (meters < nearestStationMeters) nearestStationMeters = meters;
    if (meters <= 800) nearbyStations++;
  }
  const values = transportationEvidence({
    nearestStationMeters, nearbyStations, checkedAt: transit.checkedAt,
    sources: ['MTA Subway Stations and Complexes'], confidence: .75,
  });
  if (!values.observation) return evidence;
  return {
    ...evidence, categories: { ...evidence.categories, transportation: values.observation },
    subratings: { ...evidence.subratings, ...values.subratings },
  };
}
