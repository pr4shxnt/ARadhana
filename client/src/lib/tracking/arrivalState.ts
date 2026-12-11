export interface ArrivalPolicyConfig {
  /** Authoritative entry radius in meters (strictly <= thresholdMeters; never inflated). */
  thresholdMeters: number;
  /** Coarsest horizontal accuracy allowed to enter or confirm arrival (meters). */
  maxArrivalAccuracyMeters: number;
  /** Continuous time inside thresholdMeters with acceptable accuracy required before arrival triggers (ms). */
  dwellMs: number;
  /** Extra outward distance beyond thresholdMeters required to exit an already-arrived state (meters). */
  exitHysteresisMeters: number;
  /** Maximum age of the fix before arrival state drops back to searching (ms). */
  maxFixAgeMs: number;
}

export const DEFAULT_ARRIVAL_POLICY: Readonly<ArrivalPolicyConfig> = {
  thresholdMeters: 10,
  maxArrivalAccuracyMeters: 20,
  dwellMs: 2_000,
  exitHysteresisMeters: 5,
  maxFixAgeMs: 10_000,
};

export type ArrivalStatus =
  | 'searching'
  | 'poor_accuracy'
  | 'approaching'
  | 'dwelling'
  | 'arrived';

export interface ArrivalEvaluationInput {
  waypointId: string;
  distanceMeters: number;
  accuracyMeters: number;
  sampleTimestamp: number;
  nowMs: number;
}

export interface ArrivalSnapshot {
  waypointId: string | null;
  status: ArrivalStatus;
  arrived: boolean;
  /** True only when arrived AND current fix quality/freshness permits confirmation. */
  canConfirm: boolean;
  qualityOk: boolean;
  dwellElapsedMs: number;
  dwellRequiredMs: number;
  entryRadiusMeters: number;
  exitRadiusMeters: number;
  distanceMeters: number | null;
  accuracyMeters: number | null;
}

/**
 * Pure, deterministic quality-gated dwell & entry/exit hysteresis arrival state machine.
 * Entry NEVER exceeds `thresholdMeters`; exit uses `thresholdMeters + exitHysteresisMeters`
 * so boundary noise does not repeatedly open and close arrival prompts.
 */
export class ArrivalStateMachine {
  private cfg: ArrivalPolicyConfig;
  private activeWaypointId: string | null = null;
  private dwellStartedAtMs: number | null = null;
  private isArrived = false;
  private lastSnapshot: ArrivalSnapshot;

  constructor(config: Partial<ArrivalPolicyConfig> = {}) {
    this.cfg = { ...DEFAULT_ARRIVAL_POLICY, ...config };
    this.lastSnapshot = this.makeSnapshot(null, 'searching', false, false, 0, null, null);
  }

  get config(): Readonly<ArrivalPolicyConfig> {
    return this.cfg;
  }

  get snapshot(): ArrivalSnapshot {
    return this.lastSnapshot;
  }

  setThresholdMeters(thresholdMeters: number): void {
    if (Number.isFinite(thresholdMeters) && thresholdMeters > 0) {
      this.cfg = { ...this.cfg, thresholdMeters };
    }
  }

  reset(waypointId: string | null = null): void {
    this.activeWaypointId = waypointId;
    this.dwellStartedAtMs = null;
    this.isArrived = false;
    this.lastSnapshot = this.makeSnapshot(waypointId, 'searching', false, false, 0, null, null);
  }

  evaluate(input: ArrivalEvaluationInput): ArrivalSnapshot {
    if (this.activeWaypointId !== input.waypointId) {
      this.activeWaypointId = input.waypointId;
      this.dwellStartedAtMs = null;
      this.isArrived = false;
    }

    const fixAgeMs = input.nowMs - input.sampleTimestamp;
    if (
      !Number.isFinite(input.distanceMeters) ||
      !Number.isFinite(input.accuracyMeters) ||
      !Number.isFinite(fixAgeMs) ||
      fixAgeMs > this.cfg.maxFixAgeMs
    ) {
      this.dwellStartedAtMs = null;
      this.isArrived = false;
      this.lastSnapshot = this.makeSnapshot(
        input.waypointId,
        'searching',
        false,
        false,
        0,
        Number.isFinite(input.distanceMeters) ? input.distanceMeters : null,
        Number.isFinite(input.accuracyMeters) ? input.accuracyMeters : null,
      );
      return this.lastSnapshot;
    }

    const qualityOk = input.accuracyMeters <= this.cfg.maxArrivalAccuracyMeters;
    const entryRadius = this.cfg.thresholdMeters;
    const exitRadius = this.cfg.thresholdMeters + this.cfg.exitHysteresisMeters;

    if (this.isArrived) {
      if (input.distanceMeters > exitRadius) {
        this.isArrived = false;
        this.dwellStartedAtMs = null;
        const status: ArrivalStatus = qualityOk ? 'approaching' : 'poor_accuracy';
        this.lastSnapshot = this.makeSnapshot(
          input.waypointId,
          status,
          false,
          qualityOk,
          0,
          input.distanceMeters,
          input.accuracyMeters,
        );
        return this.lastSnapshot;
      }

      // Remain arrived inside exit hysteresis band; confirmation requires acceptable accuracy.
      this.lastSnapshot = this.makeSnapshot(
        input.waypointId,
        'arrived',
        qualityOk,
        qualityOk,
        this.cfg.dwellMs,
        input.distanceMeters,
        input.accuracyMeters,
        true,
      );
      return this.lastSnapshot;
    }

    if (!qualityOk) {
      this.dwellStartedAtMs = null;
      this.lastSnapshot = this.makeSnapshot(
        input.waypointId,
        'poor_accuracy',
        false,
        false,
        0,
        input.distanceMeters,
        input.accuracyMeters,
      );
      return this.lastSnapshot;
    }

    if (input.distanceMeters <= entryRadius) {
      if (this.dwellStartedAtMs === null) {
        this.dwellStartedAtMs = input.nowMs;
      }
      const elapsed = Math.max(0, input.nowMs - this.dwellStartedAtMs);
      if (elapsed >= this.cfg.dwellMs) {
        this.isArrived = true;
        this.lastSnapshot = this.makeSnapshot(
          input.waypointId,
          'arrived',
          true,
          true,
          elapsed,
          input.distanceMeters,
          input.accuracyMeters,
          true,
        );
        return this.lastSnapshot;
      }

      this.lastSnapshot = this.makeSnapshot(
        input.waypointId,
        'dwelling',
        false,
        true,
        elapsed,
        input.distanceMeters,
        input.accuracyMeters,
      );
      return this.lastSnapshot;
    }

    // Outside entry radius: clear any partial dwell timer.
    this.dwellStartedAtMs = null;
    this.lastSnapshot = this.makeSnapshot(
      input.waypointId,
      'approaching',
      false,
      true,
      0,
      input.distanceMeters,
      input.accuracyMeters,
    );
    return this.lastSnapshot;
  }

  private makeSnapshot(
    waypointId: string | null,
    status: ArrivalStatus,
    canConfirm: boolean,
    qualityOk: boolean,
    dwellElapsedMs: number,
    distanceMeters: number | null,
    accuracyMeters: number | null,
    arrived = status === 'arrived',
  ): ArrivalSnapshot {
    return {
      waypointId,
      status,
      arrived,
      canConfirm,
      qualityOk,
      dwellElapsedMs,
      dwellRequiredMs: this.cfg.dwellMs,
      entryRadiusMeters: this.cfg.thresholdMeters,
      exitRadiusMeters: this.cfg.thresholdMeters + this.cfg.exitHysteresisMeters,
      distanceMeters,
      accuracyMeters,
    };
  }
}
