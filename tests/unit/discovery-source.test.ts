import { expect, it, vi } from 'vitest';
import { lotByBbl, lotsIn } from '../../src/lib/discovery/source';
import { officialFetch } from '../../src/lib/nyc/client';

vi.mock('../../src/lib/nyc/client', () => ({ officialFetch: vi.fn(), numeric: String }));

it('lists identified PLUTO buildings without requiring a residential unit count', async () => {
  const building = { bbl: '1000000001', borough: 'MN', address: '100 MAIN ST', latitude: 40.71,
    longitude: -73.91, unitsres: '0', numbldgs: '1' };
  vi.mocked(officialFetch).mockResolvedValue([
    building, { ...building, bbl: '1000000002', unitsres: null }, { ...building, bbl: '1000000003', numbldgs: '0' },
  ]);
  const bounds = [-74, 40.65, -73.85, 40.77] as const;
  const signal = new AbortController().signal;
  const charge = vi.fn(async () => {});
  const lots = await lotsIn([...bounds], 20, signal, charge);
  expect(lots.map(lot => [lot.identity.bbl, lot.identity.lotUnits])).toEqual([
    ['1000000001', 0], ['1000000002', undefined],
  ]);
  expect(new URL(vi.mocked(officialFetch).mock.calls[0][0]).searchParams.get('$where')).toContain('(numbldgs > 0 OR unitsres > 0)');
  vi.mocked(officialFetch).mockResolvedValue([building]);
  expect((await lotByBbl(building.bbl, signal, charge))?.identity.lotUnits).toBe(0);
});
