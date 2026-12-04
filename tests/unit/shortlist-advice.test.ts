import {expect, it, vi} from 'vitest';
import type {Evidence, Report} from '../../src/lib/domain';
import {defaultWeights} from '../../src/lib/domain';
import {compare} from '../../src/lib/scoring';
import {sourceNames} from '../../src/lib/nyc/client';
import {checkAdvice, fallbackShortlist, shortlistAdviceSchema, shortlistOutputSchema, shortlistResponseJsonSchema} from '../../src/lib/shortlist-advice';
const {generate} = vi.hoisted(() => ({generate: vi.fn(() => {throw new Error('Unexpected live generation');})}));
vi.mock('@google/genai', () => ({GoogleGenAI: class {models = {generateContent: generate};}}));
const now = new Date('2026-11-19T12:00:00Z');
const weights = {...defaultWeights, pests: 0, maintenance: 0, bedbugs: 0, noise: 0};
function report(id: string, count: number): Report {
  const records: Evidence[] = Array.from({length: count}, (_, i) => ({id: `${id}-${i}`, externalId: `${i}`, source: sourceNames.violations, category: 'heat', kind: 'violation', scope: 'building', date: '2026-11-01', status: 'Open', severity: 3, description: 'Heat violation', url: 'https://example.com', positive: true}));
  return {identity: {id, address: `${id} Test Street`, borough: 'Manhattan', confidence: 'building', lat: 40.7, lng: -74, lotUnits: 100, lotBuildings: 1}, records, coverage: [sourceNames.violations, sourceNames.rodents, sourceNames.bedbugs, sourceNames.requests, sourceNames.noise].map(source => ({source, status: 'ok', count: source === sourceNames.violations ? count : 0, checkedAt: now.toISOString()})), scores: [], demo: false, checkedAt: now.toISOString()};
}
const reports = [report('worse', 5), report('better', 1)];
const ranked = compare(reports, weights, now);
const valid = () => ({summary: 'The scoring favors the building with less weighted heat burden.', buildings: [{id: 'better', fit: 'great', reasons: ['Less weighted heat burden in this shortlist.']}, {id: 'worse', fit: 'poor', reasons: ['More weighted heat burden in this shortlist.']}], watchOuts: [], dataGaps: []});

it('accepts a ranked answer in the server-sorted order, without modifying scoring', () => {
  expect(ranked.details?.status).toBe('ranked');
  expect(ranked.ranked.map(row => row.id)).toEqual(['worse', 'better']);
  const before = JSON.stringify(ranked);
  expect(checkAdvice(valid(), ranked)).toBe(true);
  expect(JSON.stringify(ranked)).toBe(before);
});
it.each(['missing', 'extra', 'duplicate', 'reordered', 'improving', 'override'] as const)('rejects %s model output', kind => {
  const advice = valid();
  if (kind === 'missing') advice.buildings.pop();
  if (kind === 'extra') advice.buildings.push({id: 'other', fit: 'poor', reasons: ['Unknown building.']});
  if (kind === 'duplicate') advice.buildings[1].id = 'better';
  if (kind === 'reordered') advice.buildings.reverse();
  if (kind === 'improving') {advice.buildings[0].fit = 'poor'; advice.buildings[1].fit = 'great';}
  const candidate = kind === 'override' ? {...advice, rankedIds: ['worse', 'better'], status: 'ranked', recommendedBuildingId: 'worse'} : advice;
  expect(checkAdvice(candidate, ranked)).toBe(false);
});
it.each(['tied', 'insufficient_evidence'] as const)('requires equal fits and stable input order for %s', status => {
  const inputs = [report('worse', status === 'tied' ? 1 : 0), report('better', status === 'tied' ? 1 : 0)];
  const result = compare(inputs, weights, now);
  expect(result.details?.status).toBe(status);
  const advice = valid(); advice.buildings.reverse(); advice.buildings.forEach(row => {row.fit = 'ok';});
  expect(checkAdvice(advice, result)).toBe(true);
  advice.buildings[1].fit = 'great'; expect(checkAdvice(advice, result)).toBe(false);
  advice.buildings[1].fit = 'poor'; expect(checkAdvice(advice, result)).toBe(false);
});
it('does not let equal-scoring lower-ranked buildings receive unequal fits', () => {
  const inputs = [report('best', 0), report('same-a', 5), report('same-b', 5)];
  const result = compare(inputs, weights, now);
  expect(result.details?.status).toBe('ranked');
  const advice = {...valid(), buildings: inputs.map((report, i) => ({id: report.identity.id, fit: i ? 'ok' : 'great', reasons: ['Supplied ranking explanation.']}))};
  expect(checkAdvice(advice, result)).toBe(true);
  advice.buildings[2].fit = 'poor'; expect(checkAdvice(advice, result)).toBe(false);
});
it('enforces model length/count limits and excludes fallback/metadata from model output', () => {
  for (const candidate of [
    {...valid(), summary: 'short'}, {...valid(), summary: 'x'.repeat(601)},
    {...valid(), watchOuts: ['a', 'b', 'c', 'd']}, {...valid(), dataGaps: ['a', 'b', 'c', 'd']},
    {...valid(), buildings: valid().buildings.map(row => ({...row, reasons: []}))},
    {...valid(), buildings: valid().buildings.map(row => ({...row, reasons: ['x'.repeat(201)]}))},
    {...valid(), buildings: valid().buildings.map(row => ({...row, fit: null}))},
  ]) expect(shortlistOutputSchema.safeParse(candidate).success).toBe(false);
  expect(shortlistResponseJsonSchema.properties?.summary).toMatchObject({minLength: 20, maxLength: 600});
  expect(shortlistResponseJsonSchema.properties?.buildings).toMatchObject({minItems: 2, maxItems: 3});
});
it('builds fallback from only decisive categories with accurate weighted units and null fits', () => {
  const result = fallbackShortlist(ranked, reports);
  expect(shortlistAdviceSchema.safeParse(result).success).toBe(true);
  expect(result.summary).toBe(ranked.details?.reason);
  expect(result.rankedIds).toEqual(['better', 'worse']);
  expect(result.buildings.map(row => row.id)).toEqual(result.rankedIds);
  expect(result.buildings.every(row => row.fit === null)).toBe(true);
  expect(result.buildings[0].reasons).toEqual(['Heat & hot water: 3 weighted recorded burden per 100 units.']);
  expect(result.buildings[1].reasons).toEqual(['Heat & hot water: 15 weighted recorded burden per 100 units.']);
  expect(JSON.stringify(result.buildings)).not.toContain('Nearby noise');
  expect(generate).not.toHaveBeenCalled();
});
it.each(['tied', 'insufficient_evidence'] as const)('fallback preserves %s without inventing a winner or fit', status => {
  const inputs = [report('first', status === 'tied' ? 1 : 0), report('second', status === 'tied' ? 1 : 0)];
  const result = compare(inputs, weights, now);
  const fallback = fallbackShortlist(result, inputs);
  expect(fallback.status).toBe(status);
  expect(fallback.summary).toBe(result.details?.reason);
  expect(fallback.rankedIds).toEqual(['first', 'second']);
  expect(fallback.buildings.every(row => row.fit === null)).toBe(true);
  expect(shortlistAdviceSchema.safeParse(fallback).success).toBe(true);
});
it('lists excluded priorities and all non-comparable categories, using the oldest report timestamp', () => {
  const inputs = reports.map(report => ({...report, identity: {...report.identity, lotBuildings: 2}, checkedAt: report.identity.id === 'better' ? '2026-11-18T12:00:00Z' : now.toISOString()}));
  const result = compare(inputs, weights, now);
  const fallback = fallbackShortlist(result, inputs);
  expect(fallback.status).toBe('insufficient_evidence');
  expect(fallback.dataGaps.join(' ')).toContain('Excluded priorities: Heat & hot water');
  for (const category of result.details!.categories.filter(row => !row.comparable)) expect(fallback.dataGaps.join(' ')).toContain(category.reason!);
  expect(fallback.checkedAt).toBe('2026-11-18T12:00:00Z');
});
it('rejects synthetic comparison validation and missing report fallback', () => {
  const samples = reports.map(report => ({...report, demo: true}));
  expect(checkAdvice(valid(), compare(samples, weights, now))).toBe(false);
  expect(() => fallbackShortlist(ranked, [])).toThrow('Comparison report missing');
});
