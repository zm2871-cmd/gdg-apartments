import 'server-only';
// Who runs a building, from its HPD registration, and how the same management company's
// other buildings are doing. Landlords of most buildings with 3+ units must register yearly.
import type { Identity } from '../domain';
import { literal, numeric, sodaQuery, sourceUrl } from './client';

export type Contact = { name: string; kind: 'company' | 'person' };
export type OtherBuilding = { address: string; borough: string; openViolations: number };
export type Portfolio = {
  /** The company we searched by: the managing agent, or the owner company if there is no agent company. */
  company: string; role: 'agent' | 'owner';
  buildings: number; capped: boolean;
  thisBuildingOpen: number; othersOpen: number; others: OtherBuilding[];
};
export type Landlord = {
  registered: boolean;
  owner?: Contact; agent?: Contact;
  lastRegistered?: string; registrationEnds?: string; registrationExpired?: boolean;
  /** null when the other-buildings lookup failed; undefined when there is no company to search by. */
  portfolio?: Portfolio | null;
  checkedAt: string; sources: string[];
};

const MAX_BUILDINGS = 100;
const DAY = 86_400_000;
const text = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const person = (row: Record<string, unknown>) => [text(row.firstname), text(row.lastname)].filter(Boolean).join(' ');
const expired = (end: string, now: number) => Boolean(end) && Date.parse(end) < now;
const ids = (values: string[]) => values.map(value => literal(numeric(value))).join(',');

function contact(rows: Record<string, unknown>[], types: string[]): Contact | undefined {
  for (const type of types) {
    const row = rows.find(item => text(item.type) === type);
    if (!row) continue;
    // Prefer the company; fall back to the person named on the registration.
    if (text(row.corporationname)) return { name: text(row.corporationname), kind: 'company' };
    if (person(row)) return { name: person(row), kind: 'person' };
  }
  return undefined;
}

async function portfolio(company: string, role: Portfolio['role'], registrationId: string, signal?: AbortSignal): Promise<Portfolio> {
  // Exact match on the name as HPD stores it: fast (indexed) and avoids merging similar names.
  const type = role === 'agent' ? 'Agent' : 'CorporateOwner';
  // A retry covers the city briefly refusing back-to-back requests (common without an app token).
  const slow = { timeoutMs: 8_000, attempts: 2, backoffMs: 1_000 };
  const registrations = (await sodaQuery('contacts', {
    select: 'registrationid', where: `corporationname=${literal(company)} AND type=${literal(type)}`, group: 'registrationid', limit: MAX_BUILDINGS + 1,
  }, signal, slow)).map(row => text(row.registrationid)).filter(value => /^\d{1,10}$/.test(value));
  const capped = registrations.length > MAX_BUILDINGS;
  const checked = [...new Set([registrationId, ...registrations])].slice(0, MAX_BUILDINGS);
  // One query: violations carry the building address, so no separate address lookup is needed.
  // Buildings with no open violations don't appear here but are still counted in `buildings`.
  const violations = await sodaQuery('violations', {
    select: 'registrationid,housenumber,streetname,boro,count(*) as open',
    where: `registrationid in(${ids(checked)}) AND violationstatus='Open'`, group: 'registrationid,housenumber,streetname,boro', limit: 1000,
  }, signal, slow);
  const byBuilding = new Map<string, OtherBuilding>();
  for (const row of violations) {
    const id = text(row.registrationid);
    const entry = byBuilding.get(id) ?? { address: [text(row.housenumber), text(row.streetname)].filter(Boolean).join(' '), borough: text(row.boro), openViolations: 0 };
    entry.openViolations += Number(row.open) || 0;
    byBuilding.set(id, entry);
  }
  const others = [...byBuilding].filter(([id]) => id !== registrationId).map(([, building]) => building)
    .sort((a, b) => b.openViolations - a.openViolations);
  return {
    company, role, buildings: checked.length, capped,
    thisBuildingOpen: byBuilding.get(registrationId)?.openViolations ?? 0,
    othersOpen: others.reduce((sum, row) => sum + row.openViolations, 0),
    others: others.slice(0, 10),
  };
}

export async function fetchLandlord(identity: Identity, signal?: AbortSignal): Promise<Landlord> {
  const now = Date.now();
  const checkedAt = new Date(now).toISOString();
  const sources = [sourceUrl('registrations'), sourceUrl('contacts')];
  if (!identity.hpd) return { registered: false, checkedAt, sources };
  // Without an app token the city refuses bursts of requests for a moment; wait 1s, then 2s, before retrying.
  const quick = { timeoutMs: 8_000, attempts: 3, backoffMs: 1_000 };
  const rows = await sodaQuery('registrations', {
    select: 'registrationid,lastregistrationdate,registrationenddate', where: `buildingid=${literal(numeric(identity.hpd))}`, order: 'lastregistrationdate DESC', limit: 5,
  }, signal, quick);
  const registration = rows.find(row => /^\d{1,10}$/.test(text(row.registrationid)));
  if (!registration) return { registered: false, checkedAt, sources };
  const registrationId = text(registration.registrationid);
  const contacts = await sodaQuery('contacts', { select: 'type,corporationname,firstname,lastname', where: `registrationid=${literal(registrationId)}`, limit: 50 }, signal, quick);
  const owner = contact(contacts, ['CorporateOwner', 'IndividualOwner', 'JointOwner']);
  const agent = contact(contacts, ['Agent']);
  const end = text(registration.registrationenddate);
  // Search other buildings by company only, never by a person's name.
  const company = agent?.kind === 'company' ? { name: agent.name, role: 'agent' as const }
    : owner?.kind === 'company' ? { name: owner.name, role: 'owner' as const } : undefined;
  let others: Portfolio | null | undefined;
  if (company) {
    // Its own deadline: a slow city response here must not lose the owner and agent above.
    const deadline = AbortSignal.timeout(20_000);
    try { others = await portfolio(company.name, company.role, registrationId, signal ? AbortSignal.any([signal, deadline]) : deadline); }
    catch { signal?.throwIfAborted(); others = null; }
  }
  return {
    registered: true, owner, agent,
    lastRegistered: text(registration.lastregistrationdate).slice(0, 10) || undefined,
    registrationEnds: end.slice(0, 10) || undefined,
    registrationExpired: expired(end, now),
    portfolio: others, checkedAt, sources: others === undefined ? sources : [...sources, sourceUrl('violations')],
  };
}

const cache = new Map<string, { value: Landlord; expires: number }>();
const pending = new Map<string, Promise<Landlord>>();

/** Registrations change rarely: keep a full answer for a day, a partial one for 10 minutes. */
export async function landlord(identity: Identity, signal?: AbortSignal): Promise<Landlord> {
  const key = identity.hpd ?? identity.id;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const running = pending.get(key);
  if (running) return running;
  const task = fetchLandlord(identity, signal).then(value => {
    cache.set(key, { value, expires: Date.now() + (value.portfolio === null ? 10 * 60_000 : DAY) });
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
    return value;
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}
