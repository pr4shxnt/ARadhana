import type { User, Admin } from '../model/Identity.js';
import type { Place, Waypoint } from '../model/Content.js';
import type { Progress, ProgressStep } from '../model/Journey.js';

export function placeDto(place: Place) {
  return { id: place.id, name: place.name, description: place.description, lat: String(place.lat), long: String(place.long), badge: place.badge ?? undefined, visit_threshold_meters: place.visit_threshold_meters, visitor_count: place.visitor_count, createdAt: place.createdAt, updatedAt: place.updatedAt };
}
export function waypointDto(waypoint: Waypoint) {
  return { id: waypoint.id, visiting_place_id: waypoint.place, name: waypoint.name, description: waypoint.description, type: waypoint.type, coordinates: { lat: String(waypoint.lat), long: String(waypoint.long) }, index: waypoint.index, media: waypoint.media ?? undefined, video: waypoint.video ?? undefined, model3d: waypoint.model3d ?? undefined, createdAt: waypoint.createdAt, updatedAt: waypoint.updatedAt };
}
export function progressDto(progress: Progress, steps: ProgressStep[]) {
  return { id: progress.id, user_id: progress.user, visiting_place_id: progress.place, route_progress: steps.map(step => ({ route_id: step.waypoint, route_index: step.index, visited: step.visited })), createdAt: progress.createdAt, updatedAt: progress.updatedAt };
}

/** Deliberate allowlist: account credentials and recovery/session tokens never reach clients. */
export function accountDto(account: User | Admin) {
  return {
    id: account.id, name: account.name, email: account.email, role: account.role,
    isActive: account.isActive, createdAt: account.createdAt, updatedAt: account.updatedAt,
    ...('isVerified' in account ? { isVerified: account.isVerified, avatar: account.avatar ?? null,
      username: account.username ?? null, phone: account.phone ?? null,
      onboardingCompletedAt: account.onboardingCompletedAt ?? null } : {}),
  };
}
