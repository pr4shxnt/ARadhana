import type { Page, WebSocketRoute } from '@playwright/test';
import { installApi, json, user, deferred } from './api';

export interface SensorOptions {
  permission?: 'granted' | 'denied' | 'reject';
  missingGPS?: boolean;
  vendorFailure?: boolean;
  sceneLoaded?: boolean;
  playReject?: boolean;
  delayOpen?: boolean;
  visualMarkerSupported?: boolean;
}

type GPSInput = { kind: 'gps'; lat: number; long: number; accuracy: number };
type OrientationInput = { kind: 'orientation'; alpha: number | null; beta: number | null; gamma: number | null; absolute: boolean; webkitCompassHeading?: number };
export type TraceInput = (GPSInput | OrientationInput) & { atMs: number; sampleTimestamp: number; ordinal: number };
export interface TraceStep { input: TraceInput; heading: string | null; calibrating: boolean; distance: number }

export function validateTrace(steps: TraceStep[]) {
  let lastTime = -1;
  let lastOrdinal = -1;
  for (const { input } of steps) {
    if (!Number.isFinite(input.atMs) || input.atMs < 0 || input.atMs < lastTime ||
      !Number.isInteger(input.ordinal) || input.ordinal <= lastOrdinal || !Number.isFinite(input.sampleTimestamp)) {
      throw new Error('Invalid trace: atMs must be nondecreasing, ordinal strictly increasing, sampleTimestamp finite');
    }
    if (input.kind === 'gps') {
      if (![input.lat, input.long, input.accuracy].every(Number.isFinite) || Math.abs(input.lat) > 90 || Math.abs(input.long) > 180 || input.accuracy < 0) throw new Error('Invalid trace GPS coordinates/accuracy');
    } else if (input.kind === 'orientation') {
      if (![input.alpha, input.beta, input.gamma].every((v) => v === null || Number.isFinite(v)) || typeof input.absolute !== 'boolean') throw new Error('Invalid trace orientation');
    } else throw new Error('Invalid trace kind');
    lastTime = input.atMs;
    lastOrdinal = input.ordinal;
  }
}

export interface ResourceSnapshot {
  watches: number; listeners: number; frames: number; timers: number; intervals: number; tracks: number; sockets: number;
}

interface SensorProbe {
  input(input: TraceInput, late?: boolean): void;
  error(code: number, late?: boolean): void;
  snapshot(): ResourceSnapshot;
  late(): void;
  open(): void;
  loadScenes(): void;
  followCalls: number;
  gpsErrors: number[];
  disposed: { geometries: number; materials: number; textures: number };
  liveEntities(): number;
  listenerLabels(): string[];
}

declare global { interface Window { sensorProbe: SensorProbe } }

/** Serializable boundary driver. Never imports/calls application tracking functions. */
function installDriver(options: SensorOptions) {
  let inheritedOwner = false;
  const owned = () => {
    if (inheritedOwner) return true;
    const stack = new Error().stack ?? '';
    return (
      stack.includes('/src/pages/PathfinderPage.tsx') ||
      stack.includes('/src/lib/tracking/') ||
      stack.includes('/src/lib/ar/')
    );
  };
  const runOwned = <T>(fn: () => T): T => {
    const before = inheritedOwner;
    inheritedOwner = true;
    try { return fn(); } finally { inheritedOwner = before; }
  };
  const watches = new Map<number, { success: PositionCallback; error?: PositionErrorCallback }>();
  const retiredWatches: { success: PositionCallback; error?: PositionErrorCallback }[] = [];
  let watchId = 0;
  const gpsErrors: number[] = [];
  const geo = {
    watchPosition(success: PositionCallback, error?: PositionErrorCallback) {
      const id = ++watchId;
      watches.set(id, { success, error });
      return id;
    },
    clearWatch(id: number) {
      const record = watches.get(id);
      if (record) retiredWatches.push(record);
      watches.delete(id);
    },
    getCurrentPosition(success: PositionCallback, error?: PositionErrorCallback) { geo.watchPosition(success, error); },
  };
  if (options.missingGPS) Reflect.deleteProperty(Navigator.prototype, 'geolocation');
  else Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geo });
  Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { configurable: true, value: () =>
    options.permission === 'reject' ? Promise.reject(new Error('Synthetic compass rejection')) : Promise.resolve(options.permission ?? 'granted') });

  type Listener = { target: EventTarget; type: string; original: EventListenerOrEventListenerObject; wrapped: EventListener; capture: boolean; active: boolean };
  const listeners: Listener[] = [];
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function(type, callback, settings) {
    // WebSocket property handlers belong to the browser/socket boundary and are
    // counted by socket identity; only explicit application subscriptions count here.
    if (!callback || this instanceof WebSocket || !owned()) return add.call(this, type, callback, settings);
    const capture = typeof settings === 'boolean' ? settings : settings?.capture ?? false;
    const existing = listeners.find((r) => r.active && r.target === this && r.type === type && r.original === callback && r.capture === capture);
    if (existing) return;
    const record: Listener = { target: this, type, original: callback, capture, active: true, wrapped: () => {} };
    record.wrapped = (event) => {
      if (typeof settings === 'object' && settings.once) record.active = false;
      runOwned(() => typeof callback === 'function' ? callback.call(this, event) : callback.handleEvent(event));
    };
    listeners.push(record);
    return add.call(this, type, record.wrapped, settings);
  };
  EventTarget.prototype.removeEventListener = function(type, callback, settings) {
    const capture = typeof settings === 'boolean' ? settings : settings?.capture ?? false;
    const record = listeners.find((r) => r.active && r.target === this && r.type === type && r.original === callback && r.capture === capture);
    if (record) {
      record.active = false;
      return remove.call(this, type, record.wrapped, settings);
    }
    return remove.call(this, type, callback, settings);
  };
  const frames = new Set<number>();
  const timers = new Set<number>();
  const intervals = new Set<number>();
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    if (!owned()) return raf(callback);
    const id = raf((time) => { frames.delete(id); runOwned(() => callback(time)); });
    frames.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => { frames.delete(id); cancel(id); };
  const timeout = window.setTimeout.bind(window);
  const clear = window.clearTimeout.bind(window);
  window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (!owned() || typeof callback !== 'function') return timeout(callback, delay, ...args);
    const id = timeout(() => { timers.delete(id); runOwned(() => callback(...args)); }, delay);
    timers.add(id);
    return id;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => { if (typeof id === 'number') timers.delete(id); clear(id); };
  const interval = window.setInterval.bind(window);
  const clearIntervalOriginal = window.clearInterval.bind(window);
  window.setInterval = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
    if (!owned() || typeof callback !== 'function') return interval(callback, delay, ...args);
    const id = interval(() => runOwned(() => callback(...args)), delay);
    intervals.add(id);
    return id;
  }) as typeof window.setInterval;
  window.clearInterval = (id) => { if (typeof id === 'number') intervals.delete(id); clearIntervalOriginal(id); };

  const sockets: { ws: WebSocket; open?: (e: Event) => void; message?: (e: MessageEvent) => void }[] = [];
  const NativeSocket = window.WebSocket;
  window.WebSocket = new Proxy(NativeSocket, { construct(Target, args: [string, string?]) {
    const ws = new Target(...args);
    if (args[0].includes('/ws/pathfinder')) {
      const record: typeof sockets[number] = { ws };
      sockets.push(record);
      let openListener: EventListener | undefined;
      let messageListener: EventListener | undefined;
      Object.defineProperties(ws, {
        onopen: { configurable: true, set(callback: ((e: Event) => void) | null) {
          if (openListener) ws.removeEventListener('open', openListener);
          if (callback) {
            record.open = callback;
            openListener = (e: Event) => { if (!options.delayOpen) runOwned(() => callback(e)); };
            ws.addEventListener('open', openListener);
          }
        } },
        onmessage: { configurable: true, set(callback: ((e: MessageEvent) => void) | null) {
          if (messageListener) ws.removeEventListener('message', messageListener);
          if (callback) {
            record.message = callback;
            messageListener = (e: Event) => runOwned(() => callback(e as MessageEvent));
            ws.addEventListener('message', messageListener);
          }
        } },
      });
    }
    return ws;
  } });

  // Minimal vendor surface; app's actual spawn/position/follow/cleanup code executes.
  let followCalls = 0;
  let tracks = 0;
  const disposed = { geometries: 0, materials: 0, textures: 0 };
  class Vector3 {
    x: number; y: number; z: number;
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; followCalls++; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    add(v: Vector3) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
    applyQuaternion() { return this; }
    lengthSq() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
    normalize() { return this.multiplyScalar(1 / Math.sqrt(this.lengthSq())); }
    multiplyScalar(s: number) { this.x *= s; this.y *= s; this.z *= s; return this; }
  }
  class Quaternion { x = 0; y = 0; z = 0; w = 1; }
  class Box3 { setFromObject() { return this; } getSize(v: Vector3) { return v.set(1, 1, 1); } }
  Object.assign(window, { THREE: { Vector3, Quaternion, Box3 } });
  class Entity extends HTMLElement {
    object3D = {
      position: new Vector3(), scale: new Vector3(1, 1, 1),
      geometry: { dispose() { disposed.geometries += 1; } },
      material: {
        map: { dispose() { disposed.textures += 1; } },
        dispose() { disposed.materials += 1; },
      },
      traverse(cb: (node: unknown) => void) { cb(this); },
      getWorldPosition(v: Vector3) { v.x = 0; v.y = 1.6; v.z = 0; return v; },
      getWorldQuaternion(q: Quaternion) { return q; }, lookAt() {}, rotateY() {},
    };
  }
  const scenes: HTMLElement[] = [];
  class Scene extends HTMLElement {
    hasLoaded = options.sceneLoaded !== false;
    connectedCallback() {
      scenes.push(this);
      // Simulated camera track is vendor-owned; production scene cleanup must stop it.
      const video = document.createElement('video');
      let active = true;
      tracks++;
      Object.defineProperty(video, 'srcObject', { value: { getTracks: () => [{ stop: () => { if (active) { active = false; tracks--; } } }] } });
      this.append(video);
    }
  }
  customElements.define('a-scene', Scene);
  for (const name of ['a-camera', 'a-video', 'a-entity', 'a-circle']) customElements.define(name, class extends Entity {});
  if (options.visualMarkerSupported) {
    customElements.define('a-marker', class extends Entity {});
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [] }) },
    });
  }
  Object.defineProperties(HTMLMediaElement.prototype, {
    play: { configurable: true, value: () => options.playReject ? Promise.reject(new Error('Synthetic autoplay rejected')) : Promise.resolve() },
    pause: { configurable: true, value: () => {} },
    readyState: { configurable: true, get: () => 1 },
  });
  Object.defineProperties(HTMLVideoElement.prototype, { videoWidth: { get: () => 1920 }, videoHeight: { get: () => 1080 } });

  const input: SensorProbe['input'] = (sample, late = false) => {
    if (sample.kind === 'gps') {
      const value = { coords: { latitude: sample.lat, longitude: sample.long, accuracy: sample.accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON: () => ({}) }, timestamp: sample.sampleTimestamp, toJSON: () => ({}) };
      for (const record of late ? retiredWatches : watches.values()) runOwned(() => record.success(value));
    } else {
      const event = new Event('deviceorientationabsolute');
      Object.assign(event, { alpha: sample.alpha, beta: sample.beta, gamma: sample.gamma, absolute: sample.absolute, webkitCompassHeading: sample.webkitCompassHeading });
      if (late) {
        for (const record of listeners.filter((r) => !r.active && r.type.startsWith('deviceorientation'))) runOwned(() => record.wrapped(event));
      } else window.dispatchEvent(event);
    }
  };
  window.sensorProbe = {
    input,
    error(code, late = false) {
      gpsErrors.push(code);
      for (const r of late ? retiredWatches : watches.values()) runOwned(() => r.error?.({ code, message: 'Synthetic GPS error', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    },
    snapshot: () => ({ watches: watches.size, listeners: listeners.filter((r) => r.active).length, frames: frames.size, timers: timers.size, intervals: intervals.size, tracks, sockets: sockets.filter((r) => r.ws.readyState < 2).length }),
    late() {
      input({ kind: 'gps', lat: 1, long: 2, accuracy: 3, atMs: 0, sampleTimestamp: 0, ordinal: 0 }, true);
      input({ kind: 'orientation', alpha: 180, beta: 0, gamma: 0, absolute: true, atMs: 0, sampleTimestamp: 0, ordinal: 1 }, true);
      for (const r of sockets) {
        runOwned(() => r.open?.(new Event('open')));
        runOwned(() => r.message?.(new MessageEvent('message', { data: JSON.stringify({ type: 'visit_result', confirmed: true }) })));
      }
    },
    open: () => { const r = sockets.at(-1); if (r) runOwned(() => r.open?.(new Event('open'))); },
    loadScenes() { scenes.forEach((scene) => scene.dispatchEvent(new Event('loaded'))); },
    get followCalls() { return followCalls; }, gpsErrors, disposed,
    liveEntities: () => document.querySelectorAll('a-video,a-entity,a-circle').length,
    listenerLabels: () => listeners.filter((r) => r.active).map((r) => `${r.type}:${r.target instanceof HTMLElement ? r.target.tagName : 'window'}`),
  };
}

export const waypoint = { id: 'synthetic-checkpoint', name: 'Synthetic Courtyard', description: 'Synthetic test checkpoint', type: 'start', index: 0, coordinates: { lat: '27', long: '85' } };
export const progress = (distanceMeters = 120, arrived = false, video = false, model = false) => ({
  type: 'progress', nextWaypoint: { ...waypoint, ...(video ? { type: 'milestone', video: '/synthetic.mp4' } : {}), ...(model ? { type: 'node', model3d: '/synthetic.glb' } : {}) },
  distanceMeters, bearingDegrees: 45, arrived, allVisited: false,
});

export async function installSensors(page: Page, options: SensorOptions = {}) {
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const sockets: WebSocketRoute[] = [];
  const frames: unknown[] = [];
  const startRequested = deferred();
  const ticketRequested = deferred();
  let startGate = Promise.resolve();
  let ticketGate = Promise.resolve();
  const api = await installApi(page.context(), async (route, call) => {
    if (call.path === '/auth/me') await json(route, 200, { user });
    else if (call.path === '/visiting-places') await json(route, 200, { places: [{ id: 'synthetic-place', name: 'Synthetic Site', description: 'Synthetic trace only', lat: '27', long: '85' }] });
    else if (call.path === '/user-progress/summary') await json(route, 200, { user: { name: 'Synthetic Visitor', avatar: null }, trips: [] });
    else if (call.path === '/user/points') await json(route, 200, { total: 0, entries: [], rewards: [] });
    else if (call.path === '/user/profile') await json(route, 200, { user: { ...user, name: 'Synthetic Visitor', avatar: null } });
    else if (call.path === '/user-progress' && call.method === 'POST') {
      startRequested.release(); await startGate;
      await json(route, 200, { progress: { id: 'synthetic-progress', user_id: user.id, visiting_place_id: 'synthetic-place', route_progress: [] } });
    } else if (call.path === '/ws/ticket') {
      ticketRequested.release(); await ticketGate;
      await json(route, 200, { ticket: 'synthetic-ticket', expiresIn: 30 });
    } else { api.unexpected.push(`${call.method} ${call.path}`); await json(route, 500, { error: 'Unexpected sensor API request' }); }
  }, (socket) => {
    sockets.push(socket);
    socket.onMessage((data) => frames.push(JSON.parse(String(data))));
  });
  await page.context().route('**/vendor/**', (route) => options.vendorFailure ? route.abort('failed') : route.fulfill({ contentType: 'application/javascript', body: '/* Controlled vendor boundary; scene supplied by init script. */' }));
  await page.context().route('**/synthetic.mp4', (route) => route.fulfill({ status: 204 }));
  // Install after routeWebSocket's init script so its real routed implementation
  // remains the boundary we observe rather than replacing this probe later.
  await page.context().addInitScript(installDriver, options);
  return { ...api, frames, sockets, startRequested, ticketRequested,
    holdStart: (promise: Promise<void>) => { startGate = promise; }, holdTicket: (promise: Promise<void>) => { ticketGate = promise; },
    send: (message: unknown) => sockets.at(-1)!.send(JSON.stringify(message)),
    closeLatestSocket: () => sockets.at(-1)?.close(),
  };
}
