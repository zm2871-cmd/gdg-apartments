export const datasets = { registrations: 'tesw-yqqr', contacts: 'feu5-w2e2', violations: 'wvxf-dwi5', bedbugs: 'wz6d-d3jb', rodents: 'p937-wjvj', requests: 'erm2-nwe9', noise: 'erm2-nwe9', pluto: '64uk-42ks', centerline: 'inkn-q76z' } as const;
export type Source = keyof typeof datasets;
export const sourceNames: Record<Source, string> = { registrations: 'HPD registrations', contacts: 'HPD registration contacts', violations: 'HPD violations', bedbugs: 'HPD bedbug filings', rodents: 'DOHMH rodent inspections', requests: 'NYC 311 requests', noise: 'NYC 311 nearby noise', pluto: 'DCP PLUTO', centerline: 'NYC street centerlines' };
export const sourceUrl = (source: Source) => `https://data.cityofnewyork.us/d/${datasets[source]}`;

export function plutoCount(value: unknown): number | undefined {
  const number = typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value)) ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}
