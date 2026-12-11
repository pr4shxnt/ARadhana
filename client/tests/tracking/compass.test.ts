import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CompassProcessor,
  computeTiltCompensatedHeading,
  normalizeDegrees,
  shortestAngleDelta,
} from '../../src/lib/tracking/compass.ts';

test('computeTiltCompensatedHeading handles flat, upright, tilted, and landscape orientations', () => {
  // Flat portrait facing North (0°), East (90°), South (180°), West (270°)
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(0, 0, 0, 0)!, 0)) < 0.01);
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(270, 0, 0, 0)!, 90)) < 0.01);
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(180, 0, 0, 0)!, 180)) < 0.01);
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(90, 0, 0, 0)!, 270)) < 0.01);

  // Upright handheld AR posture (beta=90°, gamma=0°): rear camera points North at alpha=0°, East at alpha=270°
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(0, 90, 0, 0)!, 0)) < 0.01);
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(270, 90, 0, 0)!, 90)) < 0.01);

  // Tilted handheld posture (beta=70°, gamma=±15°) pointing North stays consistent within tilt geometry
  const tiltedLeft = computeTiltCompensatedHeading(0, 70, -15, 0)!;
  const tiltedRight = computeTiltCompensatedHeading(0, 70, 15, 0)!;
  assert.ok(Math.abs(shortestAngleDelta(tiltedLeft, 15.9)) < 1.5);
  assert.ok(Math.abs(shortestAngleDelta(tiltedRight, 344.1)) < 1.5);

  // Flat landscape-left (screenAngle=90°) and landscape-right (screenAngle=270°)
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(0, 0, 0, 90)!, 90)) < 0.01);
  assert.ok(Math.abs(shortestAngleDelta(computeTiltCompensatedHeading(0, 0, 0, 270)!, 270)) < 0.01);

  // Non-finite alpha rejected cleanly
  assert.equal(computeTiltCompensatedHeading(Number.NaN, 0, 0, 0), null);
});

test('CompassProcessor arbitrates webkit/absolute over relative without alternation and labels relative fallback', () => {
  // 1. Android interleaved deviceorientationabsolute + relative deviceorientation -> NEVER alternates!
  const android = new CompassProcessor();
  const abs1 = android.process({
    alpha: 270, // 90° East
    beta: 90,
    gamma: 0,
    absolute: true,
    eventType: 'deviceorientationabsolute',
    timestampMs: 1_000,
  });
  assert.equal(abs1?.accepted, true);
  assert.equal(abs1?.source, 'absolute');
  assert.equal(abs1?.isRelative, false);
  assert.ok(Math.abs(shortestAngleDelta(abs1!.headingDeg, 90)) < 0.1);

  // Interleaved relative reading with wildly different alpha (0° -> North) MUST be suppressed
  const relSuppressed = android.process({
    alpha: 0,
    beta: 90,
    gamma: 0,
    absolute: false,
    eventType: 'deviceorientation',
    timestampMs: 1_016,
  });
  assert.equal(relSuppressed?.accepted, false);
  assert.equal(relSuppressed?.source, 'absolute');
  assert.equal(relSuppressed?.isRelative, false);
  assert.ok(Math.abs(shortestAngleDelta(relSuppressed!.headingDeg, 90)) < 0.1);

  // 2. iOS webkitCompassHeading locks and applies screen angle
  const ios = new CompassProcessor();
  const wk = ios.process({
    alpha: 120,
    beta: 85,
    gamma: 0,
    absolute: false,
    webkitCompassHeading: 45,
    screenAngleDeg: 0,
    timestampMs: 1_000,
  });
  assert.equal(wk?.accepted, true);
  assert.equal(wk?.source, 'webkit');
  assert.equal(wk?.isRelative, false);
  assert.equal(wk?.headingDeg, 45);

  // Non-webkit event cannot override webkit lock
  const nonWk = ios.process({
    alpha: 180,
    beta: 85,
    gamma: 0,
    absolute: true,
    timestampMs: 1_020,
  });
  assert.equal(nonWk?.accepted, false);
  assert.equal(nonWk?.source, 'webkit');

  // 3. Relative-only fallback is explicitly labeled and upgrades cleanly if absolute arrives later
  const fallback = new CompassProcessor();
  const rel1 = fallback.process({
    alpha: 300, // 60°
    beta: 0,
    gamma: 0,
    absolute: false,
    timestampMs: 1_000,
  });
  assert.equal(rel1?.accepted, true);
  assert.equal(rel1?.source, 'relative');
  assert.equal(rel1?.isRelative, true);
  assert.match(rel1!.label, /Relative/i);

  const upgraded = fallback.process({
    alpha: 180, // 180°
    beta: 0,
    gamma: 0,
    absolute: true,
    timestampMs: 1_100,
  });
  assert.equal(upgraded?.accepted, true);
  assert.equal(upgraded?.source, 'absolute');
  assert.equal(upgraded?.isRelative, false);
  assert.ok(Math.abs(shortestAngleDelta(upgraded!.headingDeg, 180)) < 0.1);
});

test('CompassProcessor handles 359-to-0 wrap, rate invariance (15Hz/60Hz/120Hz), and beats fixed 0.15 baseline', () => {
  // 1. 359° <-> 1° wrap takes shortest 2° arc, never spinning through 180°
  const wrapProc = new CompassProcessor({ tauMs: 180 });
  wrapProc.process({ alpha: 1, beta: 0, gamma: 0, absolute: true, timestampMs: 1_000 }); // 359°
  const step = wrapProc.process({ alpha: 359, beta: 0, gamma: 0, absolute: true, timestampMs: 1_100 }); // 1°
  assert.equal(step?.accepted, true);
  const distFromZero = Math.abs(shortestAngleDelta(step!.headingDeg, 0));
  assert.ok(distFromZero <= 1.2, `Expected heading near 0° across wrap, got ${step!.headingDeg}`);

  // 2. Rate invariance: 90° step turn evaluated at t = 180ms (one tau) at 15Hz, 60Hz, and 120Hz
  const evalAtOneTau = (hz: number) => {
    const proc = new CompassProcessor({ tauMs: 180 });
    const dt = 1000 / hz;
    proc.process({ alpha: 0, beta: 0, gamma: 0, absolute: true, timestampMs: 0 }); // 0°
    let last = 0;
    const steps = Math.round(180 / dt);
    for (let i = 1; i <= steps; i += 1) {
      const r = proc.process({ alpha: 270, beta: 0, gamma: 0, absolute: true, timestampMs: i * dt }); // 90°
      last = r!.headingDeg;
    }
    return last;
  };
  const h15 = evalAtOneTau(15);
  const h60 = evalAtOneTau(60);
  const h120 = evalAtOneTau(120);
  // Theoretical 1 - e^-1 = 63.2% of 90° = 56.9° at ALL sample rates!
  assert.ok(Math.abs(h15 - h60) < 3.0, `Expected 15Hz (${h15.toFixed(1)}°) ~ 60Hz (${h60.toFixed(1)}°)`);
  assert.ok(Math.abs(h60 - h120) < 1.5, `Expected 60Hz (${h60.toFixed(1)}°) ~ 120Hz (${h120.toFixed(1)}°)`);

  // Compare against baseline fixed 0.15 step at 60Hz vs 15Hz (baseline varies wildly with rate!)
  const evalBaseline = (hz: number) => {
    const dt = 1000 / hz;
    let h = 0;
    const steps = Math.round(180 / dt);
    for (let i = 1; i <= steps; i += 1) {
      h = normalizeDegrees(h + 0.15 * shortestAngleDelta(h, 90));
    }
    return h;
  };
  const base15 = evalBaseline(15);
  const base60 = evalBaseline(60);
  assert.ok(Math.abs(base60 - base15) > 30, `Baseline 0.15 drifts sharply with rate (${base15.toFixed(1)}° vs ${base60.toFixed(1)}°)`);

  // 3. Stationary jitter comparison at 60Hz (deterministic ±4° magnetic wobble):
  // Time-aware tau=180ms achieves lower stationary RMS jitter than fixed alpha=0.15 at 60Hz!
  const jitterProc = new CompassProcessor({ tauMs: 180 });
  let baseH = 0;
  let baseSq = 0;
  let newSq = 0;
  let rawSq = 0;
  const N = 240; // 4 seconds @ 60Hz
  for (let i = 0; i < N; i += 1) {
    const noise = 4.0 * Math.sin(i * 1.9) + 2.0 * Math.cos(i * 3.1);
    const raw = normalizeDegrees(noise);
    const alpha = normalizeDegrees(360 - raw);
    const r = jitterProc.process({ alpha, beta: 0, gamma: 0, absolute: true, timestampMs: i * (1000 / 60) });
    baseH = i === 0 ? raw : normalizeDegrees(baseH + 0.15 * shortestAngleDelta(baseH, raw));
    if (i >= 30) {
      const eRaw = shortestAngleDelta(0, raw);
      const eBase = shortestAngleDelta(0, baseH);
      const eNew = shortestAngleDelta(0, r!.headingDeg);
      rawSq += eRaw * eRaw;
      baseSq += eBase * eBase;
      newSq += eNew * eNew;
    }
  }
  const rawRms = Math.sqrt(rawSq / (N - 30));
  const baseRms = Math.sqrt(baseSq / (N - 30));
  const newRms = Math.sqrt(newSq / (N - 30));
  assert.ok(newRms < baseRms, `Expected tau=180ms RMS (${newRms.toFixed(2)}°) < baseline 0.15 RMS (${baseRms.toFixed(2)}°)`);
  assert.ok(newRms < rawRms * 0.25, `Expected >75% raw jitter reduction (${rawRms.toFixed(2)}° -> ${newRms.toFixed(2)}°)`);
});
