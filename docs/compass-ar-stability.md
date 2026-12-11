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
