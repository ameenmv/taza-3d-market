import * as THREE from 'three';
import gsap from 'gsap';
import type { ProductSku } from '../../data/catalog';
import type { HeroAssetLibrary } from '../assets/HeroAssetLoader';
import type { ProductManager } from './ProductManager';
import type { SoundEngine } from '../audio/SoundEngine';

export interface PackedBasketItem {
  id: string;
  sku: ProductSku;
  mesh: THREE.Object3D;
  localPos: THREE.Vector3;
  localQuat: THREE.Quaternion;
  scaleFactor: number;
}

const GRID_X = 8;
const GRID_Z = 5;
const INNER_W = 0.36;
const INNER_D = 0.22;
const CELL_W = INNER_W / GRID_X;
const CELL_D = INNER_D / GRID_Z;

/**
 * Camera-mounted Blender 3D Shopping Basket + Deterministic 8x5 Heightmap 3D Bin-Packing Solver
 * + Live-tracked Parabolic Flight Arcs + Elastic Recoil Impulse + Checkout Detach via scene.attach()!
 */
export class BasketController {
  public readonly basketGroup = new THREE.Group();
  public readonly itemsGroup = new THREE.Group();
  public readonly packedItems: PackedBasketItem[] = [];

  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: THREE.Scene;
  private readonly products: ProductManager;
  private readonly sound: SoundEngine;

  private readonly baseLocalPos = new THREE.Vector3(0.36, -0.34, -0.78);
  private readonly baseLocalRot = new THREE.Euler(0.18, -0.38, 0.04);
  private swayX = 0;
  private swayY = 0;
  private recoilY = 0;
  private recoilRotX = 0;

  private heightGrid: number[][] = [];
  private isEquipped = false;
  private isOnCheckout = false;
  private handleFront: THREE.Object3D | null = null;
  private handleBack: THREE.Object3D | null = null;

  private itemSeq = 0;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    assets: HeroAssetLibrary,
    products: ProductManager,
    sound: SoundEngine
  ) {
    this.scene = scene;
    this.camera = camera;
    this.products = products;
    this.sound = sound;

    this.basketGroup.name = 'TAZA_CameraBasket';
    const basketModel = assets.cloneBundleScene('shopping_basket');
    basketModel.traverse((c) => {
      if (c.name === 'Handle_Front') this.handleFront = c;
      if (c.name === 'Handle_Back') this.handleBack = c;
      if ((c as THREE.Mesh).isMesh) {
        const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (m && m.name && m.name.includes('BasketCrimson')) {
          m.color.setHex(0x741020);
          m.roughness = 0.36;
          m.metalness = 0.08;
        } else if (m) {
          m.color.setHex(0x282320);
          m.roughness = 0.28;
          m.metalness = 0.72;
        }
      }
    });
    this.basketGroup.add(basketModel);

    this.itemsGroup.name = 'BasketPackedItems';
    this.basketGroup.add(this.itemsGroup);

    // Mount cleanly onto camera (scene.add(camera) is enforced by SupermarketEngine!)
    this.basketGroup.position.set(this.baseLocalPos.x, -1.05, this.baseLocalPos.z);
    this.basketGroup.rotation.copy(this.baseLocalRot);
    this.basketGroup.scale.setScalar(0.86);
    this.basketGroup.visible = false;
    this.camera.add(this.basketGroup);

    this.resetGrid();
  }

  private resetGrid(): void {
    this.heightGrid = Array.from({ length: GRID_X }, () => Array(GRID_Z).fill(0.015));
  }

  public setEquipped(visible: boolean, animate = true): void {
    this.isEquipped = visible;
    this.isOnCheckout = false;

    if (this.basketGroup.parent !== this.camera) {
      this.camera.add(this.basketGroup);
    }

    if (!visible) {
      if (animate) {
        gsap.to(this.basketGroup.position, {
          y: -1.05,
          duration: 0.35,
          ease: 'power2.in',
          onComplete: () => {
            if (!this.isEquipped) this.basketGroup.visible = false;
          },
        });
      } else {
        this.basketGroup.visible = false;
      }
      return;
    }

    this.basketGroup.visible = true;
    this.basketGroup.scale.setScalar(0.86);
    if (animate) {
      this.basketGroup.position.set(this.baseLocalPos.x, -0.95, this.baseLocalPos.z);
      this.basketGroup.rotation.set(0.45, this.baseLocalRot.y, this.baseLocalRot.z);
      gsap.to(this.basketGroup.position, {
        x: this.baseLocalPos.x,
        y: this.baseLocalPos.y,
        z: this.baseLocalPos.z,
        duration: 0.62,
        ease: 'back.out(1.35)',
      });
      gsap.to(this.basketGroup.rotation, {
        x: this.baseLocalRot.x,
        y: this.baseLocalRot.y,
        z: this.baseLocalRot.z,
        duration: 0.62,
        ease: 'power2.out',
      });
    } else {
      this.basketGroup.position.copy(this.baseLocalPos);
      this.basketGroup.rotation.copy(this.baseLocalRot);
    }
  }

  /**
   * Deterministic 8x5 3D Heightmap Bin-Packing Solver (Zero Clipping!)
   */
  private allocateSlot(sku: ProductSku, idx: number): { localPos: THREE.Vector3; localQuat: THREE.Quaternion; scaleFactor: number } {
    const [bw, bh, bd] = sku.basketSize;
    const scaleFactor = Math.min(
      0.86,
      bw / Math.max(0.05, sku.size[0]),
      bh / Math.max(0.05, sku.size[1])
    );

    const cw0 = Math.max(1, Math.min(GRID_X, Math.ceil(bw / CELL_W)));
    const cd0 = Math.max(1, Math.min(GRID_Z, Math.ceil(bd / CELL_D)));

    let bestCost = Infinity;
    let bestGx = 0;
    let bestGz = 0;
    let bestRot = 0;
    let bestBaseY = 0.015;
    let bestSpanX = cw0;
    let bestSpanZ = cd0;

    const orientations: [number, number, number][] = [
      [cw0, cd0, 0],
      [cd0, cw0, Math.PI / 2],
    ];

    for (const [spanX, spanZ, rotY] of orientations) {
      if (spanX > GRID_X || spanZ > GRID_Z) continue;
      for (let gx = 0; gx <= GRID_X - spanX; gx++) {
        for (let gz = 0; gz <= GRID_Z - spanZ; gz++) {
          let maxH = 0;
          let minH = Infinity;
          for (let ix = gx; ix < gx + spanX; ix++) {
            for (let iz = gz; iz < gz + spanZ; iz++) {
              const h = this.heightGrid[ix][iz];
              if (h > maxH) maxH = h;
              if (h < minH) minH = h;
            }
          }
          const roughness = maxH - minH;
          // Prefer filling lower cavities first & placing larger items slightly toward back
          const backBias = bh > 0.14 ? gz * 0.04 : (GRID_Z - gz) * 0.02;
          const cost = maxH * 4.2 + roughness * 2.6 + (maxH + bh * 0.45) + backBias;
          if (cost < bestCost) {
            bestCost = cost;
            bestGx = gx;
            bestGz = gz;
            bestRot = rotY;
            bestBaseY = maxH;
            bestSpanX = spanX;
            bestSpanZ = spanZ;
          }
        }
      }
    }

    // Stamp occupied cells on the 8x5 heightmap
    const stampedH = Math.min(0.28, bestBaseY + bh * 0.85);
    for (let ix = bestGx; ix < bestGx + bestSpanX; ix++) {
      for (let iz = bestGz; iz < bestGz + bestSpanZ; iz++) {
        this.heightGrid[ix][iz] = stampedH;
      }
    }

    const cx = -INNER_W * 0.5 + (bestGx + bestSpanX * 0.5) * CELL_W;
    const cz = -INNER_D * 0.5 + (bestGz + bestSpanZ * 0.5) * CELL_D;
    const localPos = new THREE.Vector3(cx, bestBaseY, cz);

    // Deterministic slight organic yaw + realistic rim lean for baguettes
    const jitterYaw = (((idx * 37) % 11) - 5) * 0.02;
    const leanX = sku.packStyle === 'lean' ? 0.22 : 0;
    const leanZ = sku.packStyle === 'lean' ? -0.18 : 0;
    const localQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(leanX, bestRot + jitterYaw, leanZ)
    );

    return { localPos, localQuat, scaleFactor: Math.max(0.58, Math.min(0.92, scaleFactor)) };
  }

  /**
   * Launches a 3D product clone in a silky parabolic arc from its shelf world coordinate
   * directly into its reserved slot inside the moving camera-mounted 3D shopping basket!
   */
  public tossProductIntoBasket(sku: ProductSku, fromWorldPos: THREE.Vector3): void {
    this.sound.playGrabPop();
    const idx = this.itemSeq++;
    const slot = this.allocateSlot(sku, idx);
    const mesh = this.products.createSingleProductMesh(sku, 1.0);

    // Place flying mesh in world space
    mesh.position.copy(fromWorldPos);
    this.scene.add(mesh);

    const startPos = fromWorldPos.clone();
    const startQuat = mesh.quaternion.clone();
    const tmpTargetWorld = new THREE.Vector3();
    const tmpBasketWorldQuat = new THREE.Quaternion();
    const tmpTargetQuat = new THREE.Quaternion();
    const spinQuat = new THREE.Quaternion();
    const spinAxis = new THREE.Vector3(0.25, 1, 0.15).normalize();

    const record: PackedBasketItem = {
      id: `${sku.id}_${idx}`,
      sku,
      mesh,
      localPos: slot.localPos,
      localQuat: slot.localQuat,
      scaleFactor: slot.scaleFactor,
    };
    this.packedItems.push(record);

    const anim = { u: 0 };
    gsap.to(anim, {
      u: 1,
      duration: 0.54,
      ease: 'power1.inOut',
      onUpdate: () => {
        const u = anim.u;
        // Recompute live basket target every tick so walking/parallax NEVER misses!
        this.itemsGroup.updateWorldMatrix(true, false);
        tmpTargetWorld.copy(slot.localPos).applyMatrix4(this.itemsGroup.matrixWorld);

        const dist = startPos.distanceTo(tmpTargetWorld);
        const arcH = THREE.MathUtils.clamp(dist * 0.28, 0.34, 0.82);

        mesh.position.lerpVectors(startPos, tmpTargetWorld, u);
        mesh.position.y += 4 * u * (1 - u) * arcH;

        // Smooth scale morph to basket-fit size
        const sc = THREE.MathUtils.lerp(1.0, slot.scaleFactor, u);
        mesh.scale.setScalar((sku.heroScale ?? 1.0) * sc);

        // Mid-air celebratory spin resolving into final packed orientation
        this.itemsGroup.getWorldQuaternion(tmpBasketWorldQuat);
        tmpTargetQuat.copy(tmpBasketWorldQuat).multiply(slot.localQuat);
        if (u < 0.72) {
          spinQuat.setFromAxisAngle(spinAxis, u * Math.PI * 2.2);
          mesh.quaternion.copy(startQuat).multiply(spinQuat);
        } else {
          mesh.quaternion.slerp(tmpTargetQuat, (u - 0.72) / 0.28);
        }
      },
      onComplete: () => {
        // Reparent cleanly inside basketGroup!
        this.itemsGroup.add(mesh);
        mesh.position.copy(slot.localPos);
        mesh.quaternion.copy(slot.localQuat);
        mesh.scale.setScalar((sku.heroScale ?? 1.0) * slot.scaleFactor);

        // Elastic basket recoil impulse + hollow plastic thud!
        this.triggerBasketRecoil();
        this.sound.playBasketThud(false);

        // Tactile squash-stretch on landed item
        const baseS = (sku.heroScale ?? 1.0) * slot.scaleFactor;
        mesh.scale.set(baseS * 1.12, baseS * 0.84, baseS * 1.12);
        gsap.to(mesh.scale, {
          x: baseS,
          y: baseS,
          z: baseS,
          duration: 0.28,
          ease: 'elastic.out(1.1, 0.45)',
        });
      },
    });
  }

  private triggerBasketRecoil(): void {
    const proxy = { ry: this.recoilY, rx: this.recoilRotX };
    gsap.killTweensOf(proxy);
    gsap.to(proxy, {
      ry: -0.042,
      rx: 0.08,
      duration: 0.065,
      ease: 'power2.out',
      onUpdate: () => {
        this.recoilY = proxy.ry;
        this.recoilRotX = proxy.rx;
      },
      onComplete: () => {
        gsap.to(proxy, {
          ry: 0,
          rx: 0,
          duration: 0.44,
          ease: 'elastic.out(1.15, 0.42)',
          onUpdate: () => {
            this.recoilY = proxy.ry;
            this.recoilRotX = proxy.rx;
          },
        });
      },
    });
  }

  /** Remove one instance of skuId from the 3D basket and reflow remaining items via heightmap */
  public removeOneItem(skuId: string): void {
    const idx = this.packedItems.findIndex((p) => p.sku.id === skuId);
    if (idx === -1) return;
    const [removed] = this.packedItems.splice(idx, 1);
    gsap.killTweensOf(removed.mesh.position);
    gsap.killTweensOf(removed.mesh.scale);
    gsap.to(removed.mesh.scale, {
      x: 0.001,
      y: 0.001,
      z: 0.001,
      duration: 0.2,
      ease: 'power2.in',
      onComplete: () => {
        removed.mesh.removeFromParent();
      },
    });

    // Recompute clean 8x5 heightmap and smoothly settle remaining items
    this.resetGrid();
    this.packedItems.forEach((item, i) => {
      const slot = this.allocateSlot(item.sku, i);
      item.localPos.copy(slot.localPos);
      item.localQuat.copy(slot.localQuat);
      gsap.to(item.mesh.position, {
        x: slot.localPos.x,
        y: slot.localPos.y,
        z: slot.localPos.z,
        duration: 0.3,
        ease: 'bounce.out',
      });
    });
  }

  /** Detach basket smoothly from camera into world space onto the checkout loading deck! */
  public placeOnCheckoutDeck(targetWorldPos: [number, number, number]): Promise<void> {
    this.isOnCheckout = true;
    this.basketGroup.visible = true;

    // Seamless detach with zero visual jump
    this.scene.attach(this.basketGroup);

    // Fold handles outward cleanly when resting on counter
    if (this.handleFront) gsap.to(this.handleFront.rotation, { x: -1.42, duration: 0.45 });
    if (this.handleBack) gsap.to(this.handleBack.rotation, { x: 1.42, duration: 0.45 });

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          this.sound.playBasketThud(true);
          resolve();
        },
      });
      tl.to(
        this.basketGroup.position,
        {
          x: targetWorldPos[0],
          y: targetWorldPos[1],
          z: targetWorldPos[2],
          duration: 0.72,
          ease: 'power2.out',
        },
        0
      )
        .to(
          this.basketGroup.rotation,
          {
            x: 0,
            y: Math.PI / 2,
            z: 0,
            duration: 0.72,
            ease: 'power2.out',
          },
          0
        )
        .to(
          this.basketGroup.scale,
          {
            x: 1.0,
            y: 1.0,
            z: 1.0,
            duration: 0.65,
            ease: 'power2.out',
          },
          0
        );
    });
  }

  public clearAllItems(): void {
    for (const item of this.packedItems) {
      gsap.killTweensOf(item.mesh.position);
      gsap.killTweensOf(item.mesh.scale);
      item.mesh.removeFromParent();
    }
    this.packedItems.length = 0;
    this.resetGrid();
  }

  public update(dt: number, pointerNx: number, pointerNy: number, walkBob = 0): void {
    if (!this.isEquipped || this.isOnCheckout || !this.basketGroup.visible) return;

    // Responsive lower-right position on desktop vs lower-center on narrow mobile
    const isNarrow = window.innerWidth < 680;
    const targetX = isNarrow ? 0.0 : this.baseLocalPos.x;
    const targetY = isNarrow ? -0.42 : this.baseLocalPos.y;

    this.swayX = THREE.MathUtils.damp(this.swayX, -pointerNx * 0.032, 6, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, pointerNy * 0.022 + walkBob, 6, dt);

    this.basketGroup.position.x = targetX + this.swayX;
    this.basketGroup.position.y = targetY + this.swayY + this.recoilY;
    this.basketGroup.rotation.x = this.baseLocalRot.x + this.recoilRotX;
  }

  public dispose(): void {
    this.clearAllItems();
    this.basketGroup.removeFromParent();
  }
}
