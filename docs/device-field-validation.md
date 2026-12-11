# Physical Mobile Device Field Validation Protocol & Status (`VAL-02`)

**Status:** **PENDING — Physical Android & iPhone sessions required** (Task `06-02-01` matrix/budgets/protocol complete; Task `06-02-02` blocking human-verify checkpoint awaiting physical devices on an HTTPS origin).  
**Honesty Policy (`T-06-02`):** Desktop Playwright, synthetic sensor traces, and Demo Mode runs are **never** substituted for physical-phone GNSS, magnetometer, camera, or thermal/frame-time measurements. `VAL-02` remains explicitly `PENDING` until both Android Chrome and iOS Safari field logs below are populated from real outdoor trials.

---

## 1. Target Physical Device & Browser Matrix

| Platform | Target Device / OS | Target Browser | Required Origin | Compass Source Expected | Visual Anchor Mode Expected | Trial Status |
|---|---|---|---|---|---|---|
| **Android** | Mid-range Android 13–15 phone with GPS + magnetometer + gyroscope | Chrome Stable (latest) | HTTPS (LAN reverse proxy / tunnel with valid TLS cert) | `deviceorientationabsolute` (`absolute: true`) | `marker` (or `webxr`) with compass fallback | **PENDING** |
| **iPhone (iOS)** | iPhone (iOS 17–18) with GPS + compass + rear camera | Safari (WebKit) | HTTPS (valid TLS cert required for `DeviceOrientationEvent.requestPermission()` & `getUserMedia`) | `webkitCompassHeading` | `marker` with compass fallback | **PENDING** |

---

## 2. Quantitative Release Budgets (vs. Phase 4 & 5 Desktop Baselines)

| Metric | Desktop Baseline / Pipeline Reference | Field Release Budget | How to Measure |
|---|---|---|---|
| **Stationary GPS drift (filtered)** | `3.46 m` raw → `0.67 m` filtered RMS (`docs/gps-pipeline.md`) | `<= 3.5 m` RMS outdoors under open sky; raw `reportedAccuracyMeters` displayed honestly | Hold phone still for 60s at a known landmark; log `rawAccuracyMeters` vs filtered position scatter |
| **Boundary arrival chatter** | `>= 6` naive toggles → `0` toggles (`docs/gps-pipeline.md`) | **`0`** unintended prompt close/reopen cycles while standing within `thresholdMeters + 5 m` | Stand at `thresholdMeters - 1 m` for 60s; confirm prompt opens once after `>= 2s` dwell and stays steady |
| **Compass stationary jitter** | `0.30°` baseline → `0.18°` @ `tau=180ms` (`docs/compass-ar-stability.md`) | `<= 3.0°` RMS visual wobble held upright; zero `absolute`/`relative` banner flickering | Hold upright for 30s; verify `hdg` readout stays steady and `Relative compass` banner never flickers on |
| **Compass 90° turn response** | `57.5°` (63.2%) reached in `180 ms` | Smooth convergence within `<= 600 ms`, no reverse spin across `359° ↔ 0°` | Turn 90° clockwise & counter-clockwise across North; inspect arrow & `hdg` |
| **AR camera frame time (p95)** | 0 sensor-frequency React renders in Playwright | `p95 <= 33 ms` (`>= 30 fps`) during active webcam + HUD + 3D/video overlay | Chrome DevTools remote Performance trace (Android) / Safari Web Inspector Timelines (iOS) |
| **Media transition & memory** | `>= 6` Three.js disposals verified in Playwright | Clean transition `< 1.5 s` on 4G/Wi-Fi; zero WebGL context loss across 6+ stops; `End navigation` clickable without obstruction | Walk 5+ mixed photo/video/3D stops; tap `End navigation` during active 3D model and video |
| **Visual-anchor lock & fallback** | `docs/visual-anchor-prototype.md` | Marker locks cleanly in shade/indirect light; stepping away/covering camera falls back within `<= 3.5 s` without blank screen | Test at Nandi Statue / printed Hiro marker; cover lens to verify `"Visual lock lost — using compass anchor fallback"` |

---

## 3. Repeatable HTTPS Field Setup & 5-Scenario Capture Protocol

### Prerequisites (Run on Host with PostgreSQL + Redis + HTTPS Tunnel)
1. Start PostgreSQL and run migrations + repeatable seeds (`npm --prefix server run pg:efc -- migrate` and `npm --prefix server run seed:orchid && npm --prefix server run seed:pashupati`).
2. Start backend (`npm --prefix server run build && npm --prefix server run start`) with `CROSS_SITE_COOKIES=true` if API & client sit on different HTTPS origins, and `CORS_ORIGINS=<https-client-origin>`.
3. Serve client over HTTPS (`VITE_API_URL=<https-api>/v1/api`, `VITE_WS_URL=<wss-api>`).

### 5 Required Field Scenarios (Execute on Both Android Chrome & iOS Safari)
1. **Stationary (60s):** Stand at checkpoint 0 outdoors. Verify single GPS fix acquisition, displayed raw `±m` uncertainty, steady arrow/heading, and zero `Relative compass` flicker.
2. **Walking + Turning (3+ stops):** Walk at normal pace (~1.2–1.5 m/s) across at least one 90° turn and across North (`359° ↔ 0°`). Verify local distance/bearing updates smoothly even under throttled cellular latency and zero camera teleports.
3. **Boundary Dwell (60s):** Approach a checkpoint edge (`thresholdMeters = 10 m`). Verify prompt does **not** open outside `10 m`, opens once after `>= 2 s` dwell inside `10 m`, does **not** chatter on minor 1–3 m GPS drift, and confirms cleanly via `"I have arrived"`.
4. **Interrupted / Reconnect Tour:** Mid-tour, toggle Airplane Mode on for 15 seconds (or lock screen / background tab), observe `"Connection lost — reconnecting…"` and/or `"GPS signal is stale"` banners, restore network, verify reconnect without duplicating watches or replaying stale confirmations, and complete the tour + quiz + reward redemption.
5. **Media & Visual-Anchor / Fallback:** Open video, image, and 3D model checkpoints; test marker lock + lens-cover fallback; tap `End navigation` while 3D model is active; verify clean exit to Explore gate with `"Badge earned"` and `"Give quiz"` immediately visible.

---

## 4. Recorded Physical Field Session Log

### Android Chrome Session
- **Status:** `PENDING` (no physical Android handset connected during automated execution)
- **Device / OS / Browser:** _TBD_
- **Location & Date:** _TBD_
- **Results (Scenarios 1–5):** _Pending operator execution_

### iPhone (iOS Safari) Session
- **Status:** `PENDING` (no physical iPhone connected during automated execution)
- **Device / OS / Browser:** _TBD_
- **Location & Date:** _TBD_
- **Results (Scenarios 1–5):** _Pending operator execution_
