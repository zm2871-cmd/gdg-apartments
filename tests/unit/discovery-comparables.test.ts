import { describe, expect, it, vi } from 'vitest';
import { rateDiscovery, type DiscoveryEvidence } from '../../shared/discovery';
import { rememberComparable, withComparables } from '../../src/lib/discovery/ratings';

const empty: DiscoveryEvidence = { categories: {}, warnings: [] };
const building = { id: 'subject', address: 'Subject', lat: 40.72, lng: -73.98, borough: 'Manhattan' };
const observed = (score: number): DiscoveryEvidence => ({
  ...empty, categories: { safety: { score, confidence: .8, coverage: 1,
    checkedAt: '2026-12-10T12:00:00.000Z', sources: ['Verified source'] } },
});

describe('cached rating comparables', () => {
  it('uses nearby observations before expanding and excludes the subject', () => {
    rememberComparable(building, observed(5));
    rememberComparable({ ...building, id: 'neighbor' }, observed(79));
    rememberComparable({ ...building, id: 'city-peer', borough: 'Queens', lat: 40.76, lng: -73.80 }, observed(89));
    expect(rateDiscovery(withComparables(building, empty))).toMatchObject({
      score: 84, estimateScope: 'city', estimated: true, confidence: 0,
    });
    rememberComparable({ ...building, id: 'neighbor-2' }, observed(81));
    rememberComparable({ ...building, id: 'neighbor-2' }, observed(1));
    expect(rateDiscovery(withComparables(building, empty))).toMatchObject({
      score: 80, estimateScope: 'local', estimated: true, confidence: 0,
    });
  });

  it('never adds a fallback estimate to the observed cohort and expires old observations', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-10T12:30:00Z'));
      rememberComparable({ ...building, id: 'estimate' }, { ...empty, comparables: [
        { ...observed(100), scope: 'local' },
      ] });
      rememberComparable({ ...building, id: 'peer' }, observed(90));
      expect(rateDiscovery(withComparables(building, empty)).estimateScope).toBe('baseline');
      rememberComparable({ ...building, id: 'peer-2' }, observed(86));
      expect(rateDiscovery(withComparables(building, empty)).score).toBe(88);
      vi.advanceTimersByTime(15 * 60_000);
      expect(rateDiscovery(withComparables(building, empty)).estimateScope).toBe('baseline');
    } finally {
      vi.useRealTimers();
    }
  });
});
