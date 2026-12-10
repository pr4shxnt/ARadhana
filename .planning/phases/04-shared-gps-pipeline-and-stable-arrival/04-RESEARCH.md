# Phase 4 Research: Shared GPS Pipeline and Stable Arrival

**Phase:** `04-shared-gps-pipeline-and-stable-arrival`
**Requirements:** `GPS-01`, `GPS-02`, `GPS-03`, `GPS-04`, `GPS-05`, `GPS-06`
**Precondition:** Phase 1 deterministic sensor replay harness (`client/tests/helpers/sensors.ts`, `client/tests/sensors.spec.ts`) and Phase 3 PostgreSQL runtime (`server/src/ws/pathfinder.ts`, `server/src/lib/proximity.ts`).

## 1. Audited Baseline Defects in Current Code

1. **Duplicate geolocation watches (`GPS-01`):**
   - `client/src/pages/PathfinderPage.tsx:114` embeds `<a-camera gps-new-camera="gpsMinDistance: 3">`, which starts AR.js's internal `navigator.geolocation.watchPosition`.
   - `client/src/pages/PathfinderPage.tsx:602` starts a second `navigator.geolocation.watchPosition` inside `ws.onopen` to transmit telemetry.
   - Result: two unsynchronized watches fight for GPS fixes, double power usage, and cause AR camera teleports unrelated to accepted navigation fixes.
2. **Unfiltered & unvalidated fixes (`GPS-02`):**
   - `PathfinderPage.tsx:605` forwards raw `latitude`, `longitude`, `accuracy` without checking finiteness, `pos.timestamp` staleness, accuracy thresholds, or impossible speed jumps.
   - No local ENU (East/North meter) filtering exists; raw satellite jitter passes directly to guidance and AR.
3. **Server-coupled guidance (`GPS-03`):**
   - `PathfinderPage.tsx:212-234` only updates HUD distance and bearing when a WebSocket `progress` message arrives. High latency freezes distance/bearing; delayed responses can regress displayed guidance.
4. **Unvalidated, unserialized server WS location state (`GPS-04`):**
   - `server/src/ws/pathfinder.ts:58-119` stores only `{ lat, long }` with no `accuracy`, `sampleTimestamp`, `receivedAt`, or sequence number `seq`.
   - `confirm_visit` does not enforce fix age or accuracy bounds.
   - `ws.on('message', async ...)` runs concurrent handlers without per-connection serialization/coalescing, permitting stale `location` handlers to overwrite newer state or race with `confirm_visit`.
5. **Single-sample arrival chatter (`GPS-05`):**
   - `server/src/lib/proximity.ts:125` computes `arrived: distance <= thresholdMeters` on each single sample; `PathfinderPage.tsx:586` clears `dismissedWaypointId` on any single `!msg.arrived` sample, causing prompt open/close chatter along noisy geofence boundaries.
6. **Silent errors and missing reconnect recovery (`GPS-06`):**
   - `PathfinderPage.tsx:608` passes `() => {}` as the geolocation error callback — `PERMISSION_DENIED`, `POSITION_UNAVAILABLE`, and `TIMEOUT` are completely silent.
   - No `ws.onclose` / `ws.onerror` reconnect flow exists; no stale-fix banner exists.

## 2. Architecture of the Shared GPS Pipeline

```
navigator.geolocation.watchPosition (SINGLE owned watch)
  │
  ▼
GpsPipeline (client/src/lib/tracking/gpsFilter.ts)
  ├── Validate finite lat/lng/accuracy/sampleTimestamp
  ├── Reject stale (age > maxSampleAgeMs), coarse (accuracy > maxAcceptAccuracyMeters),
  │   and physically impossible jumps (ENU velocity > maxSpeedMps + accuracy margin)
  ├── Local ENU meter filter (bounded alpha-beta / Kalman in East/North meters)
  │   preserving raw metadata (rawLat, rawLng, rawAccuracyMeters, sampleTimestamp)
  │   — NEVER reporting filtered uncertainty as tighter than rawAccuracyMeters
  ▼
AcceptedFix Stream (single source of truth)
  ├──► LocalGuidance (client/src/lib/tracking/localGuidance.ts)
  │      - Uses versioned route snapshot + active waypoint index
  │      - Computes local Haversine distance & bearing immediately on every accepted fix
  │      - Immune to WS network lag or reordered server frames
  ├──► ArrivalStateMachine (client/src/lib/tracking/arrivalState.ts)
  │      - Quality gate (accuracy <= maxArrivalAccuracyMeters)
  │      - Entry radius <= thresholdMeters (never inflates reward radius)
  │      - Sustained dwell window (dwellMs) before emitting arrived=true
  │      - Wider exit hysteresis radius (thresholdMeters + exitHysteresisMeters)
  ├──► AR Camera Position Bridge
  │      - Feeds accepted ENU/WGS84 coordinates to A-Frame camera without gps-new-camera watch
  └──► Telemetry Client (sequenced WS frames)
         - Sends { type: 'location', seq, lat, long, accuracy, sampleTimestamp }
         - Rate-bounded; ignores stale/out-of-order server seq replies
         - Reconnects with fresh /ws/ticket; never replays stale confirm_visit actions
```

## 3. Threshold Selection Policy (Evidence-First)

Per `REQUIREMENTS.md` Acceptance and Measurement Policy:
- Do NOT hardcode arbitrary thresholds without Phase 1 trace replay evidence.
- Build a deterministic trace benchmark suite (`client/tests/tracking/gps-replay.test.ts` + Playwright sensor traces) covering:
  1. Stationary noisy trace (measuring RMS meter jitter before vs. after filtering).
  2. Walking turn & approach trace (measuring step-response lag in meters/seconds).
  3. Impossible teleport spike & stale-timestamp injection (proving rejection without corrupting filter state).
  4. Noisy boundary oscillation trace straddling `thresholdMeters` (proving zero prompt open/close chatter with dwell + exit hysteresis, and proving arrival NEVER triggers outside `thresholdMeters`).
- Record the selected defaults and tested boundary values in `docs/gps-pipeline.md`.
