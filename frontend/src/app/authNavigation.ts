export const browserCallbackPath = '/auth/callback?flow=browser'

const publicPaths = new Set(['/', '/search', '/compare', '/saved', '/account', '/how-it-works', '/map', '/discover'])

export function safeDestination(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') ||
      /[\\\u0000-\u0020\u007f]/.test(value) || /%0[ad]/i.test(value)) return '/'
  try {
    const origin = 'https://nyc-insight.invalid'
    const url = new URL(value, origin)
    if (url.origin !== origin) return '/'
    if (url.hash && !(url.pathname === '/discover' && url.hash === '#preferences')) return '/'
    if (!publicPaths.has(url.pathname) && !/^\/building\/[A-Za-z0-9_-]+$/.test(url.pathname)) return '/'
    return url.pathname + url.search + url.hash
  } catch {
    return '/'
  }
}

const destinationKey = 'hearthstone:v1:auth:destination'

export function rememberDestination(storage: Storage, next: string) {
  try { storage.setItem(destinationKey, safeDestination(next)) }
  catch { throw new Error('This browser could not remember your sign-in destination. Allow site storage and try again.') }
}

export function consumeDestination(storage: Storage, next?: string | null) {
  let stored: string | null = null
  try {
    stored = storage.getItem(destinationKey)
    storage.removeItem(destinationKey)
  } catch { /* A callback can still return home when browser storage is unavailable. */ }
  return safeDestination(next ?? stored)
}

export function loginDestination(next: string) {
  return '/login?' + new URLSearchParams({ next: safeDestination(next) })
}
