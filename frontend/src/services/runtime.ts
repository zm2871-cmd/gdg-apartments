import { ApiAccountAdapter, ApiAssistantAdapter, ApiClient, ApiHousingDataProvider, ApiSavedAdapter } from './api'
import { ServiceError, type AssistantService } from './contracts'
import { SupabaseAuthAdapter } from './auth'
import { getSupabase, type SupabaseEnvironment } from '../lib/supabase'
import { MockHousingDataProvider } from './mock'
import { LocalSavedAdapter } from './storage'

type Environment = SupabaseEnvironment & { VITE_DATA_PROVIDER?: string; VITE_API_BASE_URL?: string; VITE_EMBEDDED_COOKIE_AUTH?: string }

export function createServices(config: Environment, storage: Storage) {
  const setup = config.VITE_EMBEDDED_COOKIE_AUTH === '1' ? {client: null, error: ''} : getSupabase(config)
  const auth = new SupabaseAuthAdapter(setup.client, setup.error)
  const mode = config.VITE_DATA_PROVIDER || 'mock'
  if (mode === 'mock') {
    return { discovery: null, housing: new MockHousingDataProvider(), auth, account: null, cookieAuth: null, cloudSaved: null, assistant: unavailableAssistant, saved: new LocalSavedAdapter(storage) }
  }
  if (mode !== 'api') throw new ServiceError('VITE_DATA_PROVIDER must be mock or api.')
  const client = new ApiClient(config.VITE_API_BASE_URL ?? '', undefined, auth.available ? userId => auth.getAccessToken(userId) : undefined)
  const account = new ApiAccountAdapter(client)
  const saved = new ApiSavedAdapter(client)
  return {
    discovery: client, housing: new ApiHousingDataProvider(client), auth, account, cookieAuth: auth.available ? null : account,
    saved, cloudSaved: saved, assistant: new ApiAssistantAdapter(client),
  }
}

const unavailableAssistant: AssistantService = {
  available: false,
  async send() { throw new ServiceError('The report assistant is not connected yet.') },
}
