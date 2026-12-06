import {beforeEach, expect, it, vi} from 'vitest';
import type {Identity} from '../../src/lib/domain';
const {sodaQuery} = vi.hoisted(() => ({sodaQuery: vi.fn()}));
vi.mock('../../src/lib/nyc/client', async original => ({...await original<typeof import('../../src/lib/nyc/client')>(), sodaQuery}));
import {chooseViewpoint, fetchViewpoint, houseKey, normalizeStreet, parseAddress} from '../../src/lib/nyc/street-view';

// 350 Grand Street: the lot's center is ~70 m from Grand St, nearer Broome St behind it.
const grand: Identity = {id: 'nyc-grand', address: '350 GRAND STREET, Manhattan, New York, NY, USA', borough: 'Manhattan', lat: 40.717491, lng: -73.989324, confidence: 'tax_lot'};
const line = (...path: [number, number][]) => ({type: 'MultiLineString', coordinates: [path]});
const rows = [
  {full_street_name: 'BROOME ST', l_low_hn: '227', l_high_hn: '241', r_low_hn: '228', r_high_hn: '244', the_geom: line([-73.988671763909, 40.717657829749], [-73.989474715727, 40.717901367904])},
  {full_street_name: 'GRAND ST', l_low_hn: '336', l_high_hn: '352', r_low_hn: '341', r_high_hn: '355', the_geom: line([-73.989951487326, 40.716980215623], [-73.989155933656, 40.716716887819])},
  {full_street_name: 'GRAND ST', l_low_hn: '300', l_high_hn: '334', r_low_hn: '301', r_high_hn: '339', the_geom: line([-73.991, 40.7173], [-73.989951487326, 40.716980215623])},
  {full_street_name: 'LUDLOW ST', l_low_hn: '61', l_high_hn: '79', r_low_hn: '62', r_high_hn: '78', the_geom: line([-73.989951487326, 40.716980215623], [-73.989474715727, 40.717901367904])},
];
beforeEach(() => { sodaQuery.mockReset(); });

it('reads street names and house numbers the way the city writes them', () => {
  expect(normalizeStreet('West 165th Street')).toBe('W 165 ST');
  expect(normalizeStreet('43rd Avenue')).toBe('43 AVE');
  expect(parseAddress('34-15 43 STREET, Long Island City, NY, USA')).toEqual({number: '34-15', street: '43 ST'});
  expect(houseKey('34-15')).toBe(houseKey('34-015'));
  expect(houseKey('350')).toBe(350);
});

it('stands on the block of the building\'s own street and faces the building', async () => {
  sodaQuery.mockResolvedValue(rows);
  const view = await fetchViewpoint(grand);
  expect(sodaQuery).toHaveBeenCalledWith('centerline', expect.objectContaining({where: 'within_circle(the_geom,40.717491,-73.989324,150)'}), undefined, expect.anything());
  expect(view).toMatchObject({matched: 'address', street: 'GRAND ST'});
  expect(view.lat).toBeCloseTo(40.71689, 4);
  expect(view.lng).toBeCloseTo(-73.98967, 4);
  // The lot is north-northeast of that point on Grand St.
  expect(view.heading).toBeGreaterThan(10);
  expect(view.heading).toBeLessThan(40);
});

it('falls back to the same street, then the nearest street, then the building point', () => {
  const segments = (names: string[]) => rows.filter(row => names.includes(row.full_street_name)).map(row => ({
    name: row.full_street_name, ranges: [] as [string, string][], path: row.the_geom.coordinates[0] as [number, number][],
  }));
  expect(chooseViewpoint(grand, segments(['GRAND ST', 'BROOME ST'])).matched).toBe('street');
  expect(chooseViewpoint(grand, segments(['GRAND ST', 'BROOME ST'])).street).toBe('GRAND ST');
  expect(chooseViewpoint(grand, segments(['BROOME ST', 'LUDLOW ST'])).matched).toBe('nearest');
  expect(chooseViewpoint(grand, [])).toEqual({lat: grand.lat, lng: grand.lng, matched: 'none'});
});

it('looks further along the building\'s own street when it is not close by, and survives that lookup failing', async () => {
  const concourse: Identity = {...grand, id: 'nyc-conc', address: '2500 GRAND CONCOURSE, Bronx, NY, USA'};
  const own = {full_street_name: 'GRAND CONC', l_low_hn: '2501', l_high_hn: '2575', r_low_hn: '2500', r_high_hn: '2598', the_geom: line([-73.9905, 40.7160], [-73.9890, 40.7155])};
  sodaQuery.mockImplementation(async (_source: string, query: {where: string}) => query.where.includes(',400)') ? [own] : rows);
  const view = await fetchViewpoint(concourse);
  expect(sodaQuery).toHaveBeenLastCalledWith('centerline', expect.objectContaining({where: expect.stringContaining("upper(full_street_name) like '%GRAND%CONC%'")}), undefined, expect.anything());
  expect(view).toMatchObject({matched: 'address', street: 'GRAND CONC'});

  sodaQuery.mockImplementation(async (_source: string, query: {where: string}) => { if (query.where.includes(',400)')) throw new Error('Source unavailable'); return rows; });
  expect((await fetchViewpoint(concourse)).matched).toBe('nearest');
});
