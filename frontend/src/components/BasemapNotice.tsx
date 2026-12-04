import type { BasemapStatus } from '../../../shared/basemap'

export default function BasemapNotice({ status, fallback, onRetry }: {
  status: BasemapStatus; fallback: string; onRetry: () => void
}) {
  if (status === 'ready') return null
  return <div className={'basemap-notice basemap-' + status}>
    <p role="status">{status === 'loading' ? 'Loading street map…' : status === 'degraded' ?
      'Some street map detail is unavailable.' : `Street map unavailable. ${fallback}`}</p>
    {status !== 'loading' && <button className="button secondary small" type="button" onClick={onRetry}>Retry street map</button>}
  </div>
}
