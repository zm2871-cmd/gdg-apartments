import {beforeEach, expect, it, vi} from 'vitest';
import type {Identity} from '../../src/lib/domain';
const {sodaQuery} = vi.hoisted(() => ({sodaQuery: vi.fn()}));
vi.mock('../../src/lib/nyc/client', async original => ({...await original<typeof import('../../src/lib/nyc/client')>(), sodaQuery}));
import {fetchLandlord} from '../../src/lib/nyc/landlord';

const identity: Identity = {id: 'nyc-1', address: 'Test', borough: 'Bronx', lat: 40.8, lng: -73.9, confidence: 'building', hpd: '65773'};
type Query = {select: string; where: string};
// Answers each query by dataset and filter, like the city API would.
function answer(responses: {registration?: object[]; contacts?: object[]; company?: object[] | Error; violations?: object[] | Error}) {
  sodaQuery.mockImplementation(async (source: string, query: Query) => {
    const pick = (value: object[] | Error | undefined) => { if (value instanceof Error) throw value; return value ?? []; };
    if (source === 'registrations') return pick(responses.registration);
    if (source === 'contacts') return pick(query.where.startsWith('registrationid=') ? responses.contacts : responses.company);
    if (source === 'violations') return pick(responses.violations);
    throw new Error('unexpected ' + source);
  });
}
beforeEach(() => { sodaQuery.mockReset(); });

it('names the owner and agent companies and flags an expired registration', async () => {
  answer({registration: [{registrationid: '207210', lastregistrationdate: '2025-07-01T00:00:00.000', registrationenddate: '2026-09-01T00:00:00.000'}],
    contacts: [{type: 'CorporateOwner', corporationname: 'TEST OWNER LLC'}, {type: 'HeadOfficer', firstname: 'Pat', lastname: 'Doe'},
      {type: 'Agent', corporationname: 'TEST MGMT CORP', firstname: 'Sam', lastname: 'Roe'}],
    company: [{registrationid: '207210'}, {registrationid: '300001'}, {registrationid: '300002'}],
    violations: [{registrationid: '207210', housenumber: '855', streetname: 'EAST 175 STREET', boro: 'BRONX', open: '7'},
      {registrationid: '300001', housenumber: '1', streetname: 'MAIN STREET', boro: 'BRONX', open: '30'},
      {registrationid: '300001', housenumber: '3', streetname: 'MAIN STREET', boro: 'BRONX', open: '2'}]});
  const result = await fetchLandlord(identity);
  expect(result).toMatchObject({registered: true, owner: {name: 'TEST OWNER LLC', kind: 'company'}, agent: {name: 'TEST MGMT CORP', kind: 'company'},
    registrationEnds: '2026-09-01', registrationExpired: true});
  // Officers and site managers are never returned.
  expect(JSON.stringify(result)).not.toContain('Pat');
  expect(result.portfolio).toMatchObject({company: 'TEST MGMT CORP', role: 'agent', buildings: 3, capped: false, thisBuildingOpen: 7, othersOpen: 32,
    others: [{address: '1 MAIN STREET', borough: 'BRONX', openViolations: 32}]});
  // Searched by the exact company name and role.
  expect(sodaQuery.mock.calls.find(([source, query]) => source === 'contacts' && query.where.includes('corporationname'))?.[1].where)
    .toBe("corporationname='TEST MGMT CORP' AND type='Agent'");
});

it('never searches other buildings by a person\'s name', async () => {
  answer({registration: [{registrationid: '1', registrationenddate: '2027-09-01T00:00:00.000'}],
    contacts: [{type: 'IndividualOwner', firstname: 'Alex', lastname: 'Smith'}, {type: 'Agent', firstname: 'Alex', lastname: 'Smith'}]});
  const result = await fetchLandlord(identity);
  expect(result).toMatchObject({owner: {name: 'Alex Smith', kind: 'person'}, registrationExpired: false});
  expect(result.portfolio).toBeUndefined();
  expect(sodaQuery).toHaveBeenCalledTimes(2);
});

it('keeps the owner and agent when the other-buildings lookup fails', async () => {
  answer({registration: [{registrationid: '1', registrationenddate: '2027-09-01T00:00:00.000'}],
    contacts: [{type: 'CorporateOwner', corporationname: 'OWNER LLC'}], company: [{registrationid: '2'}], violations: new Error('Source unavailable')});
  const result = await fetchLandlord(identity);
  expect(result.owner?.name).toBe('OWNER LLC');
  expect(result.portfolio).toBeNull();
});

it('reports no registration without querying when the building has no HPD id or no registration', async () => {
  expect((await fetchLandlord({...identity, hpd: undefined})).registered).toBe(false);
  expect(sodaQuery).not.toHaveBeenCalled();
  answer({registration: []});
  expect((await fetchLandlord(identity)).registered).toBe(false);
});
