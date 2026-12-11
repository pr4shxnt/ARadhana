export type VisualAnchorMode = 'marker' | 'webxr' | 'compass_fallback';

export interface VisualAnchorCapabilities {
  secureContext: boolean;
  hasCameraApi: boolean;
  hasWebGL: boolean;
  hasWebXRAr: boolean;
  hasArjsMarker: boolean;
  supportedMode: VisualAnchorMode;
  reason: string;
}

export type VisualAnchorState = 'unsupported' | 'searching' | 'locked' | 'lost_fallback';

export interface VisualAnchorSpec {
  landmarkKey: string;
  landmarkLabel: string;
  markerPreset: 'hiro' | 'kanji';
  fallbackDescription: string;
}

export interface VisualAnchorSnapshot {
  state: VisualAnchorState;
  mode: VisualAnchorMode;
  badgeText: string;
  landmarkLabel: string | null;
  lockCount: number;
  fallbackCount: number;
}

export interface VisualAnchorControllerOptions {
  searchFallbackMs?: number;
  lockLossFallbackMs?: number;
  onChange?: (snapshot: VisualAnchorSnapshot) => void;
}

export const REPRESENTATIVE_VISUAL_ANCHORS: readonly VisualAnchorSpec[] = [
  {
    landmarkKey: 'nandi-statue',
    landmarkLabel: 'Nandi Statue (Pashupatinath)',
    markerPreset: 'hiro',
    fallbackDescription: 'Stabilized compass-anchored 3D placement at 3m eye-level ground drop.',
  },
  {
    landmarkKey: 'orchid-gate',
    landmarkLabel: 'Orchid College Main Gate',
    markerPreset: 'hiro',
    fallbackDescription: 'Stabilized compass-anchored media presentation.',
  },
];

/**
 * Matches a representative heritage landmark checkpoint (or any 3D-model checkpoint)
 * eligible for the optional visual-anchor prototype.
 */
export function findVisualAnchorSpec(waypoint: {
  id: string;
  name: string;
  model3d?: string;
}): VisualAnchorSpec | null {
  const lower = waypoint.name.toLowerCase();
  if (lower.includes('nandi')) return REPRESENTATIVE_VISUAL_ANCHORS[0]!;
  if (lower.includes('orchid') && lower.includes('management')) return REPRESENTATIVE_VISUAL_ANCHORS[1]!;
  if (waypoint.model3d) {
    return {
      landmarkKey: waypoint.id,
      landmarkLabel: waypoint.name,
      markerPreset: 'hiro',
      fallbackDescription: 'Stabilized compass-anchored 3D placement.',
    };
  }
  return null;
}

interface ProbeEnvironment {
  secureContext?: boolean;
  hasCameraApi?: boolean;
  hasWebGL?: boolean;
  hasWebXRAr?: boolean;
  hasArjsMarker?: boolean;
}

/**
 * Probes browser capability for visual anchoring (secure origin, camera API, WebGL,
 * WebXR immersive-ar, and vendored AR.js `a-marker` support) without throwing.
 */
export async function probeVisualAnchorCapabilities(
  overrides: ProbeEnvironment = {},
): Promise<VisualAnchorCapabilities> {
  const secureContext =
    overrides.secureContext ?? (typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false);

  const hasCameraApi =
    overrides.hasCameraApi ??
    (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function');

  let hasWebGL = overrides.hasWebGL ?? false;
  if (overrides.hasWebGL === undefined && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      hasWebGL = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
      hasWebGL = false;
    }
  }

  let hasWebXRAr = overrides.hasWebXRAr ?? false;
  if (overrides.hasWebXRAr === undefined && typeof navigator !== 'undefined') {
    const xr = (navigator as Navigator & { xr?: { isSessionSupported?: (mode: string) => Promise<boolean> } }).xr;
    if (xr && typeof xr.isSessionSupported === 'function') {
      try {
        hasWebXRAr = await xr.isSessionSupported('immersive-ar');
      } catch {
        hasWebXRAr = false;
      }
    }
  }

  let hasArjsMarker = overrides.hasArjsMarker ?? false;
  if (overrides.hasArjsMarker === undefined && typeof window !== 'undefined') {
    const aframe = (window as Window & { AFRAME?: { components?: Record<string, unknown> } }).AFRAME;
    hasArjsMarker = Boolean(
      aframe?.components?.['arjs'] ||
        (typeof customElements !== 'undefined' && customElements.get('a-marker')),
    );
  }

  let supportedMode: VisualAnchorMode = 'compass_fallback';
  let reason: string;

  if (!secureContext) {
    reason = 'Visual anchoring requires HTTPS (or localhost) — using compass anchor fallback.';
  } else if (!hasCameraApi) {
    reason = 'Camera API unavailable — using compass anchor fallback.';
  } else if (!hasWebGL) {
    reason = 'WebGL unavailable — using compass anchor fallback.';
  } else if (hasWebXRAr) {
    supportedMode = 'webxr';
    reason = 'WebXR immersive-ar available (marker fallback supported).';
  } else if (hasArjsMarker) {
    supportedMode = 'marker';
    reason = 'Vendored AR.js marker tracking available.';
  } else {
    reason = 'Visual tracking runtime unavailable — using compass anchor fallback.';
  }

  return {
    secureContext,
    hasCameraApi,
    hasWebGL,
    hasWebXRAr,
    hasArjsMarker,
    supportedMode,
    reason,
  };
}

/**
 * Capability-gated visual-anchor state machine with automatic bounded fallback to
 * stabilized compass-anchored presentation on unsupported devices or lock loss.
 */
export class VisualAnchorController {
  private readonly searchFallbackMs: number;
  private readonly lockLossFallbackMs: number;
  private readonly onChange?: (snapshot: VisualAnchorSnapshot) => void;

  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private snapshot: VisualAnchorSnapshot = {
    state: 'unsupported',
    mode: 'compass_fallback',
    badgeText: 'Using compass anchor fallback',
    landmarkLabel: null,
    lockCount: 0,
    fallbackCount: 0,
  };

  constructor(options: VisualAnchorControllerOptions = {}) {
    this.searchFallbackMs = options.searchFallbackMs ?? 5_000;
    this.lockLossFallbackMs = options.lockLossFallbackMs ?? 3_000;
    this.onChange = options.onChange;
  }

  get current(): Readonly<VisualAnchorSnapshot> {
    return this.snapshot;
  }

  start(capabilities: VisualAnchorCapabilities, spec: VisualAnchorSpec): VisualAnchorSnapshot {
    if (this.disposed) return this.snapshot;
    this.clearTimer();

    if (capabilities.supportedMode === 'compass_fallback') {
      return this.update({
        state: 'unsupported',
        mode: 'compass_fallback',
        badgeText: 'Using compass anchor fallback',
        landmarkLabel: spec.landmarkLabel,
        fallbackCount: this.snapshot.fallbackCount + 1,
      });
    }

    const snap = this.update({
      state: 'searching',
      mode: capabilities.supportedMode,
      badgeText: 'Point camera at landmark marker — compass fallback active',
      landmarkLabel: spec.landmarkLabel,
    });

    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      if (this.disposed || this.snapshot.state !== 'searching') return;
      this.update({
        state: 'lost_fallback',
        mode: 'compass_fallback',
        badgeText: 'Using compass anchor fallback',
        fallbackCount: this.snapshot.fallbackCount + 1,
      });
    }, this.searchFallbackMs);

    return snap;
  }

  onMarkerFound(): VisualAnchorSnapshot {
    if (this.disposed) return this.snapshot;
    this.clearTimer();
    return this.update({
      state: 'locked',
      badgeText: 'Visual anchor locked',
      lockCount: this.snapshot.lockCount + 1,
    });
  }

  onMarkerLost(): VisualAnchorSnapshot {
    if (this.disposed || this.snapshot.state !== 'locked') return this.snapshot;
    this.clearTimer();
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      if (this.disposed) return;
      this.update({
        state: 'lost_fallback',
        mode: 'compass_fallback',
        badgeText: 'Visual lock lost — using compass anchor fallback',
        fallbackCount: this.snapshot.fallbackCount + 1,
      });
    }, this.lockLossFallbackMs);
    return this.snapshot;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  private update(patch: Partial<VisualAnchorSnapshot>): VisualAnchorSnapshot {
    this.snapshot = { ...this.snapshot, ...patch };
    this.onChange?.(this.snapshot);
    return this.snapshot;
  }
}
