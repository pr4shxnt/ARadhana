import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VisualAnchorController,
  findVisualAnchorSpec,
  probeVisualAnchorCapabilities,
} from '../../src/lib/ar/visualAnchor.ts';

test('probeVisualAnchorCapabilities classifies supported and unsupported device matrices cleanly', async () => {
  const noHttps = await probeVisualAnchorCapabilities({
    secureContext: false,
    hasCameraApi: true,
    hasWebGL: true,
    hasWebXRAr: false,
    hasArjsMarker: true,
  });
  assert.equal(noHttps.supportedMode, 'compass_fallback');

  const noWebGL = await probeVisualAnchorCapabilities({
    secureContext: true,
    hasCameraApi: true,
    hasWebGL: false,
    hasWebXRAr: false,
    hasArjsMarker: true,
  });
  assert.equal(noWebGL.supportedMode, 'compass_fallback');

  const markerCapable = await probeVisualAnchorCapabilities({
    secureContext: true,
    hasCameraApi: true,
    hasWebGL: true,
    hasWebXRAr: false,
    hasArjsMarker: true,
  });
  assert.equal(markerCapable.supportedMode, 'marker');

  const webxrCapable = await probeVisualAnchorCapabilities({
    secureContext: true,
    hasCameraApi: true,
    hasWebGL: true,
    hasWebXRAr: true,
    hasArjsMarker: true,
  });
  assert.equal(webxrCapable.supportedMode, 'webxr');
});

test('VisualAnchorController handles unsupported fallback, lock acquisition, brief occlusion tolerance, and lock-loss fallback', async () => {
  const spec = findVisualAnchorSpec({ id: 'nandi-1', name: 'Nandi Statue', model3d: '/nandi.glb' });
  assert.ok(spec);
  assert.equal(spec.landmarkKey, 'nandi-statue');

  // Unsupported device immediately falls back cleanly
  const unsupportedCtrl = new VisualAnchorController();
  const uCap = await probeVisualAnchorCapabilities({
    secureContext: true,
    hasCameraApi: false,
    hasWebGL: true,
    hasWebXRAr: false,
    hasArjsMarker: false,
  });
  const uSnap = unsupportedCtrl.start(uCap, spec);
  assert.equal(uSnap.state, 'unsupported');
  assert.match(uSnap.badgeText, /compass anchor fallback/i);
  unsupportedCtrl.dispose();

  // Supported device: searching -> locked -> brief loss recovered -> sustained loss falls back
  const transitions: string[] = [];
  const ctrl = new VisualAnchorController({
    searchFallbackMs: 60,
    lockLossFallbackMs: 40,
    onChange: (s) => transitions.push(s.state),
  });
  const mCap = await probeVisualAnchorCapabilities({
    secureContext: true,
    hasCameraApi: true,
    hasWebGL: true,
    hasWebXRAr: false,
    hasArjsMarker: true,
  });

  ctrl.start(mCap, spec);
  assert.equal(ctrl.current.state, 'searching');

  ctrl.onMarkerFound();
  assert.equal(ctrl.current.state, 'locked');
  assert.equal(ctrl.current.badgeText, 'Visual anchor locked');

  // Brief occlusion recovered before 40ms timeout stays locked!
  ctrl.onMarkerLost();
  await new Promise((r) => setTimeout(r, 15));
  ctrl.onMarkerFound();
  assert.equal(ctrl.current.state, 'locked');

  // Sustained loss > 40ms transitions smoothly to lost_fallback
  ctrl.onMarkerLost();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(ctrl.current.state, 'lost_fallback');
  assert.match(ctrl.current.badgeText, /Visual lock lost/i);
  assert.deepEqual(transitions, ['searching', 'locked', 'locked', 'lost_fallback']);
  ctrl.dispose();
});
