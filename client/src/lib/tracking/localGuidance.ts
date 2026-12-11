import {
  ArrivalStateMachine,
  type ArrivalPolicyConfig,
  type ArrivalSnapshot,
} from './arrivalState.ts';
import { bearingDegrees, haversineDistanceMeters } from './enu.ts';
import type { AcceptedGpsFix } from './gpsFilter.ts';

export interface RouteWaypointSnapshot {
  id: string;
  name: string;
  description: string;
  type: 'start' | 'node' | 'milestone' | 'side_quest' | 'end';
  index: number;
  lat: number;
  lng: number;
  media?: string | null;
  video?: string | null;
  model3d?: string | null;
}

export interface ServerProgressUpdate {
  seq?: number;
  nextWaypointId: string | null;
  visitedWaypointIds?: readonly string[];
  allVisited: boolean;
  thresholdMeters?: number;
  /** Informational only — never overwrites fresh local distance/bearing when a local fix exists. */
  distanceMeters?: number;
  bearingDegrees?: number;
  arrived?: boolean;
}

export interface LocalGuidanceSnapshot {
  routeVersion: number;
  nextWaypoint: RouteWaypointSnapshot | null;
  allVisited: boolean;
  visitedCount: number;
  totalCount: number;
  distanceMeters: number | null;
  bearingDegrees: number | null;
  arrival: ArrivalSnapshot;
  lastFix: AcceptedGpsFix | null;
  lastAppliedServerSeq: number;
  guidanceSource: 'local' | 'server_fallback' | 'none';
}

/**
 * Computes responsive local distance, bearing, and dwell/hysteresis arrival from a versioned
 * route snapshot and accepted GPS fixes. Server frames remain authoritative for waypoint
 * completion/rewards while strictly rejecting out-of-order `seq` regressions.
 */
export class LocalGuidanceEngine {
  private routeVersion = 1;
  private waypoints: RouteWaypointSnapshot[] = [];
  private visitedIds = new Set<string>();
  private allVisited = false;
  private lastFix: AcceptedGpsFix | null = null;
  private lastNowMs = 0;
  private lastAppliedServerSeq = 0;
  private readonly arrivalMachine: ArrivalStateMachine;

  constructor(
    waypoints: readonly RouteWaypointSnapshot[],
    visitedIds: Iterable<string> = [],
    arrivalConfig: Partial<ArrivalPolicyConfig> = {},
  ) {
    this.arrivalMachine = new ArrivalStateMachine(arrivalConfig);
    this.setRouteSnapshot(waypoints, visitedIds, arrivalConfig.thresholdMeters);
  }

  get version(): number {
    return this.routeVersion;
  }

  setRouteSnapshot(
    waypoints: readonly RouteWaypointSnapshot[],
    visitedIds: Iterable<string> = [],
    thresholdMeters?: number,
  ): LocalGuidanceSnapshot {
    this.waypoints = [...waypoints].sort((a, b) => a.index - b.index);
    this.visitedIds = new Set(visitedIds);
    this.allVisited = this.waypoints.length > 0 && this.waypoints.every((w) => this.visitedIds.has(w.id));
    this.routeVersion += 1;
    if (thresholdMeters !== undefined) {
      this.arrivalMachine.setThresholdMeters(thresholdMeters);
    }
    this.arrivalMachine.reset(this.findNextWaypoint()?.id ?? null);
    return this.computeSnapshot(this.lastNowMs);
  }

  applyAcceptedFix(fix: AcceptedGpsFix, nowMs: number): LocalGuidanceSnapshot {
    this.lastFix = fix;
    this.lastNowMs = nowMs;
    return this.computeSnapshot(nowMs);
  }

  /**
   * Reconciles authoritative server progress state without allowing stale/reordered
   * network responses to stall or regress local distance/bearing guidance.
   */
  applyServerProgress(
    update: ServerProgressUpdate,
    nowMs: number,
  ): { applied: boolean; reason?: 'stale_seq'; snapshot: LocalGuidanceSnapshot } {
    if (update.seq !== undefined && update.seq < this.lastAppliedServerSeq) {
      return {
        applied: false,
        reason: 'stale_seq',
        snapshot: this.computeSnapshot(nowMs),
      };
    }
    if (update.seq !== undefined) {
      this.lastAppliedServerSeq = update.seq;
    }

    const prevNextId = this.findNextWaypoint()?.id ?? null;

    if (update.thresholdMeters !== undefined) {
      this.arrivalMachine.setThresholdMeters(update.thresholdMeters);
    }

    if (update.visitedWaypointIds) {
      this.visitedIds = new Set(update.visitedWaypointIds);
      this.allVisited = update.allVisited;
    } else if (update.allVisited) {
      this.visitedIds = new Set(this.waypoints.map((w) => w.id));
      this.allVisited = true;
    } else if (update.nextWaypointId) {
      const targetIdx = this.waypoints.findIndex((w) => w.id === update.nextWaypointId);
      if (targetIdx >= 0) {
        this.visitedIds = new Set(this.waypoints.slice(0, targetIdx).map((w) => w.id));
        this.allVisited = false;
      }
    }

    const newNextId = this.findNextWaypoint()?.id ?? null;
    if (newNextId !== prevNextId) {
      this.routeVersion += 1;
      this.arrivalMachine.reset(newNextId);
    }

    // Recompute immediately from the latest local accepted fix so delayed server
    // distance/bearing numbers cannot overwrite fresher local guidance.
    const snapshot = this.computeSnapshot(nowMs, update);
    return { applied: true, snapshot };
  }

  getSnapshot(nowMs: number = this.lastNowMs): LocalGuidanceSnapshot {
    return this.computeSnapshot(nowMs);
  }

  private findNextWaypoint(): RouteWaypointSnapshot | null {
    if (this.allVisited) return null;
    return this.waypoints.find((w) => !this.visitedIds.has(w.id)) ?? null;
  }

  private computeSnapshot(
    nowMs: number,
    serverFallback?: ServerProgressUpdate,
  ): LocalGuidanceSnapshot {
    const nextWaypoint = this.findNextWaypoint();
    const visitedCount = this.waypoints.filter((w) => this.visitedIds.has(w.id)).length;
    const totalCount = this.waypoints.length;

    if (!nextWaypoint) {
      this.arrivalMachine.reset(null);
      return {
        routeVersion: this.routeVersion,
        nextWaypoint: null,
        allVisited: this.allVisited || (totalCount > 0 && visitedCount === totalCount),
        visitedCount,
        totalCount,
        distanceMeters: null,
        bearingDegrees: null,
        arrival: this.arrivalMachine.snapshot,
        lastFix: this.lastFix,
        lastAppliedServerSeq: this.lastAppliedServerSeq,
        guidanceSource: this.lastFix ? 'local' : 'none',
      };
    }

    if (this.lastFix) {
      const distanceMeters = haversineDistanceMeters(
        this.lastFix.lat,
        this.lastFix.lng,
        nextWaypoint.lat,
        nextWaypoint.lng,
      );
      const bearing = bearingDegrees(
        this.lastFix.lat,
        this.lastFix.lng,
        nextWaypoint.lat,
        nextWaypoint.lng,
      );
      const arrival = this.arrivalMachine.evaluate({
        waypointId: nextWaypoint.id,
        distanceMeters,
        accuracyMeters: this.lastFix.reportedAccuracyMeters,
        sampleTimestamp: this.lastFix.sampleTimestamp,
        nowMs: nowMs || this.lastFix.acceptedAtMs,
      });

      return {
        routeVersion: this.routeVersion,
        nextWaypoint,
        allVisited: false,
        visitedCount,
        totalCount,
        distanceMeters,
        bearingDegrees: bearing,
        arrival,
        lastFix: this.lastFix,
        lastAppliedServerSeq: this.lastAppliedServerSeq,
        guidanceSource: 'local',
      };
    }

    return {
      routeVersion: this.routeVersion,
      nextWaypoint,
      allVisited: false,
      visitedCount,
      totalCount,
      distanceMeters:
        serverFallback?.distanceMeters !== undefined && Number.isFinite(serverFallback.distanceMeters)
          ? serverFallback.distanceMeters
          : null,
      bearingDegrees:
        serverFallback?.bearingDegrees !== undefined && Number.isFinite(serverFallback.bearingDegrees)
          ? serverFallback.bearingDegrees
          : null,
      arrival: this.arrivalMachine.snapshot,
      lastFix: null,
      lastAppliedServerSeq: this.lastAppliedServerSeq,
      guidanceSource: serverFallback?.distanceMeters !== undefined ? 'server_fallback' : 'none',
    };
  }
}
