// The facts a renter cares about, worked out in code so the summary never has to count:
// what is still open, how the past year compares with the year before, and what couldn't be checked.
import {categories, type Category, type Report} from './domain';

const DAY = 86_400_000;
const nouns: Record<Category, string> = {
  maintenance: 'repair problem', heat: 'heat or hot water problem', pests: 'pest problem', bedbugs: 'bedbug problem', noise: 'noise complaint',
};

export type CategoryFacts = {category: Category; topic: string; open: number; pastYear: number; yearBefore: number; latest?: string};
export type RenterFacts = {categories: CategoryFacts[]; nearbyNoisePastYear: number; uncheckable: string[]; buildingProblems: number};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const list = (items: string[], joiner = 'and') => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${joiner} ${items[items.length - 1]}`;
// "HPD violations" -> "housing violations": renters don't know agency acronyms.
const plainSource = (source: string) => /nearby noise/i.test(source) ? 'nearby noise complaints'
  : source.replace(/^HPD /, 'housing ').replace(/^DOHMH /, '').replace(/^NYC 311 requests$/, '311 complaints');

export function renterFacts(report: Report): RenterFacts {
  const now = Date.parse(report.checkedAt) || Date.now();
  const age = (date: string) => (now - Date.parse(date)) / DAY;
  // Only records that found a problem: passed inspections and "0 units infested" filings don't count.
  const problems = report.records.filter(record => record.positive && record.scope !== 'nearby');
  return {
    categories: categories.filter(category => category !== 'noise').map(category => {
      const own = problems.filter(record => record.category === category);
      const latest = own.map(record => record.date).sort().pop();
      return {
        category, topic: nouns[category],
        open: own.filter(record => /^open$/i.test(record.status)).length,
        pastYear: own.filter(record => age(record.date) <= 365).length,
        yearBefore: own.filter(record => age(record.date) > 365 && age(record.date) <= 730).length,
        latest: latest?.slice(0, 10),
      };
    }),
    nearbyNoisePastYear: report.records.filter(record => record.scope === 'nearby' && record.category === 'noise' && age(record.date) <= 365).length,
    uncheckable: report.coverage.filter(source => source.status === 'error').map(source => plainSource(source.source)),
    buildingProblems: problems.length,
  };
}

function trend(facts: CategoryFacts) {
  const {pastYear: now, yearBefore: before} = facts;
  if (Math.abs(now - before) < 3 || Math.abs(now - before) < 0.25 * Math.max(now, before)) return before ? ' (steady)' : '';
  return now > before ? ` (up from ${before})` : ` (down from ${before})`;
}

/** A short, plain summary written from the facts, used when Gemini is unavailable. */
export function factsSummary(facts: RenterFacts): string {
  const sentences: string[] = [];
  const open = facts.categories.filter(item => item.open).sort((a, b) => b.open - a.open);
  if (open.length) sentences.push(`Still open: ${list(open.map(item => plural(item.open, item.topic)))}.`);
  const recent = facts.categories.filter(item => item.pastYear).sort((a, b) => b.pastYear - a.pastYear);
  // Trends compare with the 12 months before that.
  if (recent.length) sentences.push(`In the past year: ${list(recent.map(item => plural(item.pastYear, item.topic) + trend(item)))}.`);
  const quiet = facts.categories.filter(item => !item.pastYear && !item.open);
  if (quiet.length && facts.buildingProblems) sentences.push(`No ${list(quiet.map(item => item.topic.replace(/ problem$/, '').replace(' or hot water', '')), 'or')} problems on record in the past year.`);
  if (!facts.buildingProblems) sentences.push('No building problems on record. That does not prove there are none.');
  if (facts.nearbyNoisePastYear) sentences.push(`The area had ${plural(facts.nearbyNoisePastYear, 'noise complaint')} nearby in the past year.`);
  if (facts.uncheckable.length) sentences.push(`We couldn't check ${list(facts.uncheckable)}.`);
  return sentences.join(' ');
}
