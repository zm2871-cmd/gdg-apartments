import 'server-only';
import {z} from 'zod';
import {BRAND} from '../../shared/brand';
import {DISCOVERY_LABELS, type DiscoveryCategory} from '../../shared/discovery';
import {labels, type Category} from './domain';
import type {shortlistContext, ShortlistOutput} from './shortlist-advice';

type Context = ReturnType<typeof shortlistContext>;
const interpretationSchema = z.enum(['review_records', 'sleep_context', 'heat_context', 'repair_questions', 'pest_questions']);
type Interpretation = z.infer<typeof interpretationSchema>;
export const shortlistSelectionSchema = z.object({
  buildings: z.array(z.object({
    id: z.string().min(1), fit: z.enum(['great', 'ok', 'poor']),
    selections: z.array(z.object({factId: z.string().min(1), interpretation: interpretationSchema}).strict()).max(1),
  }).strict()).min(2).max(3),
}).strict();
export const shortlistSelectionJsonSchema = (() => {
  const schema = z.toJSONSchema(shortlistSelectionSchema);
  delete schema.$schema;
  return schema;
})();
type Fact = {id: string; buildingId: string; category: Category | null; text: string; allowedInterpretations: Interpretation[]};
const categoryInterpretation: Record<Category, Interpretation> = {
  noise: 'sleep_context', heat: 'heat_context', maintenance: 'repair_questions', pests: 'pest_questions', bedbugs: 'pest_questions',
};
const ratingInterpretation: Partial<Record<DiscoveryCategory, Interpretation>> = {
  maintenance: 'repair_questions', health: 'pest_questions', noise: 'sleep_context',
};
const interpretationText: Record<Interpretation, string> = {
  review_records: 'Review the underlying records and ask which issues remain unresolved; records do not verify current conditions.',
  sleep_context: 'For sleep-related needs, use nearby noise records as context and visit at relevant times; they do not establish indoor quietness.',
  heat_context: 'For comfort-related needs, ask about current heating and hot-water service; historical records do not verify today’s conditions.',
  repair_questions: 'For repair-related needs, ask about outstanding work and inspect the apartment; records do not establish its current condition.',
  pest_questions: 'For pest-related needs, ask about recent treatment and inspect the apartment; historical records do not establish current conditions.',
};

/** Only scorer-designated contributors are eligible as ranking facts. */
export function shortlistFacts(context: Context): Fact[] {
  return context.buildings.flatMap(building => {
    if (context.usesBuildingRatings) {
      const { rating } = building;
      const confidence = Math.floor(rating.confidence * 100 + 1e-9);
      const overall: Fact = {
        id: `${building.id}:building_rating`, buildingId: building.id, category: null,
        text: `${rating.estimated ? 'Estimated rating' : 'Rating'} ${Math.floor(rating.score + 1e-9)}/100 (${rating.grade}). ${confidence}% evidence confidence.`,
        allowedInterpretations: ['review_records'],
      };
      const contextFacts = rating.categories.flatMap(({ category, score }) => {
        const key = category as DiscoveryCategory;
        const interpretation = ratingInterpretation[key];
        if (!interpretation || !context.situation) return [];
        const fact: Fact = {
          id: `${building.id}:rating:${key}`, buildingId: building.id, category: null,
          text: `${DISCOVERY_LABELS[key]} evidence scored ${Math.floor(score + 1e-9)}/100.`,
          allowedInterpretations: [interpretation, 'review_records'],
        };
        return [fact];
      });
      return [overall, ...contextFacts];
    }
    const facts: Fact[] = context.categories.filter(category => category.contributesToRanking).map(category => {
      const value = category.values.find(value => value.id === building.id)!;
      return {
        id: `${building.id}:${category.category}`, buildingId: building.id, category: category.category,
        text: `${labels[category.category]}: ${value.burden} ${category.metricLabel}.`,
        allowedInterpretations: context.situation ? ['review_records', categoryInterpretation[category.category]] : ['review_records'],
      };
    });
    // No winner or categorical advantage may be invented for a non-ranked case.
    if (context.status !== 'ranked' || !facts.length) return [{
      id: `${building.id}:no_pick`, buildingId: building.id, category: null,
      text: context.status === 'tied' ? 'Comparable prioritized differences do not establish an overall pick.'
        : 'Available comparable evidence does not establish an overall pick.',
      allowedInterpretations: ['review_records'],
    }];
    return facts;
  });
}

/** Mandatory disclosures cannot be selected away by the model. */
export function shortlistFactualText(context: Context) {
  if (context.usesBuildingRatings) return {
    summary: context.status === 'ranked' ? `Buildings are ordered by your evidence-based ${BRAND.name} ratings.`
      : context.status === 'tied' ? 'The highest building ratings are tied.'
        : 'One or more ratings are estimated, so the available evidence does not support an overall recommendation.',
    dataGaps: context.buildings.filter(building => building.rating.estimated).map(building =>
      `${building.address} has an estimated rating and zero building-specific confidence.`),
    watchOuts: ['Ratings describe available evidence. Check current conditions and unresolved issues before deciding.'],
  };
  const contributing = context.categories.filter(category => category.contributesToRanking);
  const summary = context.status === 'ranked'
    ? `Server ranking uses ${contributing.map(category => labels[category.category]).join(', ')}. Lower points mean lower weighted burden within this shortlist.`
    : context.status === 'tied' ? 'There is no overall pick: comparable prioritized differences are too close to call.'
      : 'There is no overall pick: insufficient comparable evidence for the selected priorities.';
  const excluded = context.categories.filter(category => category.exclusion);
  const dataGaps = [
    `Comparable evidence covers ${Math.round(context.priorities.usedShare * 100)}% of priority weight.`,
    ...(excluded.length ? [`Did not contribute: ${excluded.map(category => `${labels[category.category]} (${category.exclusion!.reason ?? 'not comparable'})`).join('; ')}`] : []),
    ...(() => {
      const limitations = [
        ...context.categories.filter(category => !category.exclusion && category.reason)
          .map(category => `${labels[category.category]}: ${category.reason}`),
        ...context.buildings.flatMap(building => [
          ...building.unitLimitations.map(reason => `${building.address}: ${reason}`),
          ...building.coverage.filter(source => source.status !== 'ok')
            .map(source => `${building.address}: ${source.source} coverage is ${source.status}.`),
        ]),
      ];
      return limitations.length ? [limitations.join(' ')] : [];
    })(),
  ];
  return {summary: `We compare building records only. ${summary}`, dataGaps,
    watchOuts: ['Weighted burden is not a raw record count, an absolute severity benchmark or a prediction of safety. Public records do not verify current conditions.',
      'Unit counts describe tax lots; comparable rates require a confirmed single-building match. Nearby noise is neighborhood context, not a building condition.']};
}

/** Model output supplies references and template keys, never user-visible prose. */
export function renderShortlistSelection(value: unknown, context: Context): ShortlistOutput | null {
  const parsed = shortlistSelectionSchema.safeParse(value);
  if (!parsed.success) return null;
  const facts = shortlistFacts(context);
  if (parsed.data.buildings.length !== context.ranking.length || parsed.data.buildings.some((row, index) => row.id !== context.ranking[index].id)) return null;
  for (const row of parsed.data.buildings) for (const selection of row.selections) {
    const fact = facts.find(fact => fact.id === selection.factId && fact.buildingId === row.id);
    if (!fact || !fact.allowedInterpretations.includes(selection.interpretation)) return null;
  }
  return {...shortlistFactualText(context), buildings: parsed.data.buildings.map(row => {
    const selection = row.selections[0];
    const ownFacts = facts.filter(fact => fact.buildingId === row.id);
    // Render the referenced fact alongside its interpretation, even if it is
    // outside the first two default category facts.
    if (selection) ownFacts.sort((a, b) => Number(b.id === selection.factId) - Number(a.id === selection.factId));
    return {id: row.id, fit: row.fit,
      reasons: [...ownFacts.slice(0, selection ? 2 : 3).map(fact => fact.text),
        ...(selection ? [interpretationText[selection.interpretation]] : [])]};
  })};
}
