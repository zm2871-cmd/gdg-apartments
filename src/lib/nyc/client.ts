import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

import { datasets, type Source } from './sources';
export { datasets, sourceNames, sourceUrl, type Source } from './sources';
const hosts = new Set(['data.cityofnewyork.us', 'geosearch.planninglabs.nyc', 'data.ny.gov']);

export async function officialFetch(url: string, signal?: AbortSignal, { timeoutMs = 9000, attempts = 3, backoffMs = 250 } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !hosts.has(parsed.hostname)) throw new Error('Unapproved source');
  for (let attempt = 0; attempt < attempts; attempt++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response | undefined;
    try {
      response = await fetch(url, {
        headers: process.env.NYC_SOCRATA_APP_TOKEN && parsed.hostname === 'data.cityofnewyork.us'
          ? { 'X-App-Token': process.env.NYC_SOCRATA_APP_TOKEN }
          : {},
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        next: { revalidate: 900 },
        redirect: 'error',
      });
      if (response.ok) return await response.json();
      void response.body?.cancel().catch(() => undefined);
    } catch {
      signal?.throwIfAborted();
    }
    if ((response && response.status >= 400 && response.status < 500 && response.status !== 429) || attempt === attempts - 1) break;
    await delay(backoffMs * 2 ** attempt, undefined, { signal });
  }
  throw new Error('Source unavailable');
}

// Only the columns normalize() and reconcile() read; full 311 rows are ~6x larger. Add a column here when normalize() starts reading it.
const complaintColumns = 'unique_key,created_date,complaint_type,descriptor,status,incident_address,latitude,longitude';
const columns: Record<Source, string> = {
  registrations: 'buildingid,bin',
  contacts: 'registrationid,type,corporationname,firstname,lastname',
  violations: 'violationid,inspectiondate,approveddate,novdescription,violationstatus,currentstatus,class,latitude,longitude',
  bedbugs: 'building_id,filing_period_start_date,filling_period_end_date,filing_date,infested_dwelling_unit_count,latitude,longitude',
  rodents: 'job_id,inspection_type,inspection_date,result,latitude,longitude',
  requests: complaintColumns,
  noise: complaintColumns,
  pluto: 'unitsres,numbldgs',
  centerline: 'full_street_name,l_low_hn,l_high_hn,r_low_hn,r_high_hn,the_geom',
};

export async function soda(source: Source, where: string, limit = 200, order = ':id', signal?: AbortSignal) {
  if (!Object.hasOwn(datasets, source)) throw new Error('Unapproved dataset');
  const url = new URL(`https://data.cityofnewyork.us/resource/${datasets[source]}.json`);
  url.search = new URLSearchParams({ '$select': columns[source], '$where': where, '$limit': String(Math.min(2001, limit)), '$order': order }).toString();
  return z.array(z.record(z.string(), z.unknown())).parse(await officialFetch(url.toString(), signal));
}

/** A query with its own columns, grouping and timeout, for lookups outside a building report. */
export async function sodaQuery(source: Source, params: { select: string; where: string; group?: string; order?: string; limit?: number },
  signal?: AbortSignal, options?: { timeoutMs?: number; attempts?: number; backoffMs?: number }) {
  if (!Object.hasOwn(datasets, source)) throw new Error('Unapproved dataset');
  const url = new URL(`https://data.cityofnewyork.us/resource/${datasets[source]}.json`);
  url.search = new URLSearchParams({ '$select': params.select, '$where': params.where, '$limit': String(Math.min(2001, params.limit ?? 200)),
    ...(params.group ? { '$group': params.group } : {}), ...(params.order ? { '$order': params.order } : {}) }).toString();
  return z.array(z.record(z.string(), z.unknown())).parse(await officialFetch(url.toString(), signal, options));
}

export const numeric = (value: string) => {
  if (!/^\d{1,10}$/.test(value)) throw new Error('Invalid official identifier');
  return value;
};
export const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
