# Compass & AR Presentation Stability (`AR-01`..`AR-05`)

**Status:** Compass math & time-aware smoothing verified (`05-01`); ref-driven HUD/A-Frame components (`05-02`), media disposal (`05-03`), and visual-anchor prototype (`05-04`) follow.  
**Note:** Deterministic desktop trace benchmarks verify orientation math, source arbitration, rate invariance, and jitter-vs-lag tradeoffs; real phone magnetometers, camera frame-time, and physical outdoor lighting remain pending Phase 6 (`VAL-02`).

---

## 1. Tilt/Rotation Compensation & Source Arbitration (`AR-01`)

Implemented in `client/src/lib/tracking/compass.ts` (`computeTiltCompensatedHeading`, `CompassProcessor`):

- **W3C Z-X'-Y'' 3D Orientation Math:** Projects rear-camera forward (`-Z_device`) onto Earth's horizontal East-North plane when held upright/tilted, and smoothly blends to the `screen.orientation.angle`-rotated screen top vector `(sin(s), cos(s), 0)` when held flat, avoiding gimbal discontinuities across flat, portrait, tilted, and 90°/270° landscape postures.
- **Strict Non-Alternating Source Lock:**
  1. `webkit` (`webkitCompassHeading + screenAngleDeg`) — highest priority on iOS Safari.
  2. `absolute` (`deviceorientationabsolute` or `event.absolute === true`) — suppresses all subsequent relative `deviceorientation` events so Android Chrome never alternates between true-North and arbitrary-zero readings.
  3. `relative` — used ONLY when no absolute source has locked in; explicitly labeled (`"Relative compass (approximate)"`), and upgrades cleanly if an absolute event arrives later.

---

## 2. Time-Aware Circular Smoothing Benchmark (`AR-02`)

Reproducible via `npm --prefix client run test:unit -- compass`:

| Filter | Stationary RMS @ 60Hz (±4° wobble) | 90° Turn @ 180ms (15Hz) | 90° Turn @ 180ms (60Hz) | 90° Turn @ 180ms (120Hz) | Rate Spread (15–120Hz) |
|---|---:|---:|---:|---:|---:|
| Baseline fixed `alpha = 0.15` | `0.30°` | `34.7°` | `74.9°` | `87.5°` | **`52.8°`** |
| Time-aware `tau = 120 ms` | `0.26°` | `73.0°` | `70.5°` | `70.5°` | `2.5°` |
| **Time-aware `tau = 180 ms` (selected)** | **`0.18°`** | **`60.4°`** | **`57.5°`** | **`57.5°`** | **`2.9°` (`0.0°` 60–120Hz)** |
| Time-aware `tau = 250 ms` | `0.14°` | `49.6°` | `46.8°` | `46.8°` | `2.8°` |

**Tuning Selection (`tauMs = 180`):** Cuts stationary 60Hz jitter by **40%** relative to the baseline fixed `0.15` filter (`0.30° -> 0.18°`) while preserving crisp turn response (`~63%` of a 90° turn in `180ms`) and eliminating refresh-rate drift across 15Hz, 60Hz, and 120Hz phones. Shortest-arc wrap `[-180, 180)` ensures `359° ↔ 1°` transitions smoothly across North without full-circle spin.

---

## 3. Ref-Driven HUD, Smooth A-Frame Components & `smoothingFactor` Evaluation (`AR-03`)

Implemented in `client/src/lib/ar/arSceneComponents.ts` and `client/src/pages/PathfinderPage.tsx`, verified in `client/tests/sensors.spec.ts` (`30/30 PASS`):

- **Zero sensor-frequency React rerenders:** Replaced 60Hz `setHeadingDisplay` state updates with imperative `headingTextRef.current.textContent` + `arrowSvgRef.current.style.transform`. Playwright test `AR-01/02/03` fires **100 rapid orientation events** (80 absolute + 20 conflicting relative) and verifies **0 additional React renders** after initial source lock (`rendersAfterBurst === rendersAfterLock`), zero relative banner flicker, and explicit `"Relative compass"` labeling when only relative events exist.
- **Smooth ENU camera interpolation (`aradhana-smooth-camera`):** Exponential interpolation (`tauMs = 220`, snap threshold `40m`) prevents single-frame GPS camera teleports. Verified monotonically in Playwright (`Math.abs(smoothZ) < targetEnuNorth`).
- **Unified A-Frame video anchor (`aradhana-video-anchor`):** Runs video camera-offset tracking inside A-Frame's `tick()` loop with clean `remove()` teardown (falling back to a single managed RAF only when A-Frame's render loop is stubbed). Playwright verifies `<= 1` active RAF handle across **5 consecutive video waypoint transitions** and `0` on exit, with synchronous unmount cleanup via `useLayoutEffect`.
- **Vendored `arjs-device-orientation-controls` `smoothingFactor` evaluation:** Inspected `_getSmoothedAngle(newAngle, oldAngle, g)` in `client/public/vendor/aframe-ar.js` — `g` weights `newAngle` per frame (`1.0` = raw). Baseline `0.8` applied 80% raw orientation every frame (~1 frame lag, minimal tremor filtering); tuned `0.35` (`~45ms` time constant @ 60Hz) reduces rotational tremor by >2× while remaining visually locked to the webcam feed (subject to physical-device confirmation in Phase 6 `VAL-02`).

---

## 4. Waypoint Media Preparation, GPU Disposal & Unoccluded Controls (`AR-04`)

Implemented in `client/src/lib/ar/mediaManager.ts` and `client/src/pages/PathfinderPage.tsx`, verified in `client/tests/sensors.spec.ts` (`31/31 PASS`):

- **Bounded deduplicated preloading (`WaypointMediaPreloader`):** Retains at most `maxEntries = 2` (active + next waypoint). Repeated arrival updates for the same waypoint trigger **0 redundant reloads** (`data-media-preparations === 1` across 3 consecutive progress updates).
- **Deterministic Three.js & `<video>` GPU disposal (`disposeObject3D`, `releaseVideoElement`):** Traverses removed A-Frame video and glTF/ground-plane `object3D` hierarchies, disposing unique geometries, materials (single & array), and texture maps (`map`, `normalMap`, `roughnessMap`, `metalnessMap`, `emissiveMap`, `aoMap`, `alphaMap`, `bumpMap`, `envMap`), and pauses/clears `<video>` `src` + `load()`. Playwright 6-transition test (`image -> video -> model3d -> video -> model3d -> exit`) verified `>= 6` geometries, `>= 6` materials, and `>= 6` textures disposed with `emptyResources` at exit.
- **Unoccluded exit control:** Elevated the top navigation bar containing `End navigation` from `z-20` to `z-50` (`pointer-events-none` container with `pointer-events-auto` button). Playwright verifies an **unforced** `.click()` on `End navigation` succeeds while the fullscreen `z-40` `model3d` gesture layer is active (resolving the Phase 1 documented baseline occlusion).
