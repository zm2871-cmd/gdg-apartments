import { beforeEach, describe, expect, it, vi } from 'vitest'

const profile = vi.hoisted(() => ({ preferences: null as unknown, readError: false }))

vi.mock('../../src/lib/db', () => {
  const user = { id: 'test-user', email: 'renter@example.test', email_confirmed_at: '2026-12-03T00:00:00Z' }
  const db = {
    auth: {
      exchangeCodeForSession: async () => ({ data: {user}, error: null }),
      getClaims: async () => ({data: {claims: {}}, error:null}),
      getUser: async () => ({ data: { user }, error: null }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({
        data: profile.preferences === null ? null : { preferences: profile.preferences },
        error: profile.readError ? new Error('database unavailable') : null,
      }) }) }),
      upsert: async (row: { preferences: unknown }) => {
        profile.preferences = row.preferences
        return { error: null }
      },
    }),
  }
  return { configured: () => true, requireUser: async () => ({ db, user }), session: async () => db, admin: () => null }
})
vi.mock('../../src/lib/rate-limit', async () => {
  const {requireUser} = await import('../../src/lib/db')
  return {requireRateAccount: requireUser, protect: async () => undefined}
})
vi.mock('../../src/lib/leases', () => ({ deleteLease: async () => undefined }))

import { GET as accountGet, PATCH } from '../../src/app/api/account/route'
import { GET as callbackGet } from '../../src/app/auth/callback/route'

const weights = { pests: 3, bedbugs: 1, heat: 5, maintenance: 4, noise: 2 }

beforeEach(() => {
  profile.preferences = null
  profile.readError = false
})

describe('account priorities', () => {
  it('accepts only whole-number priorities with at least one selected category', async () => {
    const request = (body: unknown) => new Request('http://localhost/api/account', {
      method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    })
    expect((await PATCH(request({ ...weights, heat: 1.5 }))).status).toBe(400)
    expect((await PATCH(request({ pests: 0, bedbugs: 0, heat: 0, maintenance: 0, noise: 0 }))).status).toBe(400)
    expect(profile.preferences).toBeNull()
    expect((await PATCH(request(weights))).status).toBe(200)
    expect((await accountGet(new Request('http://localhost/api/account'))).json()).resolves.toEqual({
      id: 'test-user', email: 'renter@example.test', preferences: weights,
    })
  })

  it('returns to the requested public page without requiring priorities', async () => {
    const callback = () => callbackGet(new Request('http://localhost/auth/callback?code=valid&next=%2Fdiscover'))
    expect((await callback()).headers.get('location')).toBe('http://localhost/discover')
    profile.preferences = weights
    expect((await callback()).headers.get('location')).toBe('http://localhost/discover')
  })
})
