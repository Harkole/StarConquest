import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyGhostIntelMaterial } from './ghostIntelMaterial.ts';

export const DESTROYER_GLB_FILENAME = 'destroyer.glb';
/** Canonical Destroyer length in StarConquest world units (docs/artstyle.md #12). */
export const DESTROYER_CANONICAL_LENGTH = 4.8;
/**
 * Cross-section analysis shows `destroyer.glb` tapers toward `-X` (bow) and flares
 * widest at `+X` (stern). Rotating `+Math.PI / 2` around Y aligns `-X` to `+Z` forward.
 */
export const DESTROYER_GLB_YAW_OFFSET = Math.PI / 2;
/** Space-lighting PBR tuning over the baked baseColorTexture (which exports matte at roughness 1.0). */
export const DESTROYER_GLB_METALNESS = 0.45;
export const DESTROYER_GLB_ROUGHNESS = 0.58;

export interface DestroyerGlbAttachOptions {
  readonly wireframe: boolean;
  readonly wireframeMaterial: THREE.Material;
}

let cachedTemplate: THREE.Group | null = null;
let loadPromise: Promise<THREE.Group | null> | null = null;

/**
 * Resolves a model URL from Vite's `public/models/` directory using literal
 * `import.meta.env.BASE_URL` so both dev (`/`) and GitHub Pages (`/StarConquest/`) work.
 */
export function resolvePublicModelUrl(
  filename: string,
  baseUrlOverride?: string,
): string {
  const rawBase = baseUrlOverride ?? import.meta.env.BASE_URL ?? '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalizedBase}models/${filename}`;
}

function normalizeDestroyerScene(rawScene: THREE.Group): THREE.Group {
  rawScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }

    // Ensure smooth PBR lighting when the exported GLB omits vertex normals.
    if (obj.geometry instanceof THREE.BufferGeometry && !obj.geometry.attributes.normal) {
      obj.geometry.computeVertexNormals();
    }

    const tuneMaterial = (mat: THREE.Material): void => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.metalness = DESTROYER_GLB_METALNESS;
        mat.roughness = DESTROYER_GLB_ROUGHNESS;
        mat.needsUpdate = true;
      }
    };

    if (Array.isArray(obj.material)) {
      obj.material.forEach(tuneMaterial);
    } else if (obj.material) {
      tuneMaterial(obj.material);
    }
  });

  // Compute raw bounds before centering/scaling.
  rawScene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);

  // Center the raw mesh at the origin inside an inner pivot.
  rawScene.position.sub(center);

  const longestHorizontalAxis = Math.max(size.x, size.z, 0.001);
  const uniformScale = DESTROYER_CANONICAL_LENGTH / longestHorizontalAxis;

  const normalized = new THREE.Group();
  normalized.name = 'destroyer_glb_mesh';
  normalized.rotation.y = DESTROYER_GLB_YAW_OFFSET;
  normalized.scale.setScalar(uniformScale);
  normalized.add(rawScene);
  return normalized;
}

function cloneNormalizedTemplate(
  template: THREE.Group,
  options: DestroyerGlbAttachOptions,
): THREE.Group {
  const instance = template.clone(true);
  if (options.wireframe) {
    instance.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = options.wireframeMaterial;
      }
    });
  }
  return instance;
}

/**
 * Starts the one-time async preload of `public/models/destroyer.glb` in browser environments.
 * No-ops safely in headless Node/Vitest environments where `window` is undefined.
 */
export function preloadDestroyerGlb(): Promise<THREE.Group | null> {
  if (cachedTemplate) {
    return Promise.resolve(cachedTemplate);
  }
  if (loadPromise) {
    return loadPromise;
  }
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const loader = new GLTFLoader();
  const url = resolvePublicModelUrl(DESTROYER_GLB_FILENAME);

  loadPromise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        cachedTemplate = normalizeDestroyerScene(gltf.scene);
        resolve(cachedTemplate);
      },
      undefined,
      (err) => {
        console.warn(`[StarConquest] Failed to load ${url}; keeping procedural Destroyer fallback.`, err);
        resolve(null);
      },
    );
  });

  return loadPromise;
}

/**
 * Replaces `targetRoot`'s children with the normalized `destroyer.glb` model.
 * - If already loaded, swaps synchronously right now.
 * - If still loading in the browser, swaps automatically as soon as the GLB resolves.
 * - Returns `true` if the GLB was attached synchronously.
 */
export function attachDestroyerGlbModel(
  targetRoot: THREE.Group,
  options: DestroyerGlbAttachOptions,
): boolean {
  if (cachedTemplate) {
    targetRoot.clear();
    targetRoot.add(cloneNormalizedTemplate(cachedTemplate, options));
    targetRoot.userData.turretPivots = {
      heavyTurretPivots: [],
      pdTurretPivots: [],
    };
    targetRoot.userData.isGlbModel = true;
    return true;
  }

  void preloadDestroyerGlb().then((template) => {
    if (!template) {
      return;
    }
    let wasGhosted = false;
    targetRoot.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        !Array.isArray(obj.material) &&
        obj.material.transparent &&
        obj.material.depthWrite === false
      ) {
        wasGhosted = true;
      }
    });
    const instance = cloneNormalizedTemplate(template, options);
    if (wasGhosted && !options.wireframe) {
      applyGhostIntelMaterial(instance);
    }
    targetRoot.clear();
    targetRoot.add(instance);
    targetRoot.userData.turretPivots = {
      heavyTurretPivots: [],
      pdTurretPivots: [],
    };
    targetRoot.userData.isGlbModel = true;
  });

  return false;
}
