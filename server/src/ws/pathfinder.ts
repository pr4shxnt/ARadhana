import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import { jwtVerify } from 'jose';
import { HttpError } from 'express-file-cluster';
import { pgPool } from '../lib/pgTx.js';
import { isUuid, resolveEntityId } from '../lib/ids.js';
import { evaluateProximity, confirmVisit } from '../lib/proximity.js';

interface TicketPayload {
  id: string;
  role: string;
  email: string;
  purpose: string;
}

export interface WsGpsPolicy {
  maxSampleAgeMs: number;
  maxFutureSkewMs: number;
  maxAcceptAccuracyMeters: number;
  maxConfirmAccuracyMeters: number;
  maxConfirmFixAgeMs: number;
  maxConfirmSampleAgeMs: number;
}

export const DEFAULT_WS_GPS_POLICY: Readonly<WsGpsPolicy> = {
  maxSampleAgeMs: 10_000,
  maxFutureSkewMs: 5_000,
  maxAcceptAccuracyMeters: 35,
  maxConfirmAccuracyMeters: 20,
  maxConfirmFixAgeMs: 10_000,
  maxConfirmSampleAgeMs: 12_000,
};

export interface AcceptedServerLocation {
  lat: number;
  long: number;
  accuracy: number;
  sampleTimestamp: number;
  receivedAt: number;
  seq: number;
}

export interface PathfinderWsOptions {
  policy?: Partial<WsGpsPolicy>;
  evaluateProximityFn?: typeof evaluateProximity;
  confirmVisitFn?: typeof confirmVisit;
  now?: () => number;
}

type LocationValidationResult =
  | { ok: true; location: AcceptedServerLocation }
  | { ok: false; code: string; message: string; seq?: number };

export function validateLocationFrame(
  parsed: Record<string, unknown>,
  lastAcceptedSeq: number,
  nowMs: number,
  policy: WsGpsPolicy,
): LocationValidationResult {
  const lat = parsed.lat;
  const long = parsed.long;

  if (
    typeof lat !== 'number' ||
    typeof long !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(long) ||
    lat < -90 ||
    lat > 90 ||
    long < -180 ||
    long > 180
  ) {
    return {
      ok: false,
      code: 'invalid_coordinates',
      message: 'expected finite coordinates lat in [-90, 90] and long in [-180, 180]',
    };
  }

  let seq: number;
  if (parsed.seq !== undefined) {
    if (typeof parsed.seq !== 'number' || !Number.isInteger(parsed.seq) || parsed.seq < 1) {
      return { ok: false, code: 'invalid_seq', message: 'seq must be a positive integer' };
    }
    if (parsed.seq <= lastAcceptedSeq) {
      return {
        ok: false,
        code: 'stale_seq',
        seq: parsed.seq,
        message: `out-of-order seq ${parsed.seq} <= last accepted ${lastAcceptedSeq}`,
      };
    }
    seq = parsed.seq;
  } else {
    seq = lastAcceptedSeq + 1;
  }

  let accuracy = 0;
  if (parsed.accuracy !== undefined && parsed.accuracy !== null) {
    if (typeof parsed.accuracy !== 'number' || !Number.isFinite(parsed.accuracy) || parsed.accuracy < 0) {
      return { ok: false, code: 'invalid_accuracy', seq, message: 'accuracy must be a finite non-negative number' };
    }
    if (parsed.accuracy > policy.maxAcceptAccuracyMeters) {
      return {
        ok: false,
        code: 'coarse_accuracy',
        seq,
        message: `accuracy ${parsed.accuracy.toFixed(1)}m exceeds ${policy.maxAcceptAccuracyMeters}m ceiling`,
      };
    }
    accuracy = parsed.accuracy;
  }

  let sampleTimestamp = nowMs;
  if (parsed.sampleTimestamp !== undefined && parsed.sampleTimestamp !== null) {
    if (
      typeof parsed.sampleTimestamp !== 'number' ||
      !Number.isFinite(parsed.sampleTimestamp) ||
      parsed.sampleTimestamp <= 0
    ) {
      return { ok: false, code: 'invalid_timestamp', seq, message: 'sampleTimestamp must be a positive finite ms timestamp' };
    }
    const sampleAgeMs = nowMs - parsed.sampleTimestamp;
    if (sampleAgeMs > policy.maxSampleAgeMs) {
      return {
        ok: false,
        code: 'stale_sample',
        seq,
        message: `GPS sample is ${Math.round(sampleAgeMs)}ms old (max ${policy.maxSampleAgeMs}ms)`,
      };
    }
    if (sampleAgeMs < -policy.maxFutureSkewMs) {
      return {
        ok: false,
        code: 'future_timestamp',
        seq,
        message: `GPS sample timestamp is ${Math.round(-sampleAgeMs)}ms in the future`,
      };
    }
    sampleTimestamp = parsed.sampleTimestamp;
  }

  return {
    ok: true,
    location: {
      lat,
      long,
      accuracy,
      sampleTimestamp,
      receivedAt: nowMs,
      seq,
    },
  };
}

export function validateConfirmationFix(
  lastLocation: AcceptedServerLocation | null,
  nowMs: number,
  policy: WsGpsPolicy,
): { ok: true; location: AcceptedServerLocation } | { ok: false; code: string; reason: string } {
  if (!lastLocation) {
    return { ok: false, code: 'no_location', reason: 'No location received yet.' };
  }
  const receivedAgeMs = nowMs - lastLocation.receivedAt;
  if (receivedAgeMs > policy.maxConfirmFixAgeMs) {
    return {
      ok: false,
      code: 'stale_fix',
      reason: `Last accepted location is ${Math.round(receivedAgeMs)}ms old (max ${policy.maxConfirmFixAgeMs}ms). Wait for a fresh GPS fix.`,
    };
  }
  const sampleAgeMs = nowMs - lastLocation.sampleTimestamp;
  if (sampleAgeMs > policy.maxConfirmSampleAgeMs) {
    return {
      ok: false,
      code: 'stale_fix',
      reason: `GPS sample timestamp is ${Math.round(sampleAgeMs)}ms old (max ${policy.maxConfirmSampleAgeMs}ms). Wait for a fresh GPS fix.`,
    };
  }
  if (lastLocation.accuracy > policy.maxConfirmAccuracyMeters) {
    return {
      ok: false,
      code: 'poor_accuracy',
      reason: `GPS accuracy (${Math.round(lastLocation.accuracy)}m) exceeds confirmation limit (${policy.maxConfirmAccuracyMeters}m).`,
    };
  }
  return { ok: true, location: lastLocation };
}

function rejectUpgrade(socket: { write(data: string): void; destroy(): void }, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\n\r\n`);
  socket.destroy();
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachPathfinderWebSocketServer(
  server: HttpServer,
  options: PathfinderWsOptions = {},
): void {
  const wss = new WebSocketServer({ noServer: true });
  const envFixAge = Number(process.env.ARADHANA_WS_MAX_CONFIRM_FIX_AGE_MS);
  const policy: WsGpsPolicy = {
    ...DEFAULT_WS_GPS_POLICY,
    ...(Number.isFinite(envFixAge) && envFixAge > 0 ? { maxConfirmFixAgeMs: envFixAge } : {}),
    ...(options.policy ?? {}),
  };
  const evalProximity = options.evaluateProximityFn ?? evaluateProximity;
  const confirmVisitImpl = options.confirmVisitFn ?? confirmVisit;
  const nowFn = options.now ?? (() => Date.now());

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '', 'http://internal');
    if (url.pathname !== '/ws/pathfinder') {
      return;
    }

    const ticket = url.searchParams.get('ticket');
    const rawPlaceId = url.searchParams.get('visiting_place_id');

    if (!ticket || !rawPlaceId) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    (async () => {
      let ticketPayload: TicketPayload;
      try {
        const secret = new TextEncoder().encode(process.env.JWT_SECRET);
        const { payload } = await jwtVerify(ticket, secret);
        ticketPayload = payload as unknown as TicketPayload;
      } catch {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      if (
        ticketPayload.purpose !== 'ws-ticket' ||
        !isUuid(ticketPayload.id) ||
        (ticketPayload.role !== 'user' && ticketPayload.role !== 'admin')
      ) {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      const accountTable = ticketPayload.role === 'admin' ? 'admins' : 'users';
      const account = (
        await pgPool().query<{ id: string; isActive: boolean }>(
          `SELECT id, "isActive" FROM ${accountTable} WHERE id = $1 LIMIT 1`,
          [ticketPayload.id],
        )
      ).rows[0];
      if (!account || !account.isActive) {
        rejectUpgrade(socket, 401, 'Unauthorized');
        return;
      }

      let visitingPlaceId: string;
      try {
        visitingPlaceId = await resolveEntityId('VisitingPlace', rawPlaceId);
      } catch (err) {
        if (err instanceof HttpError && err.statusCode === 400) {
          rejectUpgrade(socket, 400, 'Bad Request');
        } else {
          rejectUpgrade(socket, 404, 'Not Found');
        }
        return;
      }

      const place = (
        await pgPool().query<{ id: string }>(`SELECT id FROM places WHERE id = $1 LIMIT 1`, [visitingPlaceId])
      ).rows[0];
      if (!place) {
        rejectUpgrade(socket, 404, 'Not Found');
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, ticketPayload, visitingPlaceId);
      });
    })().catch(() => {
      rejectUpgrade(socket, 500, 'Internal Server Error');
    });
  });

  wss.on('connection', (ws: WebSocket, user: TicketPayload, visitingPlaceId: string) => {
    let lastAcceptedLocation: AcceptedServerLocation | null = null;
    let lastAcceptedSeq = 0;

    // Per-connection serialized coalescing queue (T-04-03, T-04-04):
    // - Newer valid locations replace any unstarted pendingLocation (burst coalescing)
    // - confirm_visit requests execute strictly in FIFO order against the latest accepted fix
    let pendingLocation: AcceptedServerLocation | null = null;
    const pendingConfirms: Array<{ routeIdRaw: string }> = [];
    let draining = false;
    let closed = false;

    ws.on('close', () => {
      closed = true;
      pendingLocation = null;
      pendingConfirms.length = 0;
    });

    async function drainQueue(): Promise<void> {
      if (draining) return;
      draining = true;
      try {
        while (!closed && (pendingConfirms.length > 0 || pendingLocation !== null)) {
          // Confirmations run strictly in order against the latest validated location.
          if (pendingConfirms.length > 0) {
            const job = pendingConfirms.shift()!;
            const check = validateConfirmationFix(lastAcceptedLocation, nowFn(), policy);
            if (!check.ok) {
              safeSend(ws, {
                type: 'visit_result',
                confirmed: false,
                code: check.code,
                reason: check.reason,
                route_id: job.routeIdRaw,
                seq: lastAcceptedLocation?.seq,
              });
              continue;
            }
            const loc = check.location;
            try {
              const routeId = await resolveEntityId('VisitingRoutes', job.routeIdRaw);
              const result = await confirmVisitImpl({
                userId: user.id,
                visitingPlaceId,
                routeId,
                lat: loc.lat,
                long: loc.long,
              });
              safeSend(ws, {
                type: 'visit_result',
                confirmed: result.confirmed,
                reason: result.confirmed ? undefined : result.reason,
                route_id: job.routeIdRaw,
                seq: loc.seq,
              });
              safeSend(ws, {
                type: 'progress',
                seq: loc.seq,
                ...result.progress,
              });
            } catch (err) {
              safeSend(ws, {
                type: 'error',
                message: err instanceof Error ? err.message : 'Unknown error',
                seq: loc.seq,
              });
            }
            continue;
          }

          if (pendingLocation !== null) {
            const loc = pendingLocation;
            pendingLocation = null;
            try {
              const result = await evalProximity({
                userId: user.id,
                visitingPlaceId,
                lat: loc.lat,
                long: loc.long,
              });
              // If an even newer location arrived while DB work was in flight, skip emitting
              // the obsolete intermediate progress frame — the loop will immediately process the latest fix.
              if (!closed && pendingLocation === null) {
                safeSend(ws, {
                  type: 'progress',
                  seq: loc.seq,
                  ...result,
                });
              }
            } catch (err) {
              safeSend(ws, {
                type: 'error',
                message: err instanceof Error ? err.message : 'Unknown error',
                seq: loc.seq,
              });
            }
          }
        }
      } finally {
        draining = false;
        if (!closed && (pendingConfirms.length > 0 || pendingLocation !== null)) {
          void drainQueue();
        }
      }
    }

    ws.on('message', (raw: RawData) => {
      let msg: unknown;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        safeSend(ws, { type: 'error', code: 'invalid_json', message: 'invalid JSON' });
        return;
      }

      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        safeSend(ws, { type: 'error', code: 'invalid_frame', message: 'expected JSON object frame' });
        return;
      }

      const parsed = msg as Record<string, unknown>;

      if (parsed.type === 'confirm_visit') {
        if (typeof parsed.route_id !== 'string' || !parsed.route_id.trim()) {
          safeSend(ws, {
            type: 'error',
            code: 'invalid_confirm',
            message: 'expected {type:"confirm_visit", route_id}',
          });
          return;
        }
        pendingConfirms.push({ routeIdRaw: parsed.route_id });
        void drainQueue();
        return;
      }

      if (parsed.type !== 'location') {
        safeSend(ws, {
          type: 'error',
          code: 'invalid_frame',
          message: 'expected {type:"location", lat, long} or {type:"confirm_visit", route_id}',
        });
        return;
      }

      const validated = validateLocationFrame(parsed, lastAcceptedSeq, nowFn(), policy);
      if (!validated.ok) {
        safeSend(ws, {
          type: 'error',
          code: validated.code,
          seq: validated.seq,
          message: validated.message,
        });
        return;
      }

      lastAcceptedLocation = validated.location;
      lastAcceptedSeq = validated.location.seq;
      pendingLocation = validated.location;
      void drainQueue();
    });
  });
}
