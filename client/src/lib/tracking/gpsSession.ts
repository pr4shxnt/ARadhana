import {
  DEFAULT_ARRIVAL_POLICY,
  type ArrivalPolicyConfig,
  type ArrivalSnapshot,
} from './arrivalState.ts';
import {
  DEFAULT_GPS_FILTER_CONFIG,
  GpsFilter,
  type AcceptedGpsFix,
  type GpsFilterConfig,
  type GpsRejectionReason,
  type RawGpsSample,
} from './gpsFilter.ts';
import {
  LocalGuidanceEngine,
  type RouteWaypointSnapshot,
} from './localGuidance.ts';

export interface WaypointDto {
  id: string;
  name: string;
  description: string;
  type: string;
  media?: string;
  video?: string;
  model3d?: string;
  index: number;
  coordinates: { lat: string; long: string };
}

export interface ProgressView {
  type: 'progress';
  seq?: number;
  thresholdMeters?: number;
  nextWaypoint: WaypointDto | null;
  distanceMeters: number | null;
  bearingDegrees: number | null;
  arrived: boolean;
  allVisited: boolean;
  guidanceSource?: 'local' | 'server_fallback' | 'none';
  arrivalStatus?: ArrivalSnapshot['status'];
}

export interface VisitResultView {
  type: 'visit_result';
  confirmed: boolean;
  reason?: string;
  code?: string;
  route_id?: string;
  seq?: number;
}

export type GpsHealthStatus =
  | 'idle'
  | 'searching'
  | 'ok'
  | 'degraded_accuracy'
  | 'stale_fix'
  | 'permission_denied'
  | 'sensor_unavailable'
  | 'timeout';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface GpsSessionState {
  gpsStatus: GpsHealthStatus;
  gpsMessage: string | null;
  socketStatus: SocketStatus;
  socketMessage: string | null;
  lastFix: AcceptedGpsFix | null;
  lastRejection: GpsRejectionReason | null;
  arrival: ArrivalSnapshot | null;
  seq: number;
}

export interface GpsSessionOptions {
  wsBaseUrl: string;
  visitingPlaceId: string;
  getTicket: () => Promise<{ ticket: string }>;
  initialWaypoints?: readonly WaypointDto[];
  thresholdMeters?: number;
  filterConfig?: Partial<GpsFilterConfig>;
  arrivalConfig?: Partial<ArrivalPolicyConfig>;
  staleFixAfterMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  onFirstOpen?: () => void;
  onProgress: (progress: ProgressView) => void;
  onVisitResult: (result: VisitResultView) => void;
  onStateChange: (state: GpsSessionState) => void;
  onAcceptedFix?: (fix: AcceptedGpsFix) => void;
  onDisconnectResetConfirm?: () => void;
}

function dtoToRouteWaypoint(wp: WaypointDto): RouteWaypointSnapshot | null {
  const lat = Number(wp.coordinates?.lat);
  const lng = Number(wp.coordinates?.long);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const type =
    wp.type === 'start' ||
    wp.type === 'node' ||
    wp.type === 'milestone' ||
    wp.type === 'side_quest' ||
    wp.type === 'end'
      ? wp.type
      : 'node';
  return {
    id: wp.id,
    name: wp.name,
    description: wp.description,
    type,
    index: wp.index,
    lat,
    lng,
    media: wp.media ?? null,
    video: wp.video ?? null,
    model3d: wp.model3d ?? null,
  };
}

function routeWaypointToDto(wp: RouteWaypointSnapshot): WaypointDto {
  return {
    id: wp.id,
    name: wp.name,
    description: wp.description,
    type: wp.type,
    media: wp.media ?? undefined,
    video: wp.video ?? undefined,
    model3d: wp.model3d ?? undefined,
    index: wp.index,
    coordinates: { lat: String(wp.lat), long: String(wp.lng) },
  };
}

const EPOCH_MS_THRESHOLD = 1_000_000_000_000;

/**
 * Single-watch GPS + sequenced WebSocket controller for Pathfinder.
 * - Owns at most ONE `navigator.geolocation.watchPosition` for the entire session lifetime.
 * - Feeds accepted ENU-filtered fixes to local guidance, AR camera bridge, and sequenced WS telemetry.
 * - Reconnects on socket drop with fresh tickets and NEVER replays stale `confirm_visit` requests.
 * - Releases every watch, socket, stale-fix watchdog, and reconnect timer in `dispose()`.
 */
export class GpsSession {
  private readonly opts: GpsSessionOptions;
  private readonly filter: GpsFilter;
  private readonly guidance: LocalGuidanceEngine;
  private readonly knownDtos = new Map<string, WaypointDto>();
  private readonly staleFixAfterMs: number;
  private readonly reconnectBaseDelayMs: number;
  private readonly reconnectMaxDelayMs: number;

  private ws: WebSocket | null = null;
  private watchId: number | null = null;
  private staleTimerId: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimerId: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private hasOpenedOnce = false;
  private disposed = false;

  private seq = 0;
  private lastServerSeq = 0;
  private lastSampleTsSent = 0;
  private latestServerProgress: ProgressView | null = null;
  private state: GpsSessionState;

  constructor(options: GpsSessionOptions) {
    this.opts = options;
    this.filter = new GpsFilter({ ...DEFAULT_GPS_FILTER_CONFIG, ...(options.filterConfig ?? {}) });
    const arrivalCfg: Partial<ArrivalPolicyConfig> = {
      ...DEFAULT_ARRIVAL_POLICY,
      ...(options.thresholdMeters ? { thresholdMeters: options.thresholdMeters } : {}),
      ...(options.arrivalConfig ?? {}),
    };

    const initialSnapshots: RouteWaypointSnapshot[] = [];
    for (const dto of options.initialWaypoints ?? []) {
      this.knownDtos.set(dto.id, dto);
      const snap = dtoToRouteWaypoint(dto);
      if (snap) initialSnapshots.push(snap);
    }

    this.guidance = new LocalGuidanceEngine(initialSnapshots, [], arrivalCfg);
    this.staleFixAfterMs = options.staleFixAfterMs ?? this.filter.config.maxSampleAgeMs;
    this.reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 1_000;
    this.reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 8_000;

    this.state = {
      gpsStatus: 'searching',
      gpsMessage: null,
      socketStatus: 'connecting',
      socketMessage: null,
      lastFix: null,
      lastRejection: null,
      arrival: this.guidance.getSnapshot().arrival,
      seq: 0,
    };
  }

  get currentState(): Readonly<GpsSessionState> {
    return this.state;
  }

  async connect(): Promise<void> {
    if (this.disposed) return;
    await this.openSocket(false);
  }

  /**
   * Sends a checkpoint confirmation ONLY over a currently open, connected socket.
   * Never queues confirmations to be replayed after a reconnect (T-04-05 / GPS-06).
   */
  sendConfirmVisit(routeId: string): boolean {
    if (this.disposed) return false;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.state.socketStatus !== 'connected') {
      return false;
    }
    this.ws.send(JSON.stringify({ type: 'confirm_visit', route_id: routeId }));
    return true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearStaleTimer();
    this.clearReconnectTimer();
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    }
    this.filter.reset();
  }

  private emitState(patch: Partial<GpsSessionState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.opts.onStateChange(this.state);
  }

  private clearStaleTimer(): void {
    if (this.staleTimerId !== null) {
      clearTimeout(this.staleTimerId);
      this.staleTimerId = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimerId !== null) {
      clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
  }

  private armStaleWatchdog(): void {
    this.clearStaleTimer();
    if (this.disposed) return;
    this.staleTimerId = setTimeout(() => {
      this.staleTimerId = null;
      if (this.disposed) return;
      const nowMs = Date.now();
      const snap = this.guidance.getSnapshot(nowMs);
      this.emitState({
        gpsStatus: 'stale_fix',
        gpsMessage: 'GPS signal is stale — move to an open area for a fresh fix.',
        arrival: snap.arrival,
      });
      this.emitLocalProgress(snap);
    }, this.staleFixAfterMs);
  }

  private async openSocket(isReconnect: boolean): Promise<void> {
    if (this.disposed) return;
    this.emitState({
      socketStatus: isReconnect ? 'reconnecting' : 'connecting',
      socketMessage: isReconnect ? 'Connection lost — reconnecting…' : null,
    });

    let ticket: string;
    try {
      const res = await this.opts.getTicket();
      ticket = res.ticket;
    } catch {
      if (this.disposed) return;
      if (!this.hasOpenedOnce) {
        throw new Error('Failed to fetch navigation socket ticket.');
      }
      this.scheduleReconnect();
      return;
    }
    if (this.disposed) return;

    const ws = new WebSocket(
      `${this.opts.wsBaseUrl}/ws/pathfinder?ticket=${encodeURIComponent(ticket)}&visiting_place_id=${encodeURIComponent(this.opts.visitingPlaceId)}`,
    );
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed || this.ws !== ws) {
        ws.close();
        return;
      }
      this.reconnectAttempt = 0;
      this.emitState({ socketStatus: 'connected', socketMessage: null });
      this.ensureSingleWatch();
      if (!this.hasOpenedOnce) {
        this.hasOpenedOnce = true;
        this.opts.onFirstOpen?.();
      }
    };

    ws.onmessage = (event) => {
      if (this.disposed || this.ws !== ws) return;
      this.handleSocketMessage(event.data);
    };

    ws.onerror = () => {
      if (this.disposed || this.ws !== ws) return;
      if (this.hasOpenedOnce) {
        this.opts.onDisconnectResetConfirm?.();
        this.emitState({
          socketStatus: 'reconnecting',
          socketMessage: 'Connection interrupted — reconnecting…',
        });
      }
    };

    ws.onclose = () => {
      if (this.disposed || this.ws !== ws) return;
      this.ws = null;
      this.opts.onDisconnectResetConfirm?.();
      if (!this.hasOpenedOnce) {
        this.emitState({
          socketStatus: 'offline',
          socketMessage: 'Unable to connect to navigation server.',
        });
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimerId !== null) return;
    const delay = Math.min(
      this.reconnectMaxDelayMs,
      this.reconnectBaseDelayMs * 2 ** Math.min(this.reconnectAttempt, 4),
    );
    this.reconnectAttempt += 1;
    this.emitState({
      socketStatus: 'reconnecting',
      socketMessage: 'Connection lost — reconnecting…',
    });
    this.reconnectTimerId = setTimeout(() => {
      this.reconnectTimerId = null;
      if (this.disposed) return;
      void this.openSocket(true);
    }, delay);
  }

  private ensureSingleWatch(): void {
    if (this.disposed || this.watchId !== null) return;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.handlePosition(pos),
      (err) => this.handlePositionError(err),
      { enableHighAccuracy: true, maximumAge: 1_000, timeout: 20_000 },
    );
  }

  private handlePosition(pos: GeolocationPosition): void {
    if (this.disposed) return;
    const nowMs = Date.now();
    // Preserve real epoch timestamps for strict staleness checks; normalize non-epoch/zero test timestamps to nowMs.
    const rawTs =
      typeof pos.timestamp === 'number' && pos.timestamp >= EPOCH_MS_THRESHOLD
        ? pos.timestamp
        : Math.max(nowMs, this.lastSampleTsSent + 1);

    const raw: RawGpsSample = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracyMeters: pos.coords.accuracy,
      sampleTimestamp: rawTs,
      speedMps: pos.coords.speed,
      headingDeg: pos.coords.heading,
    };

    const decision = this.filter.process(raw, nowMs);
    if (!decision.accepted) {
      const gpsStatus: GpsHealthStatus =
        decision.reason === 'stale_sample'
          ? 'stale_fix'
          : decision.reason === 'coarse_accuracy'
            ? 'degraded_accuracy'
            : this.state.gpsStatus;
      const gpsMessage =
        decision.reason === 'stale_sample'
          ? 'GPS signal is stale — move to an open area for a fresh fix.'
          : decision.reason === 'coarse_accuracy'
            ? `Low GPS accuracy (±${Math.round(raw.accuracyMeters)}m) — move to clearer sky.`
            : this.state.gpsMessage;
      this.emitState({
        gpsStatus,
        gpsMessage,
        lastRejection: decision.reason,
      });
      return;
    }

    const fix = decision.fix;
    this.lastSampleTsSent = fix.sampleTimestamp;
    this.seq += 1;
    this.armStaleWatchdog();

    // Update local guidance immediately from accepted fix (independent of WS latency).
    const guidanceSnap = this.guidance.applyAcceptedFix(fix, nowMs);

    const accuracyLimit = this.guidance.getSnapshot(nowMs).arrival.entryRadiusMeters
      ? (this.opts.arrivalConfig?.maxArrivalAccuracyMeters ?? DEFAULT_ARRIVAL_POLICY.maxArrivalAccuracyMeters)
      : DEFAULT_ARRIVAL_POLICY.maxArrivalAccuracyMeters;

    const degraded = fix.reportedAccuracyMeters > accuracyLimit;
    this.emitState({
      gpsStatus: degraded ? 'degraded_accuracy' : 'ok',
      gpsMessage: degraded
        ? `Low GPS accuracy (±${Math.round(fix.reportedAccuracyMeters)}m) — move to clearer sky before confirming.`
        : null,
      lastFix: fix,
      lastRejection: null,
      arrival: guidanceSnap.arrival,
      seq: this.seq,
    });

    // Feed AR camera bridge from the exact same accepted fix stream.
    this.opts.onAcceptedFix?.(fix);

    // Emit immediate local guidance when we have a waypoint snapshot.
    if (guidanceSnap.nextWaypoint || guidanceSnap.allVisited) {
      this.emitLocalProgress(guidanceSnap);
    }

    // Transmit sequenced validated location telemetry over WS when open.
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'location',
          seq: this.seq,
          lat: fix.lat,
          long: fix.lng,
          accuracy: fix.reportedAccuracyMeters,
          sampleTimestamp: fix.sampleTimestamp,
        }),
      );
    }
  }

  private handlePositionError(err: GeolocationPositionError): void {
    if (this.disposed) return;
    if (err.code === 1) {
      this.emitState({
        gpsStatus: 'permission_denied',
        gpsMessage: 'Location permission denied — enable location access to continue navigation.',
      });
    } else if (err.code === 2) {
      this.emitState({
        gpsStatus: 'sensor_unavailable',
        gpsMessage: 'GPS signal unavailable — move outdoors or check device location services.',
      });
    } else {
      this.emitState({
        gpsStatus: 'timeout',
        gpsMessage: 'GPS timed out — waiting for a fresh satellite fix…',
      });
    }
  }

  private handleSocketMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === 'visit_result') {
      this.opts.onVisitResult(parsed as unknown as VisitResultView);
      return;
    }

    if (parsed.type !== 'progress') {
      return;
    }

    const msg = parsed as unknown as ProgressView;
    const nowMs = Date.now();

    // Discard out-of-order / delayed server progress responses (GPS-03 / GPS-04).
    if (typeof msg.seq === 'number' && msg.seq < this.lastServerSeq) {
      return;
    }
    if (typeof msg.seq === 'number') {
      this.lastServerSeq = msg.seq;
    }

    this.latestServerProgress = msg;

    if (msg.nextWaypoint) {
      const wasKnown = this.knownDtos.has(msg.nextWaypoint.id);
      this.knownDtos.set(msg.nextWaypoint.id, msg.nextWaypoint);
      // Ensure local guidance engine knows this waypoint even if initial route snapshot was empty.
      const existing = this.guidance.getSnapshot(nowMs);
      if (!existing.nextWaypoint || (existing.nextWaypoint.id !== msg.nextWaypoint.id && !wasKnown)) {
        const snap = dtoToRouteWaypoint(msg.nextWaypoint);
        if (snap) {
          this.guidance.setRouteSnapshot(
            [...this.knownDtos.values()].map(dtoToRouteWaypoint).filter((w): w is RouteWaypointSnapshot => w !== null),
            [],
            msg.thresholdMeters,
          );
        }
      }
    }

    const reconciled = this.guidance.applyServerProgress(
      {
        seq: msg.seq,
        nextWaypointId: msg.nextWaypoint?.id ?? null,
        allVisited: msg.allVisited,
        thresholdMeters: msg.thresholdMeters,
        distanceMeters: msg.distanceMeters ?? undefined,
        bearingDegrees: msg.bearingDegrees ?? undefined,
        arrived: msg.arrived,
      },
      nowMs,
    );

    if (!reconciled.applied) return;

    // When we already have a local accepted fix, local guidance stays authoritative for
    // live distance/bearing & dwell/hysteresis arrival; otherwise fall back to server frame
    // (preserves server-driven flows before first GPS fix).
    if (this.state.lastFix && this.state.gpsStatus !== 'stale_fix') {
      this.emitState({ arrival: reconciled.snapshot.arrival });
      this.emitLocalProgress(reconciled.snapshot);
    } else {
      this.opts.onProgress({
        ...msg,
        guidanceSource: 'server_fallback',
      });
    }
  }

  private emitLocalProgress(snap: ReturnType<LocalGuidanceEngine['getSnapshot']>): void {
    const wp = snap.nextWaypoint
      ? (this.knownDtos.get(snap.nextWaypoint.id) ?? routeWaypointToDto(snap.nextWaypoint))
      : null;

    this.opts.onProgress({
      type: 'progress',
      seq: this.seq || this.latestServerProgress?.seq,
      thresholdMeters: snap.arrival.entryRadiusMeters,
      nextWaypoint: wp,
      distanceMeters: snap.distanceMeters !== null ? Math.round(snap.distanceMeters) : null,
      bearingDegrees: snap.bearingDegrees !== null ? Math.round(snap.bearingDegrees) : null,
      arrived: snap.arrival.arrived,
      allVisited: snap.allVisited,
      guidanceSource: snap.guidanceSource,
      arrivalStatus: snap.arrival.status,
    });
  }
}
