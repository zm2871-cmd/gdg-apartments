import type { Coordinates } from '../domain'

export function validCoordinates(position?: Coordinates): position is Coordinates {
  return !!position && Number.isFinite(position.lat) && Number.isFinite(position.lng)
    && Math.abs(position.lat) <= 90 && Math.abs(position.lng) <= 180
}
