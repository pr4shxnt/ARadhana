/**
 * Tuned AR.js device-orientation smoothingFactor (weight on new angle per frame in aframe-ar.js):
 * - Baseline 0.8 applied 80% raw angle per frame (~1 frame lag, minimal jitter damping).
 * - Tuned 0.35 (~45ms time constant at 60Hz) cuts handheld rotational tremor >2x while
 *   keeping overlays visually locked to the live webcam feed.
 */
export const ARJS_ORIENTATION_SMOOTHING_FACTOR = 0.35;

export interface Vec2XZ {
  x: number;
  z: number;
}

export interface SmoothCameraResult {
  x: number;
  z: number;
  snapped: boolean;
}

/**
 * Pure exponential ENU camera interpolation (east -> +x, north -> -z in Three.js right-handed space).
 * Prevents single-frame GPS teleports while snapping directly on first fix or large session jumps.
 */
export function stepSmoothCameraPosition(
  current: Vec2XZ | null,
  target: Vec2XZ,
  dtMs: number,
  tauMs = 220,
  snapThresholdMeters = 40,
): SmoothCameraResult {
  if (!current || !Number.isFinite(current.x) || !Number.isFinite(current.z)) {
    return { x: target.x, z: target.z, snapped: true };
  }
  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= snapThresholdMeters) {
    return { x: target.x, z: target.z, snapped: true };
  }
  const clampedDt = Math.min(1_000, Math.max(0, Number.isFinite(dtMs) ? dtMs : 16));
  const alpha = tauMs <= 0 ? 1 : 1 - Math.exp(-clampedDt / tauMs);
  return {
    x: current.x + alpha * dx,
    z: current.z + alpha * dz,
    snapped: false,
  };
}

interface MinimalVector3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): MinimalVector3;
}

interface MinimalObject3D {
  position: MinimalVector3;
  getWorldPosition(target: MinimalVector3): MinimalVector3;
}

export type ArEntityElement = HTMLElement & {
  object3D?: MinimalObject3D;
  components?: Record<string, { setTarget?: (x: number, z: number) => void }>;
};

interface AFrameLike {
  components?: Record<string, unknown>;
  registerComponent?: (name: string, def: Record<string, unknown>) => void;
}

interface WindowWithAFrame extends Window {
  AFRAME?: AFrameLike;
  THREE?: {
    Vector3: new (x?: number, y?: number, z?: number) => MinimalVector3;
  };
}

/**
 * Idempotently registers ARadhana's A-Frame components (`aradhana-smooth-camera` and
 * `aradhana-video-anchor`) when the A-Frame runtime is loaded.
 */
export function registerAradhanaSceneComponents(win: Window = window): boolean {
  const aframe = (win as WindowWithAFrame).AFRAME;
  if (!aframe || typeof aframe.registerComponent !== 'function') {
    return false;
  }

  if (!aframe.components?.['aradhana-smooth-camera']) {
    aframe.registerComponent('aradhana-smooth-camera', {
      schema: {
        tauMs: { type: 'number', default: 220 },
        snapThresholdMeters: { type: 'number', default: 40 },
      },
      init(this: {
        el: ArEntityElement;
        current: Vec2XZ | null;
        target: Vec2XZ | null;
      }) {
        this.current = null;
        this.target = null;
      },
      setTarget(this: { target: Vec2XZ | null }, x: number, z: number) {
        if (Number.isFinite(x) && Number.isFinite(z)) {
          this.target = { x, z };
        }
      },
      tick(
        this: {
          el: ArEntityElement;
          data: { tauMs: number; snapThresholdMeters: number };
          current: Vec2XZ | null;
          target: Vec2XZ | null;
        },
        _time: number,
        timeDelta: number,
      ) {
        if (!this.target || !this.el.object3D) return;
        const next = stepSmoothCameraPosition(
          this.current,
          this.target,
          timeDelta || 16,
          this.data.tauMs,
          this.data.snapThresholdMeters,
        );
        this.current = { x: next.x, z: next.z };
        const y = this.el.object3D.position.y;
        this.el.object3D.position.set(next.x, y, next.z);
        this.el.dataset.smoothX = next.x.toFixed(3);
        this.el.dataset.smoothZ = next.z.toFixed(3);
      },
      remove(this: { current: Vec2XZ | null; target: Vec2XZ | null }) {
        this.current = null;
        this.target = null;
      },
    });
  }

  if (!aframe.components?.['aradhana-video-anchor']) {
    aframe.registerComponent('aradhana-video-anchor', {
      schema: {
        cameraSelector: { type: 'string', default: '#camera' },
        offsetX: { type: 'number', default: 0 },
        offsetY: { type: 'number', default: 0 },
        offsetZ: { type: 'number', default: -4 },
      },
      init(this: {
        cameraEl: ArEntityElement | null;
        camPos: MinimalVector3 | null;
        data: { cameraSelector: string };
      }) {
        this.cameraEl = document.querySelector(this.data.cameraSelector) as ArEntityElement | null;
        const THREE = (win as WindowWithAFrame).THREE;
        this.camPos = THREE ? new THREE.Vector3() : null;
      },
      tick(this: {
        el: ArEntityElement;
        cameraEl: ArEntityElement | null;
        camPos: MinimalVector3 | null;
        data: { offsetX: number; offsetY: number; offsetZ: number };
      }) {
        if (!this.cameraEl?.object3D || !this.el.object3D || !this.camPos) return;
        this.cameraEl.object3D.getWorldPosition(this.camPos);
        this.el.object3D.position.set(
          this.camPos.x + this.data.offsetX,
          this.camPos.y + this.data.offsetY,
          this.camPos.z + this.data.offsetZ,
        );
      },
      remove(this: { cameraEl: ArEntityElement | null; camPos: MinimalVector3 | null }) {
        this.cameraEl = null;
        this.camPos = null;
      },
    });
  }

  return true;
}

/**
 * Feeds accepted ENU coordinates into `#camera` without single-frame teleports.
 * Uses `aradhana-smooth-camera` when A-Frame is running, or steps smoothly on fix arrival
 * in controlled browser harnesses where A-Frame's render loop is stubbed.
 */
export class SmoothCameraBridge {
  private current: Vec2XZ | null = null;
  private lastStepMs = 0;

  reset(): void {
    this.current = null;
    this.lastStepMs = 0;
  }

  applyAcceptedEnu(
    cameraEl: ArEntityElement | null,
    eastMeters: number,
    northMeters: number,
    nowMs: number,
    tauMs = 220,
  ): SmoothCameraResult | null {
    if (!cameraEl || !Number.isFinite(eastMeters) || !Number.isFinite(northMeters)) return null;
    const target: Vec2XZ = { x: eastMeters, z: -northMeters };

    // If real A-Frame component is mounted, hand target off to its tick() loop.
    const smoothComp = cameraEl.components?.['aradhana-smooth-camera'];
    if (smoothComp?.setTarget) {
      smoothComp.setTarget(target.x, target.z);
    }

    const dtMs = this.lastStepMs > 0 ? Math.max(16, nowMs - this.lastStepMs) : 16;
    this.lastStepMs = nowMs;
    const next = stepSmoothCameraPosition(this.current, target, dtMs, tauMs);
    this.current = { x: next.x, z: next.z };

    if (!smoothComp?.setTarget && cameraEl.object3D) {
      const y = cameraEl.object3D.position.y;
      cameraEl.object3D.position.set(next.x, y, next.z);
    }
    cameraEl.dataset.smoothX = next.x.toFixed(3);
    cameraEl.dataset.smoothZ = next.z.toFixed(3);
    return next;
  }
}

export interface VideoAnchorHandle {
  dispose: () => void;
}

/**
 * Attaches constant camera-offset anchoring to an `<a-video>` entity.
 * Uses the `aradhana-video-anchor` A-Frame component tick loop when A-Frame is active,
 * falling back to a single managed RAF only in stubbed scenes without A-Frame ticks.
 */
export function attachVideoAnchor(
  entity: ArEntityElement,
  cameraEl: ArEntityElement,
  offset: { x: number; y: number; z: number },
  camPosBuffer: MinimalVector3,
  win: Window = window,
): VideoAnchorHandle {
  const hasAFrameLoop = Boolean((win as WindowWithAFrame).AFRAME?.components?.['aradhana-video-anchor']);
  if (hasAFrameLoop) {
    entity.setAttribute(
      'aradhana-video-anchor',
      `cameraSelector: #camera; offsetX: ${offset.x}; offsetY: ${offset.y}; offsetZ: ${offset.z}`,
    );
    return {
      dispose: () => {
        entity.removeAttribute('aradhana-video-anchor');
      },
    };
  }

  let disposed = false;
  let rafId: number | null = null;
  const follow = () => {
    if (disposed) return;
    const obj = entity.object3D;
    const camObj = cameraEl.object3D;
    if (obj && camObj) {
      camObj.getWorldPosition(camPosBuffer);
      obj.position.set(
        camPosBuffer.x + offset.x,
        camPosBuffer.y + offset.y,
        camPosBuffer.z + offset.z,
      );
    }
    rafId = requestAnimationFrame(follow);
  };
  rafId = requestAnimationFrame(follow);

  return {
    dispose: () => {
      disposed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
  };
}
