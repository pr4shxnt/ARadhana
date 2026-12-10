# Phase 5 Implementation Patterns

## Established Local Analogs

- **Imperative HUD updates:** `arrowSvgRef` / `distTextRef` in `client/src/pages/PathfinderPage.tsx:212-230` already avoid React rerenders for the SVG arrow; extend this exact ref-driven pattern to the heading readout (`headingTextRef`) and compass mode badge so 60Hz orientation events produce 0 React rerenders.
- **Deterministic Playwright sensor harness:** `client/tests/helpers/sensors.ts` and `client/tests/sensors.spec.ts` already drive `deviceorientation` / `deviceorientationabsolute` and controlled A-Frame/THREE scene stubs; extend them to count React renders, verify zero RAF accumulation across 5+ waypoint transitions, and verify Three.js `.dispose()` calls.
- **Vendor script loading:** `client/src/lib/loadScript.ts` loads local `/vendor/*.js` without external CDN dependencies; keep all audited AR assets local and verify versions before replacing any vendor file.

## Explicit Anti-Patterns to Prevent

1. **Never call React `setState` inside `deviceorientation` or `requestAnimationFrame` callbacks** — write to refs/DOM directly and throttle any necessary UI state transitions (e.g., mode change `absolute` → `relative`).
2. **Never alternate between `deviceorientationabsolute` and relative `deviceorientation` readings** — once an absolute source is active, suppress non-absolute events completely.
3. **Never remove A-Frame video or glTF entities without disposing Three.js geometries, materials, and textures** — DOM `.remove()` alone leaks WebGL GPU resources on mobile browsers.
4. **Never promise universal WebXR/SLAM or mark physical-device visual tracking passed from desktop tests** — document capability gating, fallback behavior, and real-device requirements honestly.
