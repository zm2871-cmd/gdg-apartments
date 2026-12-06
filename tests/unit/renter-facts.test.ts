import {expect, it} from 'vitest';
import type {Evidence, Report} from '../../src/lib/domain';
import {factsSummary, renterFacts} from '../../src/lib/renter-facts';

let n = 0;
const record = (fields: Partial<Evidence>): Evidence => ({id: 'r' + n++, source: 'HPD violations', externalId: String(n), category: 'maintenance', kind: 'violation',
  scope: 'building', date: '2026-10-01', status: 'Close', severity: 3, description: 'Repair', url: 'https://example.com', positive: true, ...fields});
const report = (records: Evidence[], coverage: Report['coverage'] = []): Report => ({
  identity: {id: 'nyc-1', address: 'Test', borough: 'Bronx', lat: 40.8, lng: -73.9, confidence: 'building'},
  records, coverage, scores: [], checkedAt: '2026-12-01T00:00:00Z', demo: false});

it('counts only real problems, open ones and year-over-year changes', () => {
  const facts = renterFacts(report([
    record({status: 'Open'}), record({}), record({}), record({}), record({}),
    record({date: '2025-06-01'}),
    record({category: 'pests', source: 'DOHMH rodent inspections', kind: 'inspection', description: 'Passed', positive: false}),
    record({category: 'pests', date: '2026-05-01'}), ...Array.from({length: 6}, () => record({category: 'pests', date: '2025-03-01'})),
    record({category: 'noise', scope: 'nearby'}),
  ]));
  expect(facts.categories.find(item => item.category === 'maintenance')).toMatchObject({open: 1, pastYear: 5, yearBefore: 1, latest: '2026-10-01'});
  expect(facts.categories.find(item => item.category === 'pests')).toMatchObject({open: 0, pastYear: 1, yearBefore: 6});
  expect(facts.nearbyNoisePastYear).toBe(1);
  expect(factsSummary(facts)).toBe('Still open: 1 repair problem. In the past year: 5 repair problems (up from 1) and 1 pest problem (down from 6). '
    + 'No bedbug or heat problems on record in the past year. The area had 1 noise complaint nearby in the past year.');
});

it('says plainly when nothing was found or a source failed, without agency names', () => {
  const summary = factsSummary(renterFacts(report([], [{source: 'NYC 311 nearby noise', status: 'error', checkedAt: '2026-12-01', count: 0},
    {source: 'DOHMH rodent inspections', status: 'error', checkedAt: '2026-12-01', count: 0}])));
  expect(summary).toBe("No building problems on record. That does not prove there are none. We couldn't check nearby noise complaints and rodent inspections.");
});
