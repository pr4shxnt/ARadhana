# Shared GPS Pipeline & Arrival Policy (`GPS-02`, `GPS-03`, `GPS-05`)

**Status:** Core pure tracking modules verified on deterministic traces (`04-01`); server WS hardening (`04-02`) and single-watch `PathfinderPage` wiring (`04-03`) follow.  
**Note:** Desktop trace replays verify deterministic algorithms, rejection boundaries, and jitter-vs-lag tradeoffs; real outdoor GNSS/multipath performance requires physical-phone trials in Phase 6 (`VAL-02`).

---

## 1. Architecture & Module Responsibilities

| Module | Role |
|---|---|
| `client/src/lib/tracking/enu.ts` | Local tangent-plane WGS84 ↔ East/North meter projection (`wgs84ToEnu`, `enuToWgs84`), Haversine distance, and true-North forward bearing matching `server/src/lib/proximity.ts`. |
| `client/src/lib/tracking/gpsFilter.ts` | Strict sample validation + bounded 2D ENU Kalman filter (`GpsFilter`). Preserves `rawLat`, `rawLng`, `rawAccuracyMeters`, and `sampleTimestamp`; guarantees `reportedAccuracyMeters = Math.max(rawAccuracyMeters, filterStdDevMeters)` so smoothing never claims tighter GNSS certainty than reported by the device. |
| `client/src/lib/tracking/arrivalState.ts` | Quality-gated dwell & separate entry/exit hysteresis state machine (`ArrivalStateMachine`). Entry strictly requires `distanceMeters <= thresholdMeters` (never inflated) and `accuracyMeters <= maxArrivalAccuracyMeters` sustained for `dwellMs`; exit requires `distanceMeters > thresholdMeters + exitHysteresisMeters`. |
| `client/src/lib/tracking/localGuidance.ts` | Versioned route snapshot engine (`LocalGuidanceEngine`) updating distance and bearing locally on every accepted fix while enforcing monotonic `seq` ordering on authoritative server progress updates. |

---

## 2. Selected Default Thresholds & Tested Boundaries

All defaults are configurable per instance and tested on **both sides of every boundary** in `client/tests/tracking/gps-pipeline.test.ts`:

| Parameter | Default | Accepted Side Tested | Rejected / Triggered Side Tested | Rationale |
|---|---:|---|---|---|
| `maxSampleAgeMs` | `10_000 ms` | `age = 10_000 ms` accepted | `age = 10_001 ms` rejected (`stale_sample`) | Prevents cached OS locations from authorizing arrivals or corrupting guidance. |
| `maxFutureSkewMs` | `5_000 ms` | `skew = 0 ms` accepted | `skew = +5_001 ms` rejected (`future_timestamp`) | Rejects corrupted device clocks while allowing minor clock jitter. |
| `maxAcceptAccuracyMeters` | `35 m` | `accuracy = 35.0 m` accepted | `accuracy = 35.1 m` rejected (`coarse_accuracy`) | Keeps cell-tower/Wi-Fi coarse fixes out of ENU filter & guidance. |
| `maxSpeedMps` / jump slack | `8 m/s` (`min 12m`, `1.5×acc`) | `1.5 m` in `1 s` accepted | `180 m` spike in `1 s` rejected (`impossible_jump`) without corrupting state | Blocks multipath teleports while permitting brisk walking/jogging. |
| `processNoiseMps` | `1.8 m/s` | Gain bounded `[0.12, 0.85]` | Dropout `>= 15_000 ms` re-initializes directly | Balances stationary RMS smoothing against responsive walking turns. |
| `thresholdMeters` (entry) | Place setting (default `10 m`) | `9.9 m` enters `dwelling` | `10.1 m` sustained `5 s` stays `approaching` | Never inflates checkpoint reward radius above server threshold. |
| `maxArrivalAccuracyMeters` | `20 m` | `8 m` permits dwell/arrival | `21 m` inside `8 m` stays `poor_accuracy` | Prevents noisy fixes from triggering false arrivals. |
| `dwellMs` | `2_000 ms` | `2_000 ms` transitions to `arrived` | `1_999 ms` remains `dwelling` | Filters transient single-sample dips across the geofence edge. |
| `exitHysteresisMeters` | `5 m` | `9.1–14.9 m` stays `arrived` (0 chatter) | `15.1 m` exits to `approaching` | Eliminates repeated prompt open/close chatter along noisy boundaries. |

---

## 3. Deterministic Trace Benchmark Results (Before vs. After)

Measured via `npm --prefix client run test:unit -- gps-pipeline` (Node 22.23.2, deterministic Orchid College campus coordinates `27.702018, 85.348198`):

| Trace Scenario | Raw Baseline | Filtered / Hysteresis Pipeline | Outcome |
|---|---:|---:|---|
| Stationary multipath trace (40 samples @ 1 Hz, ±3.2–5.0m noise, `acc=8m`) | `3.46 m` RMS | **`0.67 m` RMS** (`reportedAccuracyMeters = 8.0 m`) | **80.5% RMS jitter reduction** with zero false certainty tightening |
| Walking + 90° turn trace (30 samples @ 1 Hz, `1.4 m/s`, `acc=6m`) | `0.00 m` (unsmoothed) | **`2.43 m` mean lag / `2.67 m` max lag** | Responsive turn tracking (~1.7 s steady lag) |
| Boundary oscillation straddling `10 m` (`9.1m–14.9m`, 8 samples) | `>= 6` prompt toggles | **`0` prompt toggles** (clean exit at `15.1 m`) | Chatter eliminated without widening entry/reward radius |
| Reordered server `seq` (`seq=1` after `seq=2`, stale `distanceMeters=999`) | Overwrites HUD | Ignored (`stale_seq`); local fix recomputes `< 40 m` | Zero guidance stall or waypoint regression |

---

## 4. Server WebSocket Validation, Fix-Age Policy & Burst Coalescing (`GPS-04`)

Implemented in `server/src/ws/pathfinder.ts` and verified against real PostgreSQL 18 in `server/tests/pg-ws-gps.test.ts` (`2/2 PASS`):

| Server Policy Rule | Default | Behavior on Violation |
|---|---:|---|
| Finite WGS84 coordinates | `lat ∈ [-90, 90]`, `long ∈ [-180, 180]` | Emits `error (code: invalid_coordinates)` without updating `lastAcceptedLocation` |
| Monotonic sequence number | `seq > lastAcceptedSeq` | Emits `error (code: stale_seq)` without overwriting newer fix; every `progress`/`visit_result` echoes `seq` |
| Tracking accuracy cap | `accuracy <= 35 m` | Emits `error (code: coarse_accuracy)` (negative/NaN emits `invalid_accuracy`) |
| Receipt sample freshness | `now - sampleTimestamp <= 10_000 ms`, future skew `<= 5_000 ms` | Emits `error (code: stale_sample | future_timestamp)` |
| Confirmation fix-age cap | `now - receivedAt <= 10_000 ms`, `now - sampleTimestamp <= 12_000 ms` | Refuses `confirm_visit` with `visit_result { confirmed: false, code: 'stale_fix' }` |
| Confirmation accuracy cap | `accuracy <= 20 m` (never relaxes `visit_threshold_meters`) | Refuses `confirm_visit` with `visit_result { confirmed: false, code: 'poor_accuracy' }` |
| Per-connection serialization & coalescing | 1 in-flight async operation per socket | Verified under 60ms artificial DB latency: 30-frame flood coalesces into `<= 2` `evaluateProximity` calls with `maxConcurrency === 1` and `confirm_visit` executing strictly against latest `seq=31` |

---

## 5. Single-Watch Session, Recovery States & Physical-Device Boundary (`GPS-01`, `GPS-06`)

- **Single geolocation watch (`GPS-01`):** `AR_SCENE_HTML` in `client/src/pages/PathfinderPage.tsx` no longer mounts `gps-new-camera`. Instead, `<a-camera id="camera" data-gps-bridge="session">` receives accepted ENU fixes from the sole `GpsSession` controller (`client/src/lib/tracking/gpsSession.ts`). Verified across 3 start/stop/restart cycles in Playwright (`watches === 1` active, `emptyResources` after every exit/unmount).
- **Recovery states (`GPS-06`):**

| Condition | State | Visible HUD Behavior | Recovery / Safety Guarantee |
|---|---|---|---|
| `GeolocationPositionError.code === 1` | `permission_denied` | Recovery banner instructing user to enable location access | Banner clears automatically once valid fix resumes |
| `GeolocationPositionError.code === 2` | `sensor_unavailable` | Recovery banner advising outdoors / location services check | Banner clears automatically once valid fix resumes |
| `GeolocationPositionError.code === 3` | `timeout` | Recovery banner noting timeout & awaiting fresh fix | Banner clears automatically once valid fix resumes |
| Accuracy `> 20 m` (accepted `<= 35 m`) | `degraded_accuracy` | Banner displaying raw uncertainty `±Xm` | Arrival dwell paused; server refuses confirmation `> 20 m` |
| No accepted fix for `10_000 ms` | `stale_fix` | Stale GPS banner | Watchdog clears `arrived` / `canConfirm` |
| Unexpected WS close / error | `reconnecting` | Reconnecting banner; `"I have arrived"` disabled | Exponential backoff (`1s..8s`) fetches fresh `/ws/ticket`, preserves sole watch (`watches === 1`), clears `confirming`, and **never replays** stale `confirm_visit` (`T-04-05`) |

- **Physical-Device Boundary (`T-04-07`, `VAL-02`):** All Phase 4 measurements above come from **deterministic desktop trace replays, controlled Chromium Playwright sensor tests, and real PostgreSQL 18 WebSocket integration tests**. Real outdoor multipath, phone GNSS chipsets, urban canyon drift, and physical Android/iPhone camera+compass behavior remain **pending Phase 6 (`VAL-02`)** and are NOT claimed as physical-device acceptance here.

---

## 6. Composite Phase 4 Regression Gate Commands

Reproducible verification command:

```bash
npm --prefix client run test:unit && \
npm --prefix client run lint -- --max-warnings 0 && \
npm --prefix client run test:lint && \
npm --prefix client run test:typecheck && \
npm --prefix client run build && \
npm --prefix client run test:baseline && \
npm --prefix server run build && \
npm --prefix server run test:pg
```
