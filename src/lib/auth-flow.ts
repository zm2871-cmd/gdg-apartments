import {z} from 'zod';

const publicPaths = new Set(['/', '/discover', '/map', '/compare', '/saved', '/account', '/lease-checker', '/search', '/how-it-works']);
export function safeDestination(value: unknown, fallback = '/account') {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') ||
      value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const url = new URL(value, 'https://app.invalid');
    if (url.origin !== 'https://app.invalid' || (
      !publicPaths.has(url.pathname) && !/^\/building\/(?:nyc-[a-f0-9]{24}|demo-[123])$/.test(url.pathname)
    )) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export const buildingId = z.string().regex(/^nyc-[a-f0-9]{24}$/);
export const saveSchema = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('building'), ids: z.tuple([buildingId]), operation: z.uuid().optional()}),
  z.object({
    kind: z.literal('comparison'), ids: z.array(buildingId).min(2).max(3)
      .refine(ids => new Set(ids).size === ids.length),
    name: z.string().trim().min(1).max(120).default('My shortlist'), operation: z.uuid().optional(),
  }),
]);
export type SaveInput = z.input<typeof saveSchema>;
export const intentSchema = z.object({
  input: saveSchema,
  destination: z.string().max(2048),
  expiresAt: z.number().int(),
});
export type SaveIntent = z.infer<typeof intentSchema>;

export const minPasswordLength = 8;
export const maxPasswordBytes = 72;
export const passwordBytes = (value: string) => new TextEncoder().encode(value).length;
export const passwordRequirements = [
  { label: `At least ${minPasswordLength} characters`, test: (value: string) => [...value].length >= minPasswordLength },
  { label: 'One uppercase letter', test: (value: string) => /[A-Z]/.test(value) },
  { label: 'One lowercase letter', test: (value: string) => /[a-z]/.test(value) },
  { label: 'One special character', test: (value: string) => /[!-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(value) },
] as const;
export const newPassword = z.string().max(maxPasswordBytes)
  .refine(value => passwordRequirements.every(rule => rule.test(value)), {
    message: 'Use at least 8 characters, including an uppercase letter, a lowercase letter, and a special character.',
  })
  .refine(value => passwordBytes(value) <= maxPasswordBytes, {message: 'Use 72 bytes or fewer.'});
const email = z.string().trim().max(254).pipe(z.email()).transform(value => value.toLowerCase());
const captcha = z.string().min(1).max(2048).optional();
const destination = z.string().max(2048).optional();
export const authSchema = z.discriminatedUnion('action', [
  z.object({action: z.literal('register'), email, password: newPassword, confirmation: z.string().max(256), captcha, destination})
    .refine(value => value.password === value.confirmation, {path: ['confirmation']}),
  z.object({action: z.literal('login'), email, password: z.string().min(1).max(256), captcha, destination}),
  z.object({action: z.literal('verify'), email, code: z.string().regex(/^\d{6}$/), captcha, destination}),
  z.object({action: z.literal('resend'), email, captcha, destination}),
  z.object({action: z.literal('recover'), email, captcha, destination}),
  z.object({action: z.literal('oauth'), captcha, destination}),
  z.object({action: z.literal('update'), password: newPassword, confirmation: z.string().max(256), destination})
    .refine(value => value.password === value.confirmation, {path: ['confirmation']}),
]);

export function isRecentRecovery(claims: unknown, now = Date.now() / 1000) {
  const result = z.object({
    sub: z.string().min(1), exp: z.number(),
    amr: z.array(z.object({method: z.string(), timestamp: z.number()})),
  }).safeParse(claims);
  return result.success && result.data.exp > now && result.data.amr.some(entry =>
    entry.method === 'recovery' && entry.timestamp <= now + 30 && now - entry.timestamp <= 3600,
  );
}
