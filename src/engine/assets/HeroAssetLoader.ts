import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type HeroBundleName =
  | 'shopping_basket'
  | 'rotisserie_chicken'
  | 'bakery_pack'
  | 'produce_pack'
  | 'meat_trays'
  | 'kraft_bags'
  | 'street_trees'
  | 'containers_archetypes'
  | 'hero_extras'
  | 'street_cars';

const ALL_BUNDLES: HeroBundleName[] = [
  'shopping_basket',
  'rotisserie_chicken',
  'bakery_pack',
  'produce_pack',
  'meat_trays',
  'kraft_bags',
  'street_trees',
  'containers_archetypes',
  'hero_extras',
  'street_cars',
];

/**
 * Loads all 10 Meshopt-compressed GLB hero bundles in parallel (~382 KB total!)
 * with clean node extraction and cloning helpers.
 */
export class HeroAssetLibrary {
  private bundles = new Map<HeroBundleName, GLTF>();

  public async loadAll(onProgress?: (pct: number, label: string) => void): Promise<void> {
    THREE.Cache.enabled = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    let done = 0;
    await Promise.all(
      ALL_BUNDLES.map(async (name) => {
        const url = `/assets/models/${name}.glb`;
        const gltf = await loader.loadAsync(url);
        this.bundles.set(name, gltf);
        done++;
        onProgress?.(Math.round((done / ALL_BUNDLES.length) * 65), `Loaded 3D asset: ${name}.glb`);
      })
    );
  }

  public cloneBundleScene(name: HeroBundleName): THREE.Group {
    const gltf = this.bundles.get(name);
    if (!gltf) return new THREE.Group();
    const cloned = gltf.scene.clone(true);
    // Reset root position cleanly
    cloned.position.set(0, 0, 0);
    return cloned;
  }

  public cloneNode(bundle: HeroBundleName, nodeName: string): THREE.Object3D | null {
    const gltf = this.bundles.get(bundle);
    if (!gltf) return null;
    if (nodeName === '__ALL__') {
      return this.cloneBundleScene(bundle);
    }
    const found = gltf.scene.getObjectByName(nodeName);
    if (!found) return null;
    const cloned = found.clone(true);
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    if (!box.isEmpty()) {
      const cx = (box.min.x + box.max.x) * 0.5;
      const cz = (box.min.z + box.max.z) * 0.5;
      cloned.position.x -= cx;
      cloned.position.y -= box.min.y;
      cloned.position.z -= cz;
    }
    // Wrap inside a clean Group so caller scale/rotation never overwrites GLTF node transforms!
    const wrapper = new THREE.Group();
    wrapper.name = `${nodeName}_Wrap`;
    wrapper.add(cloned);
    return wrapper;
  }

  public getGeometry(bundle: HeroBundleName, nodeName: string): THREE.BufferGeometry | null {
    const subs = this.extractSubMeshes(bundle, nodeName);
    if (subs.length === 0) return null;
    for (let i = 1; i < subs.length; i++) subs[i].geometry.dispose();
    return subs[0].geometry;
  }

  /**
   * Extracts every mesh inside a GLB node (or '__ALL__') with its full world transform baked
   * and normalized to exact bottom-center pivot (center.x = 0, min.y = 0, center.z = 0).
   * Eliminates Meshopt quantization half-height offset drift so nothing EVER sinks or floats!
   */
  public extractSubMeshes(
    bundle: HeroBundleName,
    nodeName: string
  ): { name: string; geometry: THREE.BufferGeometry; material: THREE.Material }[] {
    const gltf = this.bundles.get(bundle);
    if (!gltf) return [];
    const found = nodeName === '__ALL__' ? gltf.scene : gltf.scene.getObjectByName(nodeName);
    if (!found) return [];

    gltf.scene.updateWorldMatrix(true, true);

    const out: { name: string; geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
    const combinedBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();

    found.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const mesh = c as THREE.Mesh;
        const geo = mesh.geometry.clone();
        // CRITICAL: Meshopt decodes quantized POSITION/NORMAL into normalized Int16 attributes ([-1..1]).
        // Promote to Float32 BEFORE applyMatrix4 so multi-meter meshes (e.g. 3.85m trees) never clamp!
        ensureFloat32Attribute(geo, 'position');
        ensureFloat32Attribute(geo, 'normal');
        ensureFloat32Attribute(geo, 'uv');
        geo.applyMatrix4(mesh.matrixWorld);
        geo.computeBoundingBox();
        if (geo.boundingBox) {
          tmpBox.copy(geo.boundingBox);
          combinedBox.union(tmpBox);
        }
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        out.push({ name: mesh.name || nodeName, geometry: geo, material: mat });
      }
    });

    if (out.length > 0 && !combinedBox.isEmpty()) {
      const cx = (combinedBox.min.x + combinedBox.max.x) * 0.5;
      const cz = (combinedBox.min.z + combinedBox.max.z) * 0.5;
      const minY = combinedBox.min.y;
      for (const item of out) {
        item.geometry.translate(-cx, -minY, -cz);
        item.geometry.computeBoundingBox();
        item.geometry.computeBoundingSphere();
      }
    }

    return out;
  }

  public dispose(): void {
    this.bundles.forEach((gltf) => {
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat?.dispose());
        }
      });
    });
    this.bundles.clear();
  }
}

function ensureFloat32Attribute(geo: THREE.BufferGeometry, name: string): void {
  const attr = geo.getAttribute(name);
  if (!attr) return;
  if (!(attr instanceof THREE.BufferAttribute) || !(attr.array instanceof Float32Array) || attr.normalized) {
    const itemSize = attr.itemSize;
    const out = new Float32Array(attr.count * itemSize);
    for (let i = 0; i < attr.count; i++) {
      out[i * itemSize + 0] = attr.getX(i);
      if (itemSize > 1) out[i * itemSize + 1] = attr.getY(i);
      if (itemSize > 2) out[i * itemSize + 2] = attr.getZ(i);
      if (itemSize > 3) out[i * itemSize + 3] = attr.getW(i);
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, itemSize, false));
  }
}
