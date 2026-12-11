import {
  enuDistanceMeters,
  enuToWgs84,
  isFiniteLatLng,
  wgs84ToEnu,
  type EnuPoint,
  type LatLng,
} from './enu.ts';

export interface RawGpsSample {
  lat: number;
  lng: number;
  accuracyMeters: number;
  sampleTimestamp: number;
  speedMps?: number | null;
  headingDeg?: number | null;
}

export type GpsRejectionReason =
  | 'invalid_coordinates'
  | 'invalid_accuracy'
  | 'invalid_timestamp'
  | 'stale_sample'
  | 'future_timestamp'
  | 'non_monotonic_timestamp'
  | 'coarse_accuracy'
  | 'impossible_jump';

export interface AcceptedGpsFix {
  lat: number;
  lng: number;
  eastMeters: number;
  northMeters: number;
  origin: LatLng;
  rawLat: number;
  rawLng: number;
  rawAccuracyMeters: number;
  /** Always >= rawAccuracyMeters: filtering reduces jitter, never manufactures tighter GNSS certainty. */
  reportedAccuracyMeters: number;
  filterStdDevMeters: number;
  kalmanGain: number;
  sampleTimestamp: number;
  acceptedAtMs: number;
  speedMps: number | null;
  headingDeg: number | null;
}

export type GpsFilterDecision =
  | { accepted: true; fix: AcceptedGpsFix }
  | { accepted: false; reason: GpsRejectionReason; raw: RawGpsSample; details: string };

export interface GpsFilterConfig {
  /** Maximum age of a geolocation fix relative to nowMs before rejection (ms). */
  maxSampleAgeMs: number;
  /** Maximum allowed positive clock skew for sampleTimestamp ahead of nowMs (ms). */
  maxFutureSkewMs: number;
  /** Coarsest horizontal accuracy radius accepted into the navigation stream (meters). */
  maxAcceptAccuracyMeters: number;
  /** Pedestrian/brisk movement speed ceiling for jump detection (m/s). */
  maxSpeedMps: number;
  /** Accuracy slack multiplier applied to jump plausibility check. */
  jumpAccuracyMultiplier: number;
  /** Minimum jump slack in meters to tolerate urban multipath jitter without false teleport rejection. */
  jumpMinMarginMeters: number;
  /** Random-walk ENU process noise (m/s) balancing stationary jitter reduction against walking lag. */
  processNoiseMps: number;
  /** Lower bound on Kalman gain to prevent filter lockup during steady turns. */
  minKalmanGain: number;
  /** Upper bound on Kalman gain to keep smoothing bounded. */
  maxKalmanGain: number;
  /** Gap between accepted fixes (ms) after which filter re-initializes directly on the fresh sample. */
  resetGapMs: number;
}

export const DEFAULT_GPS_FILTER_CONFIG: Readonly<GpsFilterConfig> = {
  maxSampleAgeMs: 10_000,
  maxFutureSkewMs: 5_000,
  maxAcceptAccuracyMeters: 35,
  maxSpeedMps: 8,
  jumpAccuracyMultiplier: 1.5,
  jumpMinMarginMeters: 12,
  processNoiseMps: 1.8,
  minKalmanGain: 0.12,
  maxKalmanGain: 0.85,
  resetGapMs: 15_000,
};

interface FilterState {
  origin: LatLng;
  enu: EnuPoint;
  varianceM2: number;
  lastSampleTimestamp: number;
  lastRawAccuracyMeters: number;
}

/**
 * Pure, deterministic ENU-meter GPS validator and Kalman smoother.
 * Preserves raw coordinates/accuracy/timestamps and never claims uncertainty tighter than rawAccuracyMeters.
 */
export class GpsFilter {
  private readonly cfg: GpsFilterConfig;
  private state: FilterState | null = null;
  private lastFix: AcceptedGpsFix | null = null;

  constructor(config: Partial<GpsFilterConfig> = {}) {
    this.cfg = { ...DEFAULT_GPS_FILTER_CONFIG, ...config };
  }

  get config(): Readonly<GpsFilterConfig> {
    return this.cfg;
  }

  get latestFix(): AcceptedGpsFix | null {
    return this.lastFix;
  }

  reset(): void {
    this.state = null;
    this.lastFix = null;
  }

  process(raw: RawGpsSample, nowMs: number): GpsFilterDecision {
    if (!isFiniteLatLng(raw.lat, raw.lng)) {
      return {
        accepted: false,
        reason: 'invalid_coordinates',
        raw,
        details: `Coordinates out of WGS84 range or non-finite (${raw.lat}, ${raw.lng})`,
      };
    }

    if (!Number.isFinite(raw.accuracyMeters) || raw.accuracyMeters <= 0) {
      return {
        accepted: false,
        reason: 'invalid_accuracy',
        raw,
        details: `Horizontal accuracy must be a finite positive number (got ${raw.accuracyMeters})`,
      };
    }

    if (!Number.isFinite(raw.sampleTimestamp) || raw.sampleTimestamp <= 0 || !Number.isFinite(nowMs)) {
      return {
        accepted: false,
        reason: 'invalid_timestamp',
        raw,
        details: `Timestamp must be finite positive ms (sample=${raw.sampleTimestamp}, now=${nowMs})`,
      };
    }

    const ageMs = nowMs - raw.sampleTimestamp;
    if (ageMs > this.cfg.maxSampleAgeMs) {
      return {
        accepted: false,
        reason: 'stale_sample',
        raw,
        details: `Fix age ${Math.round(ageMs)}ms exceeds ${this.cfg.maxSampleAgeMs}ms limit`,
      };
    }
    if (ageMs < -this.cfg.maxFutureSkewMs) {
      return {
        accepted: false,
        reason: 'future_timestamp',
        raw,
        details: `Fix timestamp is ${Math.round(-ageMs)}ms ahead of clock (limit ${this.cfg.maxFutureSkewMs}ms)`,
      };
    }

    if (raw.accuracyMeters > this.cfg.maxAcceptAccuracyMeters) {
      return {
        accepted: false,
        reason: 'coarse_accuracy',
        raw,
        details: `Accuracy ${raw.accuracyMeters.toFixed(1)}m exceeds ${this.cfg.maxAcceptAccuracyMeters}m ceiling`,
      };
    }

    const measVariance = Math.max(raw.accuracyMeters, 3) ** 2;

    if (!this.state) {
      const origin: LatLng = { lat: raw.lat, lng: raw.lng };
      this.state = {
        origin,
        enu: { east: 0, north: 0 },
        varianceM2: measVariance,
        lastSampleTimestamp: raw.sampleTimestamp,
        lastRawAccuracyMeters: raw.accuracyMeters,
      };
      const fix = this.buildFix(raw, nowMs, 1);
      this.lastFix = fix;
      return { accepted: true, fix };
    }

    const dtMs = raw.sampleTimestamp - this.state.lastSampleTimestamp;
    if (dtMs <= 0) {
      return {
        accepted: false,
        reason: 'non_monotonic_timestamp',
        raw,
        details: `Sample timestamp ${raw.sampleTimestamp} is not newer than previous ${this.state.lastSampleTimestamp}`,
      };
    }

    const measEnu = wgs84ToEnu(this.state.origin, { lat: raw.lat, lng: raw.lng });
    const dtSec = dtMs / 1000;
    const distMeters = enuDistanceMeters(this.state.enu, measEnu);

    // After a long dropout gap, allow re-initialization directly on the new validated fix
    // while still guarding against absurd cross-city glitches (> 100 m/s).
    if (dtMs >= this.cfg.resetGapMs) {
      const maxDropoutDist = Math.max(250, 30 * dtSec);
      if (distMeters > maxDropoutDist) {
        return {
          accepted: false,
          reason: 'impossible_jump',
          raw,
          details: `Jump of ${distMeters.toFixed(1)}m over ${dtSec.toFixed(1)}s exceeds dropout plausibility limit`,
        };
      }
      this.state = {
        origin: this.state.origin,
        enu: measEnu,
        varianceM2: measVariance,
        lastSampleTimestamp: raw.sampleTimestamp,
        lastRawAccuracyMeters: raw.accuracyMeters,
      };
      const fix = this.buildFix(raw, nowMs, 1);
      this.lastFix = fix;
      return { accepted: true, fix };
    }

    const accuracySlack = Math.max(
      this.cfg.jumpMinMarginMeters,
      this.cfg.jumpAccuracyMultiplier * Math.max(raw.accuracyMeters, this.state.lastRawAccuracyMeters),
    );
    const maxAllowedJump = this.cfg.maxSpeedMps * dtSec + accuracySlack;
    if (distMeters > maxAllowedJump) {
      return {
        accepted: false,
        reason: 'impossible_jump',
        raw,
        details: `Jump of ${distMeters.toFixed(1)}m in ${dtSec.toFixed(2)}s exceeds ${maxAllowedJump.toFixed(1)}m bound`,
      };
    }

    // 2D isotropic ENU Kalman update
    const q = this.cfg.processNoiseMps;
    const predictedVariance = this.state.varianceM2 + (q * dtSec) ** 2 + q * q * dtSec;
    const rawGain = predictedVariance / (predictedVariance + measVariance);
    const gain = Math.min(this.cfg.maxKalmanGain, Math.max(this.cfg.minKalmanGain, rawGain));

    const nextEast = this.state.enu.east + gain * (measEnu.east - this.state.enu.east);
    const nextNorth = this.state.enu.north + gain * (measEnu.north - this.state.enu.north);
    const nextVariance = (1 - gain) * predictedVariance;

    this.state = {
      origin: this.state.origin,
      enu: { east: nextEast, north: nextNorth },
      varianceM2: nextVariance,
      lastSampleTimestamp: raw.sampleTimestamp,
      lastRawAccuracyMeters: raw.accuracyMeters,
    };

    const fix = this.buildFix(raw, nowMs, gain);
    this.lastFix = fix;
    return { accepted: true, fix };
  }

  private buildFix(raw: RawGpsSample, nowMs: number, kalmanGain: number): AcceptedGpsFix {
    const st = this.state!;
    const filtered = enuToWgs84(st.origin, st.enu);
    const filterStdDevMeters = Math.sqrt(Math.max(0, st.varianceM2));
    // T-04-02 / GPS-02: never report certainty tighter than raw GNSS accuracy.
    const reportedAccuracyMeters = Math.max(raw.accuracyMeters, filterStdDevMeters);
    return {
      lat: filtered.lat,
      lng: filtered.lng,
      eastMeters: st.enu.east,
      northMeters: st.enu.north,
      origin: st.origin,
      rawLat: raw.lat,
      rawLng: raw.lng,
      rawAccuracyMeters: raw.accuracyMeters,
      reportedAccuracyMeters,
      filterStdDevMeters,
      kalmanGain,
      sampleTimestamp: raw.sampleTimestamp,
      acceptedAtMs: nowMs,
      speedMps: raw.speedMps ?? null,
      headingDeg: raw.headingDeg ?? null,
    };
  }
}
