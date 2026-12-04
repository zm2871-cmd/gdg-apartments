import 'server-only';
import {z} from 'zod';
import {reportContext} from './building-advice';
import {labels, type Category, type Report} from './domain';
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
  const ordered = shortlistOrder(comparison);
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


function shortlistOrder(comparison: Comparison) {
  if (comparison.method !== 'relative_shortlist' || !comparison.details) throw new Error('Shortlist advice requires a live comparison.');
  const ordered = [...comparison.ranked];
  // Match the context builder and UI: lower points first only for ranked results.
  if (comparison.details.status === 'ranked') ordered.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
  return ordered;
}

const reasonSchema = z.string().trim().min(1).max(200);
const notesSchema = z.array(z.string().trim().min(1)).max(3);
const aiBuildingSchema = z.object({
  id: z.string().min(1), fit: z.enum(['great', 'ok', 'poor']), reasons: z.array(reasonSchema).min(1).max(3),
}).strict();
export const shortlistOutputSchema = z.object({
  summary: z.string().trim().min(20).max(600),
  buildings: z.array(aiBuildingSchema).min(2).max(3),
  watchOuts: notesSchema, dataGaps: notesSchema,
}).strict();
// Generate the provider schema from the validator to keep constraints aligned.
export const shortlistResponseJsonSchema = z.toJSONSchema(shortlistOutputSchema);
export type ShortlistOutput = z.infer<typeof shortlistOutputSchema>;

const shortlistStatusSchema = z.enum(['ranked', 'tied', 'insufficient_evidence']);
const responseFields = {
  status: shortlistStatusSchema,
  rankedIds: z.array(z.string().min(1)).min(2).max(3),
  checkedAt: z.iso.datetime(),
};
export const shortlistAdviceSchema = z.discriminatedUnion('mode', [
  shortlistOutputSchema.extend({...responseFields, mode: z.literal('ai')}),
  z.object({
    ...responseFields, mode: z.literal('fallback'), summary: z.string().trim().min(1),
    buildings: z.array(aiBuildingSchema.extend({fit: z.null()})).min(2).max(3),
    watchOuts: notesSchema, dataGaps: notesSchema,
  }).strict(),
]);
export type ShortlistAdvice = z.infer<typeof shortlistAdviceSchema>;

/** Validate structure and fit order against server scoring, never a model ranking. */
export function checkAdvice(advice: unknown, comparison: Comparison): advice is ShortlistOutput {
  const parsed = shortlistOutputSchema.safeParse(advice);
  if (!parsed.success || comparison.method !== 'relative_shortlist' || !comparison.details ||
    !shortlistStatusSchema.safeParse(comparison.details.status).success) return false;
  const ordered = shortlistOrder(comparison);
  const buildings = parsed.data.buildings;
  if (buildings.length !== ordered.length || new Set(buildings.map(row => row.id)).size !== buildings.length) return false;
  if (buildings.some((row, index) => row.id !== ordered[index].id)) return false;
  const fits = {great: 2, ok: 1, poor: 0};
  if (comparison.details.status !== 'ranked') return buildings.every(row => row.fit === buildings[0].fit);
  return buildings.every((row, index) => !index ||
    (ordered[index].value === ordered[index - 1].value
      ? row.fit === buildings[index - 1].fit
      : fits[row.fit] <= fits[buildings[index - 1].fit]));
}

export function fallbackShortlist(comparison: Comparison, reports: Report[]): ShortlistAdvice {
  const ordered = shortlistOrder(comparison);
  const details = comparison.details!;
  const byId = new Map(reports.map(report => [report.identity.id, report]));
  if (ordered.some(row => !byId.has(row.id))) throw new Error('Comparison report missing.');
  // A non-null share identifies categories actually used by the scoring engine;
  // comparable alone also includes zero-priority and too-close categories.
  const decisive = details.categories.filter(category => category.comparable && !category.close &&
    category.values.some(value => value.share != null));
  const excluded = details.priorities.excluded;
  const unavailable = details.categories.filter(category => !category.comparable);
  const dataGaps = [
    ...(excluded.length ? [`Excluded priorities: ${excluded.map(category => labels[category]).join(', ')}.`] : []),
    ...(unavailable.length ? [`Not comparable: ${unavailable.map(category => `${labels[category.category]} — ${category.reason ?? 'insufficient evidence'}`).join('; ')}`] : []),
  ];
  const checkedAt = reports.map(report => report.checkedAt).sort()[0];
  return {
    mode: 'fallback', status: shortlistStatusSchema.parse(details.status), rankedIds: ordered.map(row => row.id),
    summary: details.reason, checkedAt,
    buildings: ordered.map(row => ({
      id: row.id, fit: null,
      reasons: decisive.length ? decisive.slice(0, 3).map(category => {
        const value = category.values.find(value => value.id === row.id)?.burden;
        const measure = category.measure === 'per_100_units' ? 'per 100 units' : 'nearby within 200 meters';
        return `${labels[category.category]}: ${value == null ? 'unavailable' : value} weighted recorded burden ${measure}.`;
      }) : ['No comparable category had a meaningful, prioritized difference to explain an order.'],
    })),
    watchOuts: ['Public records may be incomplete. Weighted burden is not a raw record count or a prediction of safety.'],
    dataGaps,
  };
}
