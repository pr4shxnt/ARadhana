export interface DisposalStats {
  geometries: number;
  materials: number;
  textures: number;
}

interface Disposable {
  dispose?: () => void;
}

interface MaterialLike extends Disposable {
  map?: Disposable | null;
  normalMap?: Disposable | null;
  roughnessMap?: Disposable | null;
  metalnessMap?: Disposable | null;
  emissiveMap?: Disposable | null;
  aoMap?: Disposable | null;
  alphaMap?: Disposable | null;
  bumpMap?: Disposable | null;
  envMap?: Disposable | null;
}

interface Object3DLike {
  geometry?: Disposable | null;
  material?: MaterialLike | MaterialLike[] | null;
  traverse?: (callback: (node: Object3DLike) => void) => void;
}

const TEXTURE_MAP_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'envMap',
] as const;

/**
 * Recursively disposes Three.js geometries, materials (single or array), and attached
 * texture maps to prevent WebGL GPU memory exhaustion across repeated AR transitions.
 */
export function disposeObject3D(root: unknown): DisposalStats {
  const stats: DisposalStats = { geometries: 0, materials: 0, textures: 0 };
  if (!root || typeof root !== 'object') return stats;

  const seenGeom = new Set<Disposable>();
  const seenMat = new Set<MaterialLike>();
  const seenTex = new Set<Disposable>();

  const visit = (node: Object3DLike) => {
    if (node.geometry && typeof node.geometry.dispose === 'function' && !seenGeom.has(node.geometry)) {
      seenGeom.add(node.geometry);
      node.geometry.dispose();
      stats.geometries += 1;
    }

    const materials = Array.isArray(node.material)
      ? node.material
      : node.material
        ? [node.material]
        : [];

    for (const mat of materials) {
      if (!mat || seenMat.has(mat)) continue;
      seenMat.add(mat);

      for (const key of TEXTURE_MAP_KEYS) {
        const tex = mat[key];
        if (tex && typeof tex.dispose === 'function' && !seenTex.has(tex)) {
          seenTex.add(tex);
          tex.dispose();
          stats.textures += 1;
        }
      }

      if (typeof mat.dispose === 'function') {
        mat.dispose();
        stats.materials += 1;
      }
    }
  };

  const obj = root as Object3DLike;
  if (typeof obj.traverse === 'function') {
    obj.traverse(visit);
  } else {
    visit(obj);
  }

  return stats;
}

/**
 * Releases media buffers and any MediaStream tracks attached to a `<video>` element.
 */
export function releaseVideoElement(video: HTMLVideoElement | null | undefined): boolean {
  if (!video) return false;
  try {
    video.pause();
  } catch {
    // ignore in stubbed environments
  }
  const stream = video.srcObject as MediaStream | null;
  if (stream && typeof stream.getTracks === 'function') {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    video.srcObject = null;
  }
  if (video.getAttribute('src')) {
    video.removeAttribute('src');
    try {
      video.load();
    } catch {
      // ignore if load is unimplemented in minimal stubs
    }
  }
  return true;
}

export interface PreloadableWaypoint {
  id: string;
  media?: string;
  video?: string;
  model3d?: string;
}

interface CacheEntry {
  waypointId: string;
  url: string;
  kind: 'image' | 'video' | 'model3d';
  img?: HTMLImageElement;
}

/**
 * Bounded waypoint media preloader (retains at most `maxEntries` = active + next waypoint).
 * Deduplicates preparation by waypoint ID so repeated GPS/arrival updates never reload media.
 */
export class WaypointMediaPreloader {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, CacheEntry>();
  private preparations = 0;

  constructor(maxEntries = 2) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get size(): number {
    return this.cache.size;
  }

  get totalPreparations(): number {
    return this.preparations;
  }

  isPrepared(waypointId: string): boolean {
    return this.cache.has(waypointId);
  }

  prepare(wp: PreloadableWaypoint): boolean {
    if (!wp.id) return false;
    const url = wp.video ?? wp.model3d ?? wp.media;
    if (!url) return false;

    const existing = this.cache.get(wp.id);
    if (existing && existing.url === url) {
      return false; // Already prepared — zero redundant reload
    }

    const kind: CacheEntry['kind'] = wp.video ? 'video' : wp.model3d ? 'model3d' : 'image';
    const entry: CacheEntry = { waypointId: wp.id, url, kind };

    if (kind === 'image' && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = url;
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
      }
      entry.img = img;
    }

    this.cache.set(wp.id, entry);
    this.preparations += 1;

    while (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (!oldestKey || oldestKey === wp.id) break;
      this.evictKey(oldestKey);
    }

    return true;
  }

  evictExcept(keepIds: Iterable<string>): void {
    const keep = new Set(keepIds);
    for (const key of [...this.cache.keys()]) {
      if (!keep.has(key)) {
        this.evictKey(key);
      }
    }
  }

  clear(): void {
    for (const key of [...this.cache.keys()]) {
      this.evictKey(key);
    }
  }

  private evictKey(key: string): void {
    const entry = this.cache.get(key);
    if (entry?.img) {
      entry.img.src = '';
    }
    this.cache.delete(key);
  }
}
