import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bearingDegrees,
  enuDistanceMeters,
  enuToWgs84,
  haversineDistanceMeters,
  wgs84ToEnu,
} from '../../src/lib/tracking/enu.ts';
import { GpsFilter, type RawGpsSample } from '../../src/lib/tracking/gpsFilter.ts';
import { ArrivalStateMachine } from '../../src/lib/tracking/arrivalState.ts';
import {
  LocalGuidanceEngine,
  type RouteWaypointSnapshot,
} from '../../src/lib/tracking/localGuidance.ts';

const ORCHID_START = { lat: 27.702018, lng: 85.348198 };

test('ENU projection round-trips accurately and matches Haversine & cardinal bearings', () => {
  const offset = { east: 145.5, north: -212.25 };
  const projected = enuToWgs84(ORCHID_START, offset);
  const back = wgs84ToEnu(ORCHID_START, projected);

  assert.ok(Math.abs(back.east - offset.east) < 1e-4);
  assert.ok(Math.abs(back.north - offset.north) < 1e-4);

  const enuDist = Math.hypot(offset.east, offset.north);
  const havDist = haversineDistanceMeters(
    ORCHID_START.lat,
    ORCHID_START.lng,
    projected.lat,
    projected.lng,
  );
  assert.ok(Math.abs(enuDist - havDist) < 0.05);

  const northPt = enuToWgs84(ORCHID_START, { east: 0, north: 50 });
  const eastPt = enuToWgs84(ORCHID_START, { east: 50, north: 0 });
  const southPt = enuToWgs84(ORCHID_START, { east: 0, north: -50 });
  const westPt = enuToWgs84(ORCHID_START, { east: -50, north: 0 });

  assert.ok(Math.abs(bearingDegrees(ORCHID_START.lat, ORCHID_START.lng, northPt.lat, northPt.lng) - 0) < 0.1);
  assert.ok(Math.abs(bearingDegrees(ORCHID_START.lat, ORCHID_START.lng, eastPt.lat, eastPt.lng) - 90) < 0.1);
  assert.ok(Math.abs(bearingDegrees(ORCHID_START.lat, ORCHID_START.lng, southPt.lat, southPt.lng) - 180) < 0.1);
  assert.ok(Math.abs(bearingDegrees(ORCHID_START.lat, ORCHID_START.lng, westPt.lat, westPt.lng) - 270) < 0.1);
});

test('GpsFilter enforces every validation boundary (finite, bounds, stale, future, coarse, monotonic, teleport) and never tightens reported accuracy', () => {
  const filter = new GpsFilter({
    maxSampleAgeMs: 10_000,
    maxFutureSkewMs: 5_000,
    maxAcceptAccuracyMeters: 35,
    maxSpeedMps: 8,
  });

  const baseT = 1_700_000_000_000;

  // Invalid coordinates / accuracy / timestamp
  const badCoord = filter.process({ lat: Number.NaN, lng: 85.34, accuracyMeters: 8, sampleTimestamp: baseT }, baseT);
  assert.equal(badCoord.accepted, false);
  assert.equal(badCoord.reason, 'invalid_coordinates');

  const outOfRange = filter.process({ lat: 91, lng: 85.34, accuracyMeters: 8, sampleTimestamp: baseT }, baseT);
  assert.equal(outOfRange.accepted, false);
  assert.equal(outOfRange.reason, 'invalid_coordinates');

  const badAcc = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 0, sampleTimestamp: baseT }, baseT);
  assert.equal(badAcc.accepted, false);
  assert.equal(badAcc.reason, 'invalid_accuracy');

  const badTs = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 8, sampleTimestamp: 0 }, baseT);
  assert.equal(badTs.accepted, false);
  assert.equal(badTs.reason, 'invalid_timestamp');

  // Stale boundary: age 10_001ms rejected, age 10_000ms accepted
  const stale = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 8, sampleTimestamp: baseT - 10_001 }, baseT);
  assert.equal(stale.accepted, false);
  assert.equal(stale.reason, 'stale_sample');

  // Future boundary: +5_001ms rejected
  const future = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 8, sampleTimestamp: baseT + 5_001 }, baseT);
  assert.equal(future.accepted, false);
  assert.equal(future.reason, 'future_timestamp');

  // Coarse accuracy boundary: 35.1m rejected, 35.0m accepted
  const coarse = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 35.1, sampleTimestamp: baseT }, baseT);
  assert.equal(coarse.accepted, false);
  assert.equal(coarse.reason, 'coarse_accuracy');

  const acceptedEdge = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 35, sampleTimestamp: baseT - 10_000 }, baseT);
  assert.equal(acceptedEdge.accepted, true);
  assert.ok(acceptedEdge.fix.reportedAccuracyMeters >= acceptedEdge.fix.rawAccuracyMeters);

  // Non-monotonic timestamp rejected
  const nonMono = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 8, sampleTimestamp: baseT - 10_000 }, baseT);
  assert.equal(nonMono.accepted, false);
  assert.equal(nonMono.reason, 'non_monotonic_timestamp');

  // Teleport spike (180m in 1s) rejected WITHOUT corrupting state
  const freshBase = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 6, sampleTimestamp: baseT + 1_000 }, baseT + 1_000);
  assert.equal(freshBase.accepted, true);

  const spikePoint = enuToWgs84(ORCHID_START, { east: 180, north: 0 });
  const spike = filter.process({ lat: spikePoint.lat, lng: spikePoint.lng, accuracyMeters: 6, sampleTimestamp: baseT + 2_000 }, baseT + 2_000);
  assert.equal(spike.accepted, false);
  assert.equal(spike.reason, 'impossible_jump');

  // Next legitimate fix (1.5m North) continues seamlessly from pre-spike position
  const nextStep = enuToWgs84(ORCHID_START, { east: 0, north: 1.5 });
  const afterSpike = filter.process({ lat: nextStep.lat, lng: nextStep.lng, accuracyMeters: 6, sampleTimestamp: baseT + 3_000 }, baseT + 3_000);
  assert.equal(afterSpike.accepted, true);
  assert.ok(Math.abs(afterSpike.fix.eastMeters) < 1);
  assert.ok(afterSpike.fix.reportedAccuracyMeters >= 6);
  assert.equal(afterSpike.fix.rawAccuracyMeters, 6);
});

test('GpsFilter trace benchmark reduces stationary RMS jitter while keeping walking lag bounded', () => {
  const baseT = 1_700_001_000_000;

  // 1. Stationary trace: 40 samples with deterministic pseudo-random ±4.5m urban multipath jitter
  const stationaryFilter = new GpsFilter();
  let rawSqSum = 0;
  let filtSqSum = 0;

  for (let i = 0; i < 40; i += 1) {
    const angle = i * 2.399963229728653; // golden-angle deterministic dispersion
    const radius = 3.2 + 1.8 * Math.sin(i * 1.7);
    const eastNoise = Math.cos(angle) * radius;
    const northNoise = Math.sin(angle) * radius;
    const pt = enuToWgs84(ORCHID_START, { east: eastNoise, north: northNoise });
    const sample: RawGpsSample = {
      lat: pt.lat,
      lng: pt.lng,
      accuracyMeters: 8,
      sampleTimestamp: baseT + i * 1_000,
    };
    const res = stationaryFilter.process(sample, baseT + i * 1_000);
    assert.equal(res.accepted, true);
    // Reported accuracy must NEVER claim tighter certainty than raw accuracy
    assert.ok(res.fix.reportedAccuracyMeters >= sample.accuracyMeters);

    const rawErr = Math.hypot(eastNoise, northNoise);
    const filtEnu = wgs84ToEnu(ORCHID_START, { lat: res.fix.lat, lng: res.fix.lng });
    const filtErr = Math.hypot(filtEnu.east, filtEnu.north);
    if (i >= 5) {
      rawSqSum += rawErr * rawErr;
      filtSqSum += filtErr * filtErr;
    }
  }
  const rawStationaryRms = Math.sqrt(rawSqSum / 35);
  const filtStationaryRms = Math.sqrt(filtSqSum / 35);
  const jitterReductionRatio = (rawStationaryRms - filtStationaryRms) / rawStationaryRms;

  assert.ok(
    jitterReductionRatio >= 0.45,
    `Expected >=45% stationary RMS jitter reduction, got ${(jitterReductionRatio * 100).toFixed(1)}% (raw=${rawStationaryRms.toFixed(2)}m, filt=${filtStationaryRms.toFixed(2)}m)`,
  );

  // 2. Walking + 90-degree turn trace at 1.4 m/s (15s North, 15s East)
  const walkFilter = new GpsFilter();
  let maxSteadyLag = 0;
  let sumLag = 0;
  let lagCount = 0;

  for (let i = 0; i < 30; i += 1) {
    const truePos =
      i < 15
        ? { east: 0, north: i * 1.4 }
        : { east: (i - 15) * 1.4, north: 15 * 1.4 };
    const pt = enuToWgs84(ORCHID_START, truePos);
    const res = walkFilter.process(
      { lat: pt.lat, lng: pt.lng, accuracyMeters: 6, sampleTimestamp: baseT + i * 1_000 },
      baseT + i * 1_000,
    );
    assert.equal(res.accepted, true);
    const estPos = wgs84ToEnu(ORCHID_START, { lat: res.fix.lat, lng: res.fix.lng });
    const lag = enuDistanceMeters(truePos, estPos);
    if (i >= 3) {
      maxSteadyLag = Math.max(maxSteadyLag, lag);
      sumLag += lag;
      lagCount += 1;
    }
  }
  const meanLag = sumLag / lagCount;
  assert.ok(meanLag <= 3.5, `Expected mean walking lag <= 3.5m, got ${meanLag.toFixed(2)}m`);
  assert.ok(maxSteadyLag <= 5.0, `Expected max walking lag <= 5.0m, got ${maxSteadyLag.toFixed(2)}m`);
});

test('ArrivalStateMachine enforces strict entry <= thresholdMeters, accuracy gate, dwell, and zero boundary chatter', () => {
  const machine = new ArrivalStateMachine({
    thresholdMeters: 10,
    maxArrivalAccuracyMeters: 20,
    dwellMs: 2_000,
    exitHysteresisMeters: 5,
    maxFixAgeMs: 10_000,
  });

  const t0 = 1_700_002_000_000;

  // Outside thresholdMeters (10.1m) for 5s NEVER enters dwelling or arrived (no radius inflation)
  for (let s = 0; s <= 5; s += 1) {
    const snap = machine.evaluate({
      waypointId: 'wp-1',
      distanceMeters: 10.1,
      accuracyMeters: 5,
      sampleTimestamp: t0 + s * 1_000,
      nowMs: t0 + s * 1_000,
    });
    assert.equal(snap.arrived, false);
    assert.equal(snap.status, 'approaching');
  }

  // Inside thresholdMeters (8m) but poor accuracy (21m > 20m) NEVER triggers arrival
  for (let s = 6; s <= 10; s += 1) {
    const snap = machine.evaluate({
      waypointId: 'wp-1',
      distanceMeters: 8,
      accuracyMeters: 21,
      sampleTimestamp: t0 + s * 1_000,
      nowMs: t0 + s * 1_000,
    });
    assert.equal(snap.arrived, false);
    assert.equal(snap.status, 'poor_accuracy');
  }

  // Enter with good accuracy (8m <= 20m) at distance 9.9m: dwells until 2000ms
  const d0 = machine.evaluate({ waypointId: 'wp-1', distanceMeters: 9.9, accuracyMeters: 8, sampleTimestamp: t0 + 11_000, nowMs: t0 + 11_000 });
  assert.equal(d0.status, 'dwelling');
  assert.equal(d0.arrived, false);

  const d1 = machine.evaluate({ waypointId: 'wp-1', distanceMeters: 9.5, accuracyMeters: 8, sampleTimestamp: t0 + 12_999, nowMs: t0 + 12_999 });
  assert.equal(d1.status, 'dwelling');
  assert.equal(d1.arrived, false);

  const d2 = machine.evaluate({ waypointId: 'wp-1', distanceMeters: 9.4, accuracyMeters: 8, sampleTimestamp: t0 + 13_000, nowMs: t0 + 13_000 });
  assert.equal(d2.status, 'arrived');
  assert.equal(d2.arrived, true);
  assert.equal(d2.canConfirm, true);

  // Noisy boundary oscillation straddling 10m: naive single-sample chatters 6 times, hysteresis chatters 0 times
  const boundaryDistances = [9.2, 11.4, 9.1, 12.8, 9.6, 14.2, 9.8, 14.9];
  let naiveTransitions = 0;
  let prevNaive = true;
  let machineTransitions = 0;
  let prevMachine = true;

  for (let i = 0; i < boundaryDistances.length; i += 1) {
    const dist = boundaryDistances[i]!;
    const naive = dist <= 10;
    if (naive !== prevNaive) naiveTransitions += 1;
    prevNaive = naive;

    const snap = machine.evaluate({
      waypointId: 'wp-1',
      distanceMeters: dist,
      accuracyMeters: 8,
      sampleTimestamp: t0 + 14_000 + i * 1_000,
      nowMs: t0 + 14_000 + i * 1_000,
    });
    if (snap.arrived !== prevMachine) machineTransitions += 1;
    prevMachine = snap.arrived;
  }

  assert.ok(naiveTransitions >= 6, `Expected naive boundary trace to chatter (>=6), got ${naiveTransitions}`);
  assert.equal(machineTransitions, 0, 'Expected zero open/close chatter inside hysteresis band');

  // Stepping outside exit radius (15.1m > 10 + 5) exits cleanly
  const exited = machine.evaluate({
    waypointId: 'wp-1',
    distanceMeters: 15.1,
    accuracyMeters: 8,
    sampleTimestamp: t0 + 25_000,
    nowMs: t0 + 25_000,
  });
  assert.equal(exited.arrived, false);
  assert.equal(exited.status, 'approaching');
});

test('LocalGuidanceEngine updates immediately from accepted fixes and rejects stale/reordered server seq frames', () => {
  const wp1Pos = enuToWgs84(ORCHID_START, { east: 0, north: 20 });
  const wp2Pos = enuToWgs84(ORCHID_START, { east: 30, north: 20 });

  const waypoints: RouteWaypointSnapshot[] = [
    { id: 'wp-1', name: 'Gate', description: 'Start', type: 'start', index: 0, lat: wp1Pos.lat, lng: wp1Pos.lng },
    { id: 'wp-2', name: 'Shrine', description: 'Milestone', type: 'milestone', index: 1, lat: wp2Pos.lat, lng: wp2Pos.lng },
  ];

  const filter = new GpsFilter();
  const guidance = new LocalGuidanceEngine(waypoints, [], {
    thresholdMeters: 10,
    dwellMs: 2_000,
    exitHysteresisMeters: 5,
  });

  const t0 = 1_700_003_000_000;
  const f1 = filter.process({ lat: ORCHID_START.lat, lng: ORCHID_START.lng, accuracyMeters: 5, sampleTimestamp: t0 }, t0);
  assert.equal(f1.accepted, true);

  const g1 = guidance.applyAcceptedFix(f1.fix, t0);
  assert.equal(g1.guidanceSource, 'local');
  assert.equal(g1.nextWaypoint?.id, 'wp-1');
  assert.ok(g1.distanceMeters !== null && Math.abs(g1.distanceMeters - 20) < 0.2);
  assert.ok(g1.bearingDegrees !== null && Math.abs(g1.bearingDegrees - 0) < 1);

  // Move closer locally (no server frame received yet) — local distance drops immediately!
  const stepPt = enuToWgs84(ORCHID_START, { east: 0, north: 16 });
  const f2 = filter.process({ lat: stepPt.lat, lng: stepPt.lng, accuracyMeters: 5, sampleTimestamp: t0 + 10_000 }, t0 + 10_000);
  assert.equal(f2.accepted, true);
  const g2 = guidance.applyAcceptedFix(f2.fix, t0 + 10_000);
  assert.ok(g2.distanceMeters !== null && g2.distanceMeters < g1.distanceMeters!);

  // Apply authoritative seq=2 server progress advancing to wp-2
  const srv2 = guidance.applyServerProgress(
    { seq: 2, nextWaypointId: 'wp-2', allVisited: false, distanceMeters: 999 },
    t0 + 10_500,
  );
  assert.equal(srv2.applied, true);
  assert.equal(srv2.snapshot.nextWaypoint?.id, 'wp-2');
  // Delayed server distanceMeters (999) NEVER overwrites fresh local calculation (~30m)
  assert.ok(srv2.snapshot.distanceMeters !== null && srv2.snapshot.distanceMeters < 40);

  // Reordered older server frame seq=1 arrives late -> ignored, cannot rewind to wp-1!
  const srv1Late = guidance.applyServerProgress(
    { seq: 1, nextWaypointId: 'wp-1', allVisited: false, distanceMeters: 20 },
    t0 + 11_000,
  );
  assert.equal(srv1Late.applied, false);
  assert.equal(srv1Late.reason, 'stale_seq');
  assert.equal(srv1Late.snapshot.nextWaypoint?.id, 'wp-2');
});
