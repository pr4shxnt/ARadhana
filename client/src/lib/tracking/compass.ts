export type CompassSource = 'webkit' | 'absolute' | 'relative' | 'unavailable';

export interface OrientationSample {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute: boolean;
  webkitCompassHeading?: number | null;
  eventType?: 'deviceorientationabsolute' | 'deviceorientation';
  screenAngleDeg?: number;
  timestampMs: number;
}

export interface CompassConfig {
  /** Exponential smoothing time constant in milliseconds (rate-invariant across 15/60/120Hz). */
  tauMs: number;
  /** Clamp upper dt per step so large gaps don't distort smoothing math. */
  maxDtMs: number;
  /** Gap above which smoothing snaps directly to the fresh reading. */
  resetGapMs: number;
}

export const DEFAULT_COMPASS_CONFIG: Readonly<CompassConfig> = {
  tauMs: 180,
  maxDtMs: 1_000,
  resetGapMs: 2_000,
};

export interface CompassReading {
  headingDeg: number;
  rawHeadingDeg: number;
  source: CompassSource;
  isRelative: boolean;
  label: string;
  timestampMs: number;
  /** True if this sample updated the heading; false if suppressed (e.g. non-absolute after absolute lock or invalid). */
  accepted: boolean;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed shortest angular difference (target - current) in [-180, 180). */
export function shortestAngleDelta(currentDeg: number, targetDeg: number): number {
  return ((((targetDeg - currentDeg) + 180) % 360) + 360) % 360 - 180;
}

/**
 * Computes true/magnetic compass heading [0, 360) from W3C DeviceOrientation Euler angles
 * (Z-X'-Y'' convention) with tilt compensation and `screen.orientation.angle` support.
 *
 * - Upright/tilted posture: projects rear camera forward (-Z_device) onto Earth East-North plane.
 * - Flat posture: projects screen top vector (rotated by screenAngleDeg) onto Earth East-North plane.
 * - Smoothly blends between flat and upright regimes so tilting never introduces a discontinuity.
 */
export function computeTiltCompensatedHeading(
  alphaDeg: number,
  betaDeg: number | null,
  gammaDeg: number | null,
  screenAngleDeg = 0,
): number | null {
  if (!Number.isFinite(alphaDeg)) return null;
  const screen = Number.isFinite(screenAngleDeg) ? normalizeDegrees(screenAngleDeg) : 0;

  if (betaDeg === null || gammaDeg === null || !Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) {
    return normalizeDegrees(360 - alphaDeg + screen);
  }

  const a = toRad(alphaDeg);
  const b = toRad(betaDeg);
  const g = toRad(gammaDeg);
  const s = toRad(screen);

  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(g);
  const sG = Math.sin(g);

  // Earth East/North components of device +X, +Y, and -Z (rear camera forward) under R = Rz(a) Rx(b) Ry(g).
  const xEast = cA * cG - sA * sB * sG;
  const xNorth = sA * cG + cA * sB * sG;

  const yEast = -sA * cB;
  const yNorth = cA * cB;

  const camEast = -(cA * sG + sA * sB * cG);
  const camNorth = cA * sB * cG - sA * sG;
  const camHoriz = Math.hypot(camEast, camNorth);

  // Screen top vector in device frame: (sin(screen), cos(screen), 0)
  const sinS = Math.sin(s);
  const cosS = Math.cos(s);
  const topEast = sinS * xEast + cosS * yEast;
  const topNorth = sinS * xNorth + cosS * yNorth;
  const topHoriz = Math.hypot(topEast, topNorth);

  // Blend smoothly from flat screen-top heading (camHoriz <= 0.2) to camera-forward heading (camHoriz >= 0.45).
  let east: number;
  let north: number;
  if (camHoriz >= 0.45 || topHoriz < 1e-4) {
    east = camEast;
    north = camNorth;
  } else if (camHoriz <= 0.2) {
    east = topEast;
    north = topNorth;
  } else {
    const t = (camHoriz - 0.2) / 0.25;
    const cNormE = camEast / camHoriz;
    const cNormN = camNorth / camHoriz;
    const tNormE = topEast / topHoriz;
    const tNormN = topNorth / topHoriz;
    east = (1 - t) * tNormE + t * cNormE;
    north = (1 - t) * tNormN + t * cNormN;
  }

  if (Math.hypot(east, north) < 1e-6) {
    return normalizeDegrees(360 - alphaDeg + screen);
  }
  return normalizeDegrees(toDeg(Math.atan2(east, north)));
}

/**
 * Source-arbitrated, tilt/rotation-compensated, time-aware circular compass processor.
 * - Prefers `webkitCompassHeading` or `deviceorientationabsolute` (`absolute: true`).
 * - Once an absolute source is observed, suppresses relative events so heading never alternates.
 * - Labels relative fallback explicitly when only relative orientation is available.
 */
export class CompassProcessor {
  private readonly cfg: CompassConfig;
  private lockedSource: CompassSource = 'unavailable';
  private smoothedHeading: number | null = null;
  private lastTimestampMs: number | null = null;

  constructor(config: Partial<CompassConfig> = {}) {
    this.cfg = { ...DEFAULT_COMPASS_CONFIG, ...config };
  }

  get config(): Readonly<CompassConfig> {
    return this.cfg;
  }

  get source(): CompassSource {
    return this.lockedSource;
  }

  get headingDeg(): number | null {
    return this.smoothedHeading;
  }

  reset(): void {
    this.lockedSource = 'unavailable';
    this.smoothedHeading = null;
    this.lastTimestampMs = null;
  }

  process(sample: OrientationSample): CompassReading | null {
    if (!Number.isFinite(sample.timestampMs)) return null;

    const screenAngle = Number.isFinite(sample.screenAngleDeg) ? (sample.screenAngleDeg ?? 0) : 0;
    const hasWebkit =
      typeof sample.webkitCompassHeading === 'number' && Number.isFinite(sample.webkitCompassHeading);
    const isAbsoluteEvent =
      !hasWebkit &&
      (sample.absolute === true || sample.eventType === 'deviceorientationabsolute') &&
      sample.alpha !== null &&
      Number.isFinite(sample.alpha);
    const isRelativeEvent =
      !hasWebkit &&
      !isAbsoluteEvent &&
      sample.alpha !== null &&
      Number.isFinite(sample.alpha);

    let incomingSource: CompassSource;
    let rawHeading: number | null;

    if (hasWebkit) {
      incomingSource = 'webkit';
      rawHeading = normalizeDegrees(sample.webkitCompassHeading! + screenAngle);
    } else if (isAbsoluteEvent) {
      incomingSource = 'absolute';
      rawHeading = computeTiltCompensatedHeading(sample.alpha!, sample.beta, sample.gamma, screenAngle);
    } else if (isRelativeEvent) {
      incomingSource = 'relative';
      rawHeading = computeTiltCompensatedHeading(sample.alpha!, sample.beta, sample.gamma, screenAngle);
    } else {
      return null;
    }

    if (rawHeading === null || !Number.isFinite(rawHeading)) return null;

    // Non-alternation arbitration (AR-01):
    // - Once 'webkit' locks, ignore non-webkit events.
    // - Once 'absolute' locks, ignore 'relative' events (upgrade to 'webkit' is allowed).
    if (this.lockedSource === 'webkit' && incomingSource !== 'webkit') {
      return this.suppressedReading(rawHeading, sample.timestampMs);
    }
    if (this.lockedSource === 'absolute' && incomingSource === 'relative') {
      return this.suppressedReading(rawHeading, sample.timestampMs);
    }

    // Upgrade from unavailable/relative -> absolute/webkit resets smoothing anchor cleanly.
    const upgraded =
      (this.lockedSource === 'relative' && (incomingSource === 'absolute' || incomingSource === 'webkit')) ||
      (this.lockedSource === 'absolute' && incomingSource === 'webkit');
    this.lockedSource = incomingSource;

    if (this.smoothedHeading === null || this.lastTimestampMs === null || upgraded) {
      this.smoothedHeading = rawHeading;
      this.lastTimestampMs = sample.timestampMs;
    } else {
      const dtMs = sample.timestampMs - this.lastTimestampMs;
      if (dtMs < 0) {
        // Ignore out-of-order older orientation timestamps
        return this.suppressedReading(rawHeading, sample.timestampMs);
      }
      if (dtMs >= this.cfg.resetGapMs) {
        this.smoothedHeading = rawHeading;
      } else {
        const clampedDt = Math.min(this.cfg.maxDtMs, Math.max(0, dtMs));
        const alpha = 1 - Math.exp(-clampedDt / this.cfg.tauMs);
        const delta = shortestAngleDelta(this.smoothedHeading, rawHeading);
        this.smoothedHeading = normalizeDegrees(this.smoothedHeading + alpha * delta);
      }
      this.lastTimestampMs = sample.timestampMs;
    }

    const isRelative = this.lockedSource === 'relative';
    return {
      headingDeg: this.smoothedHeading,
      rawHeadingDeg: rawHeading,
      source: this.lockedSource,
      isRelative,
      label: isRelative ? 'Relative compass (approximate)' : 'Absolute compass',
      timestampMs: sample.timestampMs,
      accepted: true,
    };
  }

  private suppressedReading(rawHeading: number, timestampMs: number): CompassReading {
    const isRelative = this.lockedSource === 'relative';
    return {
      headingDeg: this.smoothedHeading ?? rawHeading,
      rawHeadingDeg: rawHeading,
      source: this.lockedSource,
      isRelative,
      label: isRelative ? 'Relative compass (approximate)' : 'Absolute compass',
      timestampMs,
      accepted: false,
    };
  }
}
