import { describe, expect, it } from 'vitest';
import { areaDiscoveryEvidence, areaDiscoveryStats, combineAreaDiscoveryStats, type DiscoveryEvidence } from '../../shared/discovery';

const record = (score: number, coverage = 1, confidence = 1): DiscoveryEvidence => ({
  categories: { maintenance: { score, coverage, confidence, checkedAt: '2026-12-03T00:00:00Z', sources: ['HPD'] } },
  warnings: [],
});

describe('discovery area statistics', () => {
  it('combines unequal groups by building counts', () => {
    const groups = [areaDiscoveryStats([record(100)]), areaDiscoveryStats([record(20), record(20), record(20)])];
    const stats = combineAreaDiscoveryStats(groups);
    expect(stats.eligible).toBe(4);
    expect(stats.categories.maintenance?.observed).toBe(4);
    expect(areaDiscoveryEvidence(stats).categories.maintenance?.score).toBe(40);
  });

  it('reserves eligible counts for missing evidence and keeps measured scores intact', () => {
    const stats = areaDiscoveryStats([record(75, .5, .8), { categories: {}, warnings: [] }]);
    expect(stats.categories.maintenance).toMatchObject({ eligible: 2, observed: 1, scoreSum: 75 });
    expect(areaDiscoveryEvidence(stats).categories.maintenance).toMatchObject({ score: 75, coverage: .25, confidence: .8 });
  });

  it('represents empty groups without a grade or a clean-hazard claim', () => {
    expect(areaDiscoveryEvidence(areaDiscoveryStats([]))).toEqual({
      categories: {}, subratings: {}, warnings: [], criticalStatus: 'unknown',
    });
  });
});
