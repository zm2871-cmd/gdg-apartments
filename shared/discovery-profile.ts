import { z } from 'zod';
import { DISCOVERY_CATEGORIES, DISCOVERY_SUBRATING_LABELS, normalizeDiscoveryPreferences, type DiscoverySubrating } from './discovery';

const weights = z.number().min(0).max(100);
const subratingNames = Object.keys(DISCOVERY_SUBRATING_LABELS) as DiscoverySubrating[];
export const discoveryPreferencesSchema = z.object({
  mode: z.enum(['default', 'personal', 'advanced']),
  weights: z.partialRecord(z.enum(DISCOVERY_CATEGORIES), weights).optional(),
  subweights: z.partialRecord(z.enum(subratingNames), weights).optional(),
  dealbreakers: z.object({
    avoidCriticalHazards: z.boolean().optional(),
    requireVerifiedRental: z.boolean().optional(),
    maxMonthlyRent: z.number().int().positive().max(100_000).optional(),
  }).strict().optional(),
}).strict().superRefine((preferences, context) => {
  try {
    normalizeDiscoveryPreferences(preferences);
  } catch (error) {
    context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'Invalid discovery priorities.' });
  }
});

export const discoveryProfileSchema = z.object({
  preferences: discoveryPreferencesSchema.nullable(),
  revision: z.uuid().nullable(),
});
export const discoveryProfileUpdateSchema = discoveryProfileSchema.extend({ preferences: discoveryPreferencesSchema });
export type DiscoveryProfile = z.infer<typeof discoveryProfileSchema>;

export function sameDiscoveryPreferences(first: unknown, second: unknown) {
  const a = discoveryPreferencesSchema.safeParse(first);
  const b = discoveryPreferencesSchema.safeParse(second);
  if (!a.success || !b.success) return false;
  const aNormalized = normalizeDiscoveryPreferences(a.data);
  const bNormalized = normalizeDiscoveryPreferences(b.data);
  return a.data.mode === b.data.mode &&
    DISCOVERY_CATEGORIES.every(category => aNormalized.categoryWeights[category] === bNormalized.categoryWeights[category]) &&
    subratingNames.every(category => aNormalized.subcategoryWeights[category] === bNormalized.subcategoryWeights[category]) &&
    Boolean(aNormalized.dealbreakers.avoidCriticalHazards) === Boolean(bNormalized.dealbreakers.avoidCriticalHazards) &&
    Boolean(aNormalized.dealbreakers.requireVerifiedRental) === Boolean(bNormalized.dealbreakers.requireVerifiedRental) &&
    aNormalized.dealbreakers.maxMonthlyRent === bNormalized.dealbreakers.maxMonthlyRent;
}
