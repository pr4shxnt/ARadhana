# Phase 5 Research: Compass and AR Stability

**Phase:** `05-compass-and-ar-stability`
**Requirements:** `AR-01`, `AR-02`, `AR-03`, `AR-04`, `AR-05`
**Precondition:** Phase 4 single shared GPS session (`GpsSession`) and accepted ENU/WGS84 stream.

## 1. Audited Baseline Defects in Current Code

1. **Compass source alternation & missing tilt/screen-rotation math (`AR-01`):**
   - `client/src/pages/PathfinderPage.tsx:647-648` attaches the same listener to BOTH `deviceorientationabsolute` and `deviceorientation`. On Android Chrome both events fire interleaved: `deviceorientationabsolute` sets `calibrating(false)` and updates heading, then milliseconds later `deviceorientation` (`absolute: false`) overwrites heading with a relative angle and flips `calibrating(true)`.
   - `PathfinderPage.tsx:561` computes `(360 - e.alpha) % 360`, which assumes the phone is flat face-up. When held upright in portrait or rotated to landscape, `alpha` alone suffers tilt distortion and ignores `screen.orientation.angle`.
2. **Sample-rate-dependent smoothing & 30–60Hz React rerender storm (`AR-02`, `AR-03`):**
   - `PathfinderPage.tsx:549` uses fixed-step `prev + 0.15 * diff`, making smoothness and lag vary wildly across 15Hz/30Hz/60Hz/120Hz sensors.
   - `PathfinderPage.tsx:551` calls `setHeadingDisplay(Math.round(smoothedHeadingRef.current))` on EVERY orientation event — triggering 30–60Hz full-component React rerenders of the 1,441-line `PathfinderPage`!
   - `PathfinderPage.tsx:115` sets `arjs-device-orientation-controls="smoothingFactor: 0.8"`, which causes heavy orientation lag; must be measured against lower/time-aware smoothing on recorded traces before selecting tuning.
   - `PathfinderPage.tsx:338-347` spawns a standalone `requestAnimationFrame(follow)` loop for video entity positioning instead of a unified A-Frame component with smooth GPS camera interpolation preventing camera teleports.
3. **Media transitions, Three.js GPU disposal & overlay z-index occlusion (`AR-04`):**
   - `PathfinderPage.tsx:359, 534` removes `<a-video>` / `<a-entity gltf-model>` DOM nodes without traversing and disposing Three.js `BufferGeometry`, `Material`, `Texture`, `VideoTexture`, or releasing detached `<video>` buffers. Repeated waypoint transitions accumulate GPU memory and reload assets cold on arrival.
   - Phase 1 baseline (`docs/verified-baseline.md`) recorded that fullscreen `Play video` (`z-40`) and `model3d` `.touch-none` (`z-40`) layers occlude the `End navigation` button (`z-20`).
4. **Visual-anchor strategy & capability-gated fallback (`AR-05`):**
   - Vendored bundles in `client/public/vendor/` are `aframe.min.js` (1.6.0, 1.4 MB), `aframe-ar.js` (AR.js 3.4.7, 1.68 MB), `ar-threex-location-only.js` (8.3 KB), and `aframe-look-at-component.min.js` (1.2 KB).
   - No visual-anchor (image/marker/WebXR hit-test) evaluation or capability fallback exists yet; `PathfinderPage.tsx:406-409` currently guesses a fixed `GROUND_DROP = 1.4` m with no visual lock.

## 2. Target Architecture

- **`client/src/lib/tracking/compass.ts` (`AR-01`, `AR-02`):**
  - **Source arbitration:** Priority order `webkitCompassHeading` (iOS) → `deviceorientationabsolute` (`absolute === true`) → labeled `relative` fallback (only after explicit fallback window if no absolute event arrives; once an absolute source is locked, relative `deviceorientation` events are ignored so sources never alternate).
  - **Tilt & screen-rotation compensation:** Convert `(alpha, beta, gamma)` via standard W3C Z-X'-Y'' rotation matrix to world-space camera forward vector `-Z_device`, project onto horizontal East-North plane, and apply `screen.orientation.angle` (0/90/180/270°) so upright portrait, tilted, and landscape holds yield consistent true/magnetic heading.
  - **Time-aware circular filter:** `alpha(dt) = 1 - Math.exp(-dt / tauMs)` applied to shortest-arc angular delta around 359°↔0°, benchmarked on stationary noise, fast 180° turns, and 15Hz→60Hz→120Hz rate switches against the baseline `0.15` fixed-step filter.
- **`client/src/lib/ar/arSceneComponents.ts` (`AR-03`):**
  - Register focused A-Frame components (`aradhana-smooth-gps-camera`, `aradhana-video-anchor`, `aradhana-orientation-rig`) running inside A-Frame's own render tick (`tick(time, dt)`) with smooth ENU interpolation (preventing camera teleports on GPS updates) and guaranteed `remove()` cleanup — zero extra `requestAnimationFrame` loops and zero sensor-frequency React `setState` calls (HUD heading text updates via imperative DOM ref or <= 4Hz throttled display sync).
- **`client/src/lib/ar/mediaManager.ts` (`AR-04`):**
  - Pre-warms upcoming waypoint image/video metadata and GLB fetches bounded to active + next waypoint; explicitly traverses `object3D` on unmount/transition to call `.geometry.dispose()`, `.material.dispose()`, `.map.dispose()`, and tears down `<video>` `srcObject`/`src` + `load()`; lifts the `End navigation` control above media interaction layers (`z-50`).
- **`client/src/lib/ar/visualAnchor.ts` (`AR-05`):**
  - Audits vendored AR.js 3.4.7 / WebXR capability detection (`navigator.xr?.isSessionSupported('immersive-ar')` + AR.js marker/NFT capability probe), builds a representative landmark visual-anchor prototype (e.g., Pashupatinath Nandi Statue / Orchid Main Gate marker/image target) with measured placement stability and automatic fallback to stabilized compass + anchored media whenever tracking is unsupported or loses lock.
