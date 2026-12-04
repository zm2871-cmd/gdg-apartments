import 'server-only';
import {reportContext} from './building-advice';
import type {Category, Report} from './domain';
import type {compare} from './scoring';

type Comparison = ReturnType<typeof compare>;
const RECENT_RECORD_LIMIT = 5;
const DESCRIPTION_LIMIT = 240;

/** Project server evidence explicitly; never spread identity or raw record objects into AI input. */
export function shortlistContext(
  reports: Report[], comparison: Comparison, weights: Record<Category, number>, situation?: string,
) {
  if (comparison.method !== 'relative_shortlist' || !comparison.details) {
    throw new Error('Shortlist context requires a live comparison.');
  }
  const {details} = comparison;
  const byId = new Map(reports.map(report => [report.identity.id, report]));
  // compare() preserves input order. The live UI sorts only a ranked result by
  // ascending points; ties and insufficient evidence retain stable input order.
  const ordered = [...comparison.ranked];
  if (details.status === 'ranked') ordered.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
  if (ordered.some(row => !byId.has(row.id))) throw new Error('Comparison report missing.');
  return {
    status: details.status,
    reason: details.reason,
    priorities: {weights: {...weights}, usedShare: details.priorities.share, excluded: [...details.priorities.excluded]},
    // This is untrusted renter data, not part of any system instruction.
    situation: situation?.trim() || null,
    ranking: ordered.map(row => ({
      id: row.id, address: byId.get(row.id)!.identity.address, shortlistGrade: row.grade, score: row.value,
    })),
    categories: details.categories.map(detail => ({
      category: detail.category, comparable: detail.comparable, close: detail.close,
      reason: detail.reason, measure: detail.measure,
      // Burden is the scoring engine's weighted measure, never a raw count.
      values: ordered.map(row => {
        const value = detail.values.find(value => value.id === row.id);
        return {id: row.id, burden: value?.burden ?? null, grade: value?.grade ?? null};
      }),
    })),
    buildings: ordered.map(row => {
      const report = byId.get(row.id)!;
      const {identity} = report;
      return {
        id: identity.id, address: identity.address,
        // PLUTO counts describe a tax lot, not necessarily a single building.
        units: {
          count: Number.isFinite(identity.lotUnits) && identity.lotUnits! > 0 ? identity.lotUnits : null,
          scope: 'tax_lot' as const,
          buildingCount: identity.lotBuildings ?? null,
          confidence: identity.confidence,
        },
        coverage: report.coverage.map(source => ({source: source.source, status: source.status, count: source.count})),
        counts: reportContext(report).counts,
        recentRecords: [...report.records].filter(record => record.scope === 'building' || record.scope === 'tax_lot')
          .sort((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT_RECORD_LIMIT)
          .map(record => ({
            date: record.date, category: record.category, kind: record.kind,
            scope: record.scope, description: record.description.slice(0, DESCRIPTION_LIMIT),
          })),
      };
    }),
  };
}
