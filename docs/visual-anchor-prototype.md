# Representative Visual-Anchor Prototype & Vendor Audit (`AR-05`)

**Date:** 2026-12-11  
**Representative Landmarks:** Nandi Statue (Pashupatinath Temple, `.glb` 3D checkpoint) & Orchid College Main Gate  
**Status:** Capability-gated prototype and automatic fallback verified via unit tests and Playwright Chromium; **physical outdoor Android/iPhone camera tracking evaluation remains pending Phase 6 (`VAL-02`)**.

---

## 1. Vendored AR Bundle Audit (`T-05-05`)

All AR runtime scripts live locally under `client/public/vendor/` (zero external CDN fetches):

| File | Size | SHA-256 | Built-In Capabilities | Audit Decision |
|---|---:|---|---|---|
| `aframe.min.js` | 1.41 MB | `09bb15fb7da164dc911faaf036d60299e57939c5f53b4c82397e190ee019aacd` | A-Frame 1.6.x + Three.js scene/WebGL/glTF runtime | **Keep** — supports custom `registerComponent` ticks & `object3D` traversal for disposal |
| `aframe-ar.js` | 1.68 MB | `2354601ca0d01f37cb390b672178ec88890faa08da661cdd8ee76e3b5a8732ed` | AR.js 3.4.x (`a-marker` fiducial marker tracking + `a-nft` image tracking + `arjs-device-orientation-controls`) | **Keep** — already includes marker/NFT visual anchoring; no third-party SDK needed |
| `ar-threex-location-only.js` | 8.3 KB | `1a724afae5d1928f4d021f883986b051cd6357994d0abb2a98484e9daa1c2e19` | THREEx location helper | **Keep** (competing `gps-new-camera` watch removed from `<a-camera>` in Phase 4 `04-03`) |
| `aframe-look-at-component.min.js` | 1.3 KB | `3bfd8a5299e0fb4e4f53d7db3969c6fc7d1c6ec6e46478e2f3a969dcc0f4fd9` | Look-at A-Frame helper | **Keep** |

---

## 2. Prototype Design & Capability-Gated Fallback (`client/src/lib/ar/visualAnchor.ts`)

1. **Capability Probe (`probeVisualAnchorCapabilities`):** Checks secure origin (`window.isSecureContext`), `navigator.mediaDevices.getUserMedia`, WebGL2/WebGL context creation, optional WebXR `immersive-ar`, and vendored AR.js `a-marker` registration. Any missing capability resolves safely to `supportedMode = 'compass_fallback'`.
2. **State Machine (`VisualAnchorController`):**
   - `unsupported` → immediately uses stabilized compass-anchored 3D/media presentation with visible badge `"Using compass anchor fallback"`.
   - `searching` → attaches `<a-marker preset="hiro" data-visual-anchor="...">` for representative landmarks while compass fallback remains active; transitions to `lost_fallback` if no visual target locks within `5_000 ms`.
   - `locked` → acquires visual lock on `markerFound` (`"Visual anchor locked"`).
   - `lost_fallback` → tolerates brief occlusions up to `3_000 ms` on `markerLost`, then smoothly falls back (`"Visual lock lost — using compass anchor fallback"`) without dropping user progress, 3D interaction, or the `z-50` `End navigation` control.

---

## 3. Device Capability & Limitation Matrix

| Environment | Visual Anchor Mode | Fallback Behavior | Physical Field Status |
|---|---|---|---|
| Android Chrome (HTTPS + WebGL + Camera) | `marker` (or `webxr` if available) | Compass-anchored 3D placement on marker absence/loss | **Pending Phase 6 (`VAL-02`)** |
| iOS Safari (HTTPS + WebGL + Camera) | `marker` (no native WebXR `immersive-ar` in Safari) | Compass-anchored 3D placement (`webkitCompassHeading`) | **Pending Phase 6 (`VAL-02`)** |
| Plain HTTP / Denied Camera / No WebGL / Desktop | `compass_fallback` (`unsupported`) | Immediate stabilized HUD + compass-anchored presentation | **Verified in Playwright (`33/33`)** |

**Known Physical Limitations to Evaluate in Phase 6 (`VAL-02`):**
- Fiducial/NFT marker tracking degrades in direct Kathmandu midday glare, deep temple shadows, motion blur, or viewing angles `> 55°` off-normal.
- Without physical-phone ARCore/ARKit plane detection, compass fallback relies on a fixed `1.4 m` ground drop and cannot track physical ground planes during translation.
- Expanding visual anchors beyond the representative prototype to all landmarks is deferred to v2 (`EXT-01`).
