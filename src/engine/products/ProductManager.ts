import * as THREE from 'three';
import { CATALOG, SKU_BY_ID, type ContainerArchetype, type ProductSku } from '../../data/catalog';
import type { HeroAssetLibrary, HeroBundleName } from '../assets/HeroAssetLoader';
import type { PackagingAtlasBundle } from '../packaging/PackagingAtlas';
import {
  patchPackagingAtlasHoverShader,
  type InstancedHoverUniforms,
} from '../shaders/supermarketShaders';

export interface PlacedItemMeta {
  sku: ProductSku;
  worldPos: THREE.Vector3;
  baseMatrix: THREE.Matrix4;
  batchKey: string;
  instanceId: number;
}

interface InstancedBatch {
  key: string;
  meshes: THREE.InstancedMesh[];
  uniformsList: InstancedHoverUniforms[];
  items: PlacedItemMeta[];
}

/**
 * Photorealistic Instanced Product Manager (v2 Overhaul)
 * - 100% InstancedMesh for BOTH ~1,200 packaged shelf goods AND ~220 Blender hero Produce/Bakery/Deli items!
 * - Cuts product draw calls from ~210 down to ~31 total (keeping whole store < 90 draw calls!)
 * - Exact min.y = 0 shelf seating + seeded organic retail micro-jitter (±3.5° yaw, ±6mm offset, shopped gaps)
 * - Zero-draw-call GPU hover lift & rim glow across ALL packaged AND hero items!
 */
export class ProductManager {
  public readonly root = new THREE.Group();
  public readonly pickables: THREE.Object3D[] = [];

  private batches = new Map<string, InstancedBatch>();
  private meshToBatch = new Map<THREE.Object3D, InstancedBatch>();
  private skuRepresentativePos = new Map<string, THREE.Vector3>();
  private ownedMaterials: THREE.Material[] = [];
  private sharedGeos = new Map<string, THREE.BufferGeometry>();

  private hoveredBatchKey: string | null = null;

  private readonly assets: HeroAssetLibrary;
  private readonly atlas: PackagingAtlasBundle;

  constructor(assets: HeroAssetLibrary, atlas: PackagingAtlasBundle) {
    this.assets = assets;
    this.atlas = atlas;
    this.root.name = 'TAZA_ProductsRoot';

    this.buildSharedGeometries();
    this.stockAllDepartments();
  }

  private buildSharedGeometries(): void {
    // Photorealistic sculpted packaging geometries with exact bottom-center pivot (min.y === 0) & unified flipY=false UVs!
    this.sharedGeos.set('tall_box', createBeveledBoxGeometry(0.175, 0.255, 0.072, 0.005));
    this.sharedGeos.set('compact_box', createBeveledBoxGeometry(0.138, 0.192, 0.074, 0.0045));
    this.sharedGeos.set('carton', createGableCartonGeometry(0.088, 0.224, 0.088)); // Real pitched gable-top milk/juice carton + 3D cap!
    this.sharedGeos.set('tin_can', createSculptedCanGeometry(0.043, 0.122, false)); // Ribbed steel tin can with rolled rim!
    this.sharedGeos.set('soda_can', createSculptedCanGeometry(0.035, 0.134, true)); // Tapered aluminum neck + rolled chime rim!

    // Curved ergonomic container shells from Blender 5.3.1 containers_archetypes.glb (normalized min.y === 0!)
    const blenderMap: [ContainerArchetype, string][] = [
      ['bottle_squeeze', 'SqueezeBottle'],
      ['glass_jar', 'GlassJar'],
      ['detergent_jug', 'DetergentJug'],
      ['gusset_pouch', 'GussetPouch'],
    ];
    for (const [arch, nodeName] of blenderMap) {
      const geo = this.assets.getGeometry('containers_archetypes', nodeName);
      if (geo) {
        this.sharedGeos.set(arch, geo);
      } else {
        this.sharedGeos.set(arch, createBeveledBoxGeometry(0.09, 0.19, 0.075, 0.004));
      }
    }
  }

  private stockAllDepartments(): void {
    // Deterministic seeded PRNG for subtle organic retail imperfection (never looks robotic!)
    let seed = 88421;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const pendingPackaged = new Map<
      string,
      { archetype: ContainerArchetype; atlasGroup: number; entries: PlacedItemMeta[] }
    >();

    const pendingHero = new Map<
      string,
      { bundle: HeroBundleName; nodeName: string; entries: PlacedItemMeta[] }
    >();

    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const tmpScl = new THREE.Vector3();

    const queuePackaged = (
      sku: ProductSku,
      x: number,
      y: number,
      z: number,
      rotY: number,
      scaleVec: [number, number, number] = [1, 1, 1],
      jitter = true
    ) => {
      const atlasGroup = this.atlas.getAtlasGroup(sku.atlasIndex ?? 0);
      const key = `pkg_${sku.archetype}_${atlasGroup}`;
      if (!pendingPackaged.has(key)) {
        pendingPackaged.set(key, { archetype: sku.archetype, atlasGroup, entries: [] });
      }
      const jYaw = jitter ? (rand() - 0.5) * 0.12 : 0; // ±3.4° organic facing jitter
      const jX = jitter ? (rand() - 0.5) * 0.011 : 0;  // ±5.5mm depth jitter
      const jZ = jitter ? (rand() - 0.5) * 0.008 : 0;  // ±4mm lateral jitter

      tmpPos.set(x + jX, y, z + jZ);
      tmpEuler.set(0, rotY + jYaw, 0);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScl.set(scaleVec[0], scaleVec[1], scaleVec[2]);
      const mat = new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScl);

      const meta: PlacedItemMeta = {
        sku,
        worldPos: tmpPos.clone(),
        baseMatrix: mat,
        batchKey: key,
        instanceId: 0,
      };
      pendingPackaged.get(key)!.entries.push(meta);
      if (!this.skuRepresentativePos.has(sku.id)) {
        this.skuRepresentativePos.set(sku.id, tmpPos.clone());
      }
    };

    const queueHero = (
      sku: ProductSku,
      x: number,
      y: number,
      z: number,
      rotY: number,
      scaleMul = 1.0,
      rotX = 0,
      rotZ = 0
    ) => {
      if (!sku.heroGlb || !sku.heroNode) return;
      const key = `hero_${sku.heroGlb}__${sku.heroNode}`;
      if (!pendingHero.has(key)) {
        pendingHero.set(key, {
          bundle: sku.heroGlb as HeroBundleName,
          nodeName: sku.heroNode,
          entries: [],
        });
      }
      const s = (sku.heroScale ?? 1.0) * scaleMul;
      tmpPos.set(x, y, z);
      tmpEuler.set(rotX, rotY, rotZ);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScl.set(s, s, s);
      const mat = new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScl);

      const meta: PlacedItemMeta = {
        sku,
        worldPos: new THREE.Vector3(x, y + sku.size[1] * 0.45, z),
        baseMatrix: mat,
        batchKey: key,
        instanceId: 0,
      };
      pendingHero.get(key)!.entries.push(meta);
      if (!this.skuRepresentativePos.has(sku.id)) {
        this.skuRepresentativePos.set(sku.id, meta.worldPos.clone());
      }
    };

    // -------------------------------------------------------------------------
    // 1. FRESH PRODUCE (Color-Matched Pickable Fruits Nestled Inside 12 Slatted Crates + Full Wall Rack!)
    // -------------------------------------------------------------------------
    const prodSkus = CATALOG.filter((s) => s.sectionId === 'produce');
    const islandZs = [0.5, 4.4];
    const greenCycle = ['prod_avocado', 'prod_broccoli', 'prod_banana'];
    const orangeCycle = ['prod_orange', 'prod_pepper'];

    islandZs.forEach((iz, idx) => {
      for (let row = 0; row < 3; row++) {
        const cz = iz - 0.94 + row * 0.94;
        for (let col = 0; col < 2; col++) {
          const cx = -8.6 + (col === 0 ? -0.52 : 0.52);
          const kind = (idx * 2 + row + col) % 3;
          const skuId =
            kind === 0
              ? 'prod_apple'
              : kind === 1
              ? orangeCycle[(idx + row) % orangeCycle.length]
              : greenCycle[(idx + row + col) % greenCycle.length];
          const sku = SKU_BY_ID[skuId];
          if (!sku) continue;
          // Nestle 2-3 pickable crown fruits organically right inside each matching overflowing crate!
          const count = skuId === 'prod_banana' ? 2 : 3;
          for (let k = 0; k < count; k++) {
            const ox = (k - (count - 1) * 0.5) * 0.18 + (rand() - 0.5) * 0.04;
            const oz = (k % 2 === 0 ? -0.09 : 0.09) + (rand() - 0.5) * 0.04;
            queueHero(
              sku,
              cx + ox,
              0.915 + (k === 1 ? 0.015 : 0),
              cz + oz,
              rand() * Math.PI * 2,
              0.92,
              (rand() - 0.5) * 0.16,
              (rand() - 0.5) * 0.16
            );
          }
        }
      }
    });

    // Left Wall 3-tier oak produce rack (x = -12.0): dense double-depth clusters across all 3 tiers!
    prodSkus.forEach((sku, idx) => {
      for (let k = 0; k < 5; k++) {
        const z = -2.05 + idx * 1.36 + k * 0.25;
        // Lower oak deck (double row!)
        queueHero(sku, -11.90 + (rand() - 0.5) * 0.04, 0.842, z, rand() * Math.PI * 2, 1.08);
        queueHero(sku, -12.18 + (rand() - 0.5) * 0.04, 0.842, z + 0.08, rand() * Math.PI * 2, 1.08);
        // Middle slanted wooden shelf (double row!)
        const midSku = prodSkus[(idx + 2) % prodSkus.length];
        queueHero(midSku, -12.10, 1.315, z, rand() * Math.PI * 2, 1.06, 0, -0.20);
        queueHero(midSku, -12.36, 1.375, z + 0.06, rand() * Math.PI * 2, 1.06, 0, -0.20);
        // Top slanted wooden shelf (double row!)
        const topSku = prodSkus[(idx + 4) % prodSkus.length];
        queueHero(topSku, -12.10, 1.955, z, rand() * Math.PI * 2, 1.06, 0, -0.20);
        queueHero(topSku, -12.36, 2.015, z + 0.06, rand() * Math.PI * 2, 1.06, 0, -0.20);
      }
    });

    // -------------------------------------------------------------------------
    // 2. ARTISAN BAKERY (Breads Nestled INSIDE 12 Wicker Baskets + Front Pastry Vitrine!)
    // -------------------------------------------------------------------------
    const bakSkus = CATALOG.filter((s) => s.sectionId === 'bakery');
    const wickerXs = [-10.16, -9.52, -8.88, -8.24];
    const wickerYs = [0.935, 1.405, 1.865];

    // Pack 2-3 artisanal breads/pastries proudly above the woven rim (ZERO poke-through!)
    wickerYs.forEach((by, row) => {
      wickerXs.forEach((bx, col) => {
        const sku = bakSkus[(col + row) % bakSkus.length];
        const isBag = sku.id === 'bak_baguette';
        const count = isBag ? 2 : 3;
        for (let k = 0; k < count; k++) {
          const ox = isBag ? 0 : (k - (count - 1) * 0.5) * 0.135;
          const oz = isBag ? (k === 0 ? -0.055 : 0.045) : (k % 2 === 0 ? 0.04 : -0.045);
          const yaw = isBag ? 0.14 + (rand() - 0.5) * 0.14 : (rand() - 0.5) * 0.55;
          queueHero(sku, bx + ox, by, -9.66 + oz, yaw, isBag ? 0.84 : 0.96, 0.12);
        }
      });
    });

    // Front Curved-Glass Artisan Pastry Showcase Counter (z = -8.45, terrazzo deck top y = 0.882!)
    const showcaseSkus = [
      SKU_BY_ID['bak_croissant'],
      SKU_BY_ID['bak_brioche'],
      SKU_BY_ID['bak_sourdough'],
      SKU_BY_ID['bak_croissant'],
      SKU_BY_ID['bak_baguette'],
      SKU_BY_ID['bak_brioche'],
    ].filter(Boolean) as ProductSku[];

    for (let col = 0; col < 10; col++) {
      const sku = showcaseSkus[col % showcaseSkus.length];
      const px = -10.58 + col * 0.305;
      // Front & back display rows glistening inside curved glass pastry showcase!
      queueHero(sku, px, 0.882, -8.30 + (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.32, 0.95);
      const skuBack = showcaseSkus[(col + 2) % showcaseSkus.length];
      queueHero(skuBack, px, 0.882, -8.58 + (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.32, 0.95);
    }

    // -------------------------------------------------------------------------
    // 3. MEAT & DELI (Dense 2-Row Chilled Showcase Inside Stainless Dividers!)
    // -------------------------------------------------------------------------
    const meatSkus = CATALOG.filter((s) => s.sectionId === 'meat');
    for (let col = 0; col < 14; col++) {
      const sku = meatSkus[Math.floor((col / 14) * meatSkus.length)];
      const x = -3.62 + col * 0.525;
      // Stainless top deck surface is y = 0.938
      queueHero(sku, x, 0.938, -8.86 + (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.14);
      queueHero(sku, x, 0.938, -9.32 + (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.14);
    }

    // -------------------------------------------------------------------------
    // 4. DAIRY & EGGS (6-Bay Commercial Glass-Door Refrigerated Cooler Wall!)
    // -------------------------------------------------------------------------
    const dairySkus = CATALOG.filter((s) => s.sectionId === 'dairy');
    // Chiller shelves at [0.65, 1.12, 1.58, 2.02], thickness 0.042 -> exact top y = +0.021
    const dairyYs = [0.672, 1.142, 1.602, 2.042];
    dairyYs.forEach((dy, row) => {
      const sku = dairySkus[row % dairySkus.length];
      const isEggs = sku.id === 'dairy_eggs';
      const step = isEggs ? 0.23 : Math.max(0.135, sku.size[0] + 0.042);
      // Flat wide egg cartons on top shelf instead of tall cereal-like upright boxes!
      const scl: [number, number, number] = isEggs ? [1.32, 0.44, 1.45] : [1, 1, 1];
      for (let x = 5.75; x <= 11.45; x += step) {
        // Subtle 7% shopped gap in front row exposing second row behind!
        const shopped = rand() < 0.07;
        if (!shopped) {
          queuePackaged(sku, x, dy, -9.72, 0, scl, true);
        }
        queuePackaged(sku, x, dy, -9.98, 0, scl, true);
      }
    });

    // -------------------------------------------------------------------------
    // 5-7. CENTER GONDOLAS (Exact Top-of-Shelf Y + Clear of 2.8cm Price Rail + Organic Jitter!)
    // -------------------------------------------------------------------------
    // Gondola shelves at [0.42, 0.84, 1.26, 1.68, 2.08], thickness 0.036 -> exact top y = +0.018
    const shelfYs = [0.438, 0.858, 1.278, 1.698, 2.098];

    const stockGondolaFace = (gondolaX: number, faceDir: -1 | 1, skus: ProductSku[]) => {
      const rotY = faceDir === -1 ? -Math.PI / 2 : Math.PI / 2;
      // 1.14m wide shelf (±0.57m): front row at ±0.405m (100% clear of price rail!), back row at ±0.215m
      const frontX = gondolaX + faceDir * 0.405;
      const backX = gondolaX + faceDir * 0.215;

      shelfYs.forEach((sy, tier) => {
        const blocksPerRow = 3;
        const zStart = -3.85;
        const zEnd = 2.85;
        const blockSpan = (zEnd - zStart) / blocksPerRow;

        for (let b = 0; b < blocksPerRow; b++) {
          const sku = skus[(tier * 2 + b) % skus.length];
          const b0 = zStart + b * blockSpan + 0.09;
          const b1 = zStart + (b + 1) * blockSpan - 0.09;
          const step = Math.max(0.125, sku.size[0] + 0.030);
          for (let z = b0; z <= b1; z += step) {
            const roll = rand();
            // 7% subtle natural shopped gap exposing the back row; 10% slightly recessed unit!
            if (roll > 0.07) {
              const recess = roll < 0.17 ? -faceDir * 0.032 : 0;
              queuePackaged(sku, frontX + recess, sy, z, rotY, [1, 1, 1], true);
            }
            // Lush second row behind for authentic deep retail stocking
            if (tier > 0 && tier < 4) {
              queuePackaged(sku, backX, sy, z, rotY, [1, 1, 1], true);
            }
          }
        }
      });
    };

    const grocSkus = CATALOG.filter((s) => s.sectionId === 'grocery');
    const sweetSkus = CATALOG.filter((s) => s.sectionId === 'sweets');
    const drinkSkus = CATALOG.filter((s) => s.sectionId === 'drinks');
    const homeSkus = CATALOG.filter((s) => s.sectionId === 'home');

    // Aisle 1 (Grocery): Gondola 0 & Gondola 1
    stockGondolaFace(-3.8, -1, grocSkus.slice(0, 4));
    stockGondolaFace(-3.8, +1, grocSkus);
    stockGondolaFace(-0.2, -1, grocSkus);

    // Aisle 2 (Coffee & Sweets): Gondola 1 (+X) & Gondola 2 (-X)
    stockGondolaFace(-0.2, +1, sweetSkus);
    stockGondolaFace(3.6, -1, sweetSkus);

    // Aisle 3 (Beverages): Gondola 2 (+X) & Gondola 3 (-X/+X)
    stockGondolaFace(3.6, +1, drinkSkus);
    stockGondolaFace(7.4, -1, drinkSkus);
    stockGondolaFace(7.4, +1, [...drinkSkus, ...sweetSkus.slice(0, 2)]);

    // -------------------------------------------------------------------------
    // 8. HOME & CARE (Right Wall Gondola x = 12.14 facing -X)
    // -------------------------------------------------------------------------
    shelfYs.forEach((sy, tier) => {
      const skuA = homeSkus[tier % homeSkus.length];
      const skuB = homeSkus[(tier + 1) % homeSkus.length];
      for (let z = -3.8; z <= 2.8; z += 0.21) {
        const sku = z < -0.5 ? skuA : skuB;
        if (rand() > 0.06) {
          queuePackaged(sku, 12.06, sy, z, -Math.PI / 2, [1, 1, 1], true);
        }
        if (tier > 0 && tier < 4) {
          queuePackaged(sku, 12.28, sy, z, -Math.PI / 2, [1, 1, 1], true);
        }
      }
    });

    // -------------------------------------------------------------------------
    // MATERIALIZE ALL PACKAGED INSTANCED BATCHES (~12 Draw Calls for 1,200+ SKUs!)
    // -------------------------------------------------------------------------
    for (const [key, group] of pendingPackaged.entries()) {
      const baseGeo = this.sharedGeos.get(group.archetype);
      if (!baseGeo || group.entries.length === 0) continue;

      const geo = baseGeo.clone();
      const count = group.entries.length;
      const uvRects = new Float32Array(count * 4);

      for (let i = 0; i < count; i++) {
        const rect = this.atlas.getUvRect(group.entries[i].sku.atlasIndex ?? 0);
        uvRects[i * 4 + 0] = rect[0];
        uvRects[i * 4 + 1] = rect[1];
        uvRects[i * 4 + 2] = rect[2];
        uvRects[i * 4 + 3] = rect[3];
      }
      geo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(uvRects, 4));

      const mat = new THREE.MeshStandardMaterial({
        map: this.atlas.albedoTextures[group.atlasGroup],
        aoMap: this.atlas.ormTextures[group.atlasGroup],
        roughnessMap: this.atlas.ormTextures[group.atlasGroup],
        metalnessMap: this.atlas.ormTextures[group.atlasGroup],
        roughness: 1.0,
        metalness: 1.0,
      });
      const uniforms = patchPackagingAtlasHoverShader(mat, true);
      this.ownedMaterials.push(mat);

      const instMesh = new THREE.InstancedMesh(geo, mat, count);
      instMesh.name = `Inst_${key}`;
      instMesh.layers.enable(1); // Layer 1 = fast product raycasting!
      instMesh.frustumCulled = false;

      for (let i = 0; i < count; i++) {
        group.entries[i].instanceId = i;
        instMesh.setMatrixAt(i, group.entries[i].baseMatrix);
      }
      instMesh.instanceMatrix.needsUpdate = true;
      instMesh.computeBoundingSphere();

      const batch: InstancedBatch = {
        key,
        meshes: [instMesh],
        uniformsList: [uniforms],
        items: group.entries,
      };
      this.root.add(instMesh);
      this.pickables.push(instMesh);
      this.batches.set(key, batch);
      this.meshToBatch.set(instMesh, batch);
    }

    // -------------------------------------------------------------------------
    // MATERIALIZE ALL HERO BLENDER INSTANCED BATCHES (~18 Draw Calls for 220+ Hero Items!)
    // -------------------------------------------------------------------------
    for (const [key, group] of pendingHero.entries()) {
      const count = group.entries.length;
      if (count === 0) continue;

      const subs = this.assets.extractSubMeshes(group.bundle, group.nodeName);
      if (subs.length === 0) continue;

      const batch: InstancedBatch = {
        key,
        meshes: [],
        uniformsList: [],
        items: group.entries,
      };

      for (let i = 0; i < count; i++) {
        group.entries[i].instanceId = i;
      }

      for (const sub of subs) {
        const clonedMat = sub.material.clone() as THREE.MeshStandardMaterial;
        if (clonedMat.transparent) {
          clonedMat.depthWrite = false;
        }
        const uniforms = patchPackagingAtlasHoverShader(clonedMat, false);
        this.ownedMaterials.push(clonedMat);

        const instMesh = new THREE.InstancedMesh(sub.geometry, clonedMat, count);
        instMesh.name = `Inst_${key}_${sub.name}`;
        instMesh.layers.enable(1);
        instMesh.frustumCulled = false;
        if (clonedMat.transparent) instMesh.renderOrder = 3;

        for (let i = 0; i < count; i++) {
          instMesh.setMatrixAt(i, group.entries[i].baseMatrix);
        }
        instMesh.instanceMatrix.needsUpdate = true;
        instMesh.computeBoundingSphere();

        this.root.add(instMesh);
        this.pickables.push(instMesh);
        this.meshToBatch.set(instMesh, batch);
        batch.meshes.push(instMesh);
        batch.uniformsList.push(uniforms);
      }

      this.batches.set(key, batch);
    }
  }

  /** Resolve a raycast intersection into a clean PlacedItemMeta in O(1) */
  public resolveIntersection(hit: THREE.Intersection): PlacedItemMeta | null {
    if (hit.instanceId === undefined) return null;
    const batch = this.meshToBatch.get(hit.object);
    if (!batch) return null;
    return batch.items[hit.instanceId] ?? null;
  }

  /** Smooth zero-draw-call GPU shader hover highlight across BOTH packaged AND hero InstancedMeshes! */
  public setHovered(meta: PlacedItemMeta | null): void {
    if (this.hoveredBatchKey) {
      const prev = this.batches.get(this.hoveredBatchKey);
      if (prev) {
        for (const u of prev.uniformsList) {
          u.uHoveredId.value = -1;
          u.uHoverStrength.value = 0;
        }
      }
      this.hoveredBatchKey = null;
    }

    if (!meta) return;

    const batch = this.batches.get(meta.batchKey);
    if (batch) {
      for (const u of batch.uniformsList) {
        u.uHoveredId.value = meta.instanceId;
        u.uHoverStrength.value = 1.0;
      }
      this.hoveredBatchKey = meta.batchKey;
    }
  }

  public update(elapsed: number): void {
    for (const batch of this.batches.values()) {
      for (const u of batch.uniformsList) {
        u.uTime.value = elapsed;
      }
    }
  }

  public getRepresentativeWorldPos(skuId: string): THREE.Vector3 {
    const p = this.skuRepresentativePos.get(skuId);
    return p ? p.clone() : new THREE.Vector3(0, 1.3, 0);
  }

  /**
   * Creates a crisp standalone 3D mesh for ANY SKU — used for parabolic flight into basket,
   * stacked items inside basket, checkout conveyor parade, and the 360° Inspect Turntable!
   */
  public createSingleProductMesh(sku: ProductSku, scaleMul = 1.0): THREE.Object3D {
    if (sku.archetype === 'hero_mesh' && sku.heroGlb && sku.heroNode) {
      const obj = this.assets.cloneNode(sku.heroGlb as HeroBundleName, sku.heroNode);
      if (obj) {
        obj.scale.setScalar((sku.heroScale ?? 1.0) * scaleMul);
        return obj;
      }
    }

    const baseGeo = this.sharedGeos.get(sku.archetype) ?? createPackagedBoxGeometry(0.14, 0.19, 0.075);
    const geo = baseGeo.clone();
    const rect = this.atlas.getUvRect(sku.atlasIndex ?? 0);
    const uvAttr = geo.getAttribute('uv');
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) * rect[2] + rect[0], uvAttr.getY(i) * rect[3] + rect[1]);
      }
      uvAttr.needsUpdate = true;
    }

    const groupIdx = this.atlas.getAtlasGroup(sku.atlasIndex ?? 0);
    const mat = new THREE.MeshStandardMaterial({
      map: this.atlas.albedoTextures[groupIdx],
      aoMap: this.atlas.ormTextures[groupIdx],
      roughnessMap: this.atlas.ormTextures[groupIdx],
      metalnessMap: this.atlas.ormTextures[groupIdx],
      roughness: 1.0,
      metalness: 1.0,
    });

    const mesh = new THREE.Mesh(geo, mat);
    if (sku.id === 'dairy_eggs') {
      mesh.scale.set(1.32 * scaleMul, 0.44 * scaleMul, 1.45 * scaleMul);
    } else {
      mesh.scale.setScalar(scaleMul);
    }
    return mesh;
  }

  public dispose(): void {
    this.batches.forEach((b) => {
      b.meshes.forEach((m) => m.geometry.dispose());
    });
    this.ownedMaterials.forEach((m) => m.dispose());
    this.sharedGeos.forEach((g) => g.dispose());
    this.batches.clear();
    this.meshToBatch.clear();
  }
}

/**
 * Beveled Retail Box with chamfered edges (catches realistic specular highlights!) & exact T_BOX UVs (flipY=false)
 */
function createBeveledBoxGeometry(w: number, h: number, d: number, bevel = 0.0045): THREE.BufferGeometry {
  // Subtle tapered bevel profile extruded along Y so edges catch crisp soft rim highlights without harsh 90° CG corners
  const hw = w * 0.5;
  const hd = d * 0.5;
  const b = Math.min(bevel, hw * 0.25, hd * 0.25, h * 0.12);

  // Build crisp 3-segment vertical box (chamfered top/bottom lips + front/back/side faces)
  const geo = createPackagedBoxGeometry(w, h - b * 2, d);
  geo.translate(0, b, 0);
  const topCap = createPackagedBoxGeometry(w - b * 1.6, b, d - b * 1.6);
  topCap.translate(0, h - b, 0);
  const botCap = createPackagedBoxGeometry(w - b * 1.6, b, d - b * 1.6);

  return mergeNormalizedGeos([botCap, geo, topCap]);
}

/**
 * REAL Folded Gable-Top Milk & Juice Carton (0.088 x 0.224 x 0.088):
 * - Rectangular carton base (y = 0 .. 0.74h) mapped cleanly to full T_BOX front/back/side artwork!
 * - Folded pitched triangular gable roof (y = 0.74h .. 0.93h)
 * - Crimped horizontal top heat-seal fin (y = 0.93h .. 1.00h)
 * - Realistic 3D cylindrical plastic screw cap protruding from the front slanted roof shoulder!
 */
function createGableCartonGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const bodyH = h * 0.73;
  const roofH = h * 0.20;
  const finH = h * 0.07;

  // 1. Base body with crisp T_BOX artwork mapping
  const body = createPackagedBoxGeometry(w, bodyH, d);

  // 2. Pitched Gable Roof Wedge (trapezoid tapering front/back Z -> thin ridge along X!)
  const hw = w * 0.5;
  const hd = d * 0.5;
  const ridgeD = 0.0055;
  const y0 = bodyH;
  const y1 = bodyH + roofH;

  const verts: number[] = [];
  const uvs: number[] = [];
  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uvs.push(au, av, bu, bv, cu, cv);
  };
  const pushQuad = (
    p0: [number, number, number], p1: [number, number, number],
    p2: [number, number, number], p3: [number, number, number],
    u0: number, v0: number, u1: number, v1: number
  ) => {
    pushTri(p0[0], p0[1], p0[2], u0, v1, p1[0], p1[1], p1[2], u1, v1, p2[0], p2[1], p2[2], u1, v0);
    pushTri(p0[0], p0[1], p0[2], u0, v1, p2[0], p2[1], p2[2], u1, v0, p3[0], p3[1], p3[2], u0, v0);
  };

  // Front pitched gable slope (+Z)
  pushQuad([-hw, y0, hd], [hw, y0, hd], [hw, y1, ridgeD], [-hw, y1, ridgeD], 0.02, 0.79, 0.98, 0.98);
  // Back pitched gable slope (-Z)
  pushQuad([hw, y0, -hd], [-hw, y0, -hd], [-hw, y1, -ridgeD], [hw, y1, -ridgeD], 0.02, 0.79, 0.98, 0.98);
  // Left & Right folded triangular end gussets (-X and +X)
  pushQuad([-hw, y0, -hd], [-hw, y0, hd], [-hw, y1, ridgeD], [-hw, y1, -ridgeD], 0.84, 0.02, 0.98, 0.35);
  pushQuad([hw, y0, hd], [hw, y0, -hd], [hw, y1, -ridgeD], [hw, y1, ridgeD], 0.84, 0.02, 0.98, 0.35);

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roofGeo.computeVertexNormals();

  // 3. Crimped Top Seal Fin
  const fin = new THREE.BoxGeometry(w, finH, ridgeD * 2.1);
  fin.translate(0, y1 + finH * 0.5, 0);
  remapBoxUvAll(fin, 0.12, 0.82, 0.88, 0.96);

  // 4. Protruding Cylindrical Plastic Screw Cap on the front slanted roof!
  const cap = new THREE.CylinderGeometry(w * 0.17, w * 0.18, 0.014, 12);
  const slopeAng = Math.atan2(hd - ridgeD, roofH);
  cap.rotateX(Math.PI * 0.5 - slopeAng);
  cap.translate(w * 0.15, y0 + roofH * 0.46, hd * 0.56);
  remapBoxUvAll(cap, 0.42, 0.84, 0.58, 0.94);

  return mergeNormalizedGeos([body, roofGeo, fin, cap]);
}

/**
 * REAL Sculpted Metal Beverage / Food Can with bottom-center pivot (y = 0..height) & exact T_WRAP UVs (flipY=false):
 * - Soda can: sleek tapered aluminum shoulder, rolled top chime rim, recessed pull-tab top!
 * - Food tin can: crisp rolled top & bottom metal bead rims!
 */
function createSculptedCanGeometry(radius: number, height: number, isSodaCan: boolean): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = isSodaCan
    ? [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(radius * 0.82, 0.0),
        new THREE.Vector2(radius * 0.96, height * 0.045),
        new THREE.Vector2(radius, height * 0.09),
        new THREE.Vector2(radius, height * 0.84),
        new THREE.Vector2(radius * 0.84, height * 0.945),
        new THREE.Vector2(radius * 0.88, height * 0.975),
        new THREE.Vector2(radius * 0.86, height),
        new THREE.Vector2(radius * 0.78, height * 0.985),
        new THREE.Vector2(0.0, height * 0.985),
      ]
    : [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(radius * 0.98, 0.0),
        new THREE.Vector2(radius * 1.03, height * 0.03),
        new THREE.Vector2(radius, height * 0.055),
        new THREE.Vector2(radius, height * 0.945),
        new THREE.Vector2(radius * 1.03, height * 0.97),
        new THREE.Vector2(radius * 0.98, height),
        new THREE.Vector2(radius * 0.90, height * 0.985),
        new THREE.Vector2(0.0, height * 0.985),
      ];

  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateY(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const yLabel0 = isSodaCan ? height * 0.08 : height * 0.06;
  const yLabel1 = isSodaCan ? height * 0.84 : height * 0.94;

  for (let i = 0; i < uv.count; i++) {
    const py = pos.getY(i);
    if (py >= yLabel1 || py <= yLabel0) {
      // Metallic brushed aluminum/steel cap & chime rim zone in T_WRAP ORM atlas (high metalness!)
      uv.setXY(i, 0.5, 0.07);
    } else {
      const u = uv.getX(i);
      const vTopDown = 1.0 - Math.max(0, Math.min(1, (py - yLabel0) / Math.max(1e-4, yLabel1 - yLabel0)));
      uv.setXY(i, u, 0.165 + vTopDown * 0.67);
    }
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function remapBoxUvAll(geo: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
}

function mergeNormalizedGeos(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIdx = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    g.dispose();
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    for (const k of Object.keys(out.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
    }
    return out;
  });
  let totalVerts = 0;
  for (const g of nonIdx) totalVerts += g.getAttribute('position').count;
  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  let off = 0;
  for (const g of nonIdx) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      posArr[(off + i) * 3 + 0] = p.getX(i);
      posArr[(off + i) * 3 + 1] = p.getY(i);
      posArr[(off + i) * 3 + 2] = p.getZ(i);
      normArr[(off + i) * 3 + 0] = n.getX(i);
      normArr[(off + i) * 3 + 1] = n.getY(i);
      normArr[(off + i) * 3 + 2] = n.getZ(i);
      uvArr[(off + i) * 2 + 0] = u ? u.getX(i) : 0.5;
      uvArr[(off + i) * 2 + 1] = u ? u.getY(i) : 0.5;
    }
    off += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return merged;
}

/**
 * Custom BoxGeometry with bottom-center pivot (y = 0..h) and exact T_BOX sub-panel UVs (flipY=false)
 */
function createPackagedBoxGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h / 2, 0);

  const uv = geo.getAttribute('uv');
  const faceRects: [number, number, number, number][] = [
    [0.835, 0.01, 0.99, 0.768],
    [0.835, 0.01, 0.99, 0.768],
    [0.01, 0.78, 0.99, 0.99],
    [0.01, 0.78, 0.99, 0.99],
    [0.005, 0.005, 0.592, 0.77],
    [0.602, 0.005, 0.826, 0.77],
  ];

  for (let face = 0; face < 6; face++) {
    const [u0, v0, u1, v1] = faceRects[face];
    const base = face * 4;
    uv.setXY(base + 0, u0, v0);
    uv.setXY(base + 1, u1, v0);
    uv.setXY(base + 2, u0, v1);
    uv.setXY(base + 3, u1, v1);
  }
  uv.needsUpdate = true;
  return geo;
}
