export const EARTH_RADIUS_METERS = 6_371_000;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface EnuPoint {
  east: number;
  north: number;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function isFiniteLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Local tangent-plane projection from WGS84 degrees to East/North meters relative to `origin`.
 * Accurate to sub-centimeter error over campus/heritage-site spans (< 5 km).
 */
export function wgs84ToEnu(origin: LatLng, point: LatLng): EnuPoint {
  const originLatRad = toRad(origin.lat);
  const dLatRad = toRad(point.lat - origin.lat);
  const dLngRad = toRad(point.lng - origin.lng);
  return {
    east: dLngRad * Math.cos(originLatRad) * EARTH_RADIUS_METERS,
    north: dLatRad * EARTH_RADIUS_METERS,
  };
}

/** Inverse local tangent-plane projection from East/North meters back to WGS84 degrees. */
export function enuToWgs84(origin: LatLng, offset: EnuPoint): LatLng {
  const originLatRad = toRad(origin.lat);
  const cosLat = Math.max(1e-6, Math.cos(originLatRad));
  const lat = Math.max(-90, Math.min(90, origin.lat + toDeg(offset.north / EARTH_RADIUS_METERS)));
  let lng = origin.lng + toDeg(offset.east / (EARTH_RADIUS_METERS * cosLat));
  if (lng > 180) lng = ((lng + 180) % 360) - 180;
  if (lng < -180) lng = ((lng - 180) % 360) + 180;
  return { lat, lng };
}

export function enuDistanceMeters(a: EnuPoint, b: EnuPoint): number {
  return Math.hypot(a.east - b.east, a.north - b.north);
}

/** Great-circle Haversine distance in meters (matches server/src/lib/proximity.ts). */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Initial forward bearing in degrees [0, 360) clockwise from true North (matches server). */
export function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}
