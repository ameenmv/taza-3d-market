import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHECKOUT_CONFIG, PROMO_BANNERS, STORE } from '../../data/blueprint';
import type { Language } from '../../store/useMarketStore';
import type { HeroAssetLibrary, HeroBundleName } from '../assets/HeroAssetLoader';
import { LightingRig } from '../lighting/LightingRig';
import type { BilingualCanvasRegistry } from '../packaging/CanvasRegistry';
import {
  createBarcodeLaserRig,
  createConveyorBeltMaterial,
  createFresnelGlassMaterial,
  type ConveyorBeltUniforms,
  type LaserScannerRig,
} from '../shaders/supermarketShaders';
import type { PlanarFloorReflector } from './PlanarFloorReflector';

export interface PosDisplayState {
  lang: Language;
  items: { name: string; price: number }[];
  total: number;
  status: 'ready' | 'scanning' | 'done';
}

export interface StoreHandles {
  root: THREE.Group;
  roofGroup: THREE.Group;
  floorMesh: THREE.Mesh;
  stagePlane: THREE.Mesh;
  slidingDoors: {
    left: THREE.Group;
    right: THREE.Group;
    sensorMat: THREE.MeshStandardMaterial;
  };
  conveyorUniforms: ConveyorBeltUniforms;
  laserRig: LaserScannerRig;
  kraftBags: THREE.Object3D[];
  updatePosDisplay: (state: PosDisplayState) => void;
  emissiveSignMaterials: THREE.MeshStandardMaterial[];
  /** Meshes used to synthesize the Live CAD Blueprint overlay */
  blueprintTargets: THREE.Mesh[];
  dispose: () => void;
}

/**
 * High-performance static geometry batcher: merges hundreds of architectural boxes, cylinders,
 * mullions, shelves, rails, and LED strips by material into ~22 total draw calls!
 */
class StaticBatcher {
  private buckets = new Map<string, THREE.BufferGeometry[]>();
  private materials = new Map<string, THREE.Material>();
  private castMap = new Map<string, boolean>();
  private recvMap = new Map<string, boolean>();
  private renderOrderMap = new Map<string, number>();

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);

  public registerMaterial(
    key: string,
    mat: THREE.Material,
    opts: { castShadow?: boolean; receiveShadow?: boolean; renderOrder?: number } = {}
  ): void {
    this.materials.set(key, mat);
    this.castMap.set(key, opts.castShadow ?? false);
    this.recvMap.set(key, opts.receiveShadow ?? false);
    if (opts.renderOrder !== undefined) this.renderOrderMap.set(key, opts.renderOrder);
  }

  private pushGeo(key: string, srcGeo: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
    srcGeo.dispose();

    // Ensure identical attribute signature (position, normal, uv) so mergeGeometries never fails
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        g.deleteAttribute(attr);
      }
    }

    g.applyMatrix4(matrix);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push(g);
  }

  public addBox(
    key: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    uvRect?: [number, number, number, number]
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (uvRect) remapUvRect(geo, uvRect);
    this.tmpPos.set(x, y, z);
    this.tmpEuler.set(rx, ry, rz);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.pushGeo(key, geo, this.tmpMat);
  }

  public addCylinder(
    key: string,
    rt: number,
    rb: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ): void {
    const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
    this.tmpPos.set(x, y, z);
    this.tmpEuler.set(rx, ry, rz);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.pushGeo(key, geo, this.tmpMat);
  }

  public addPlane(
    key: string,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    uvRect?: [number, number, number, number]
  ): void {
    const geo = new THREE.PlaneGeometry(w, h);
    if (uvRect) remapUvRect(geo, uvRect);
    this.tmpPos.set(x, y, z);
    this.tmpEuler.set(rx, ry, rz);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.pushGeo(key, geo, this.tmpMat);
  }

  public buildInto(parent: THREE.Group, disposables: { dispose: () => void }[], prefix: string): void {
    // Group buckets that share the exact same Material instance into 1 single draw call!
    const byMat = new Map<
      THREE.Material,
      { key: string; geos: THREE.BufferGeometry[]; cast: boolean; recv: boolean; ro?: number }
    >();

    for (const [key, geos] of this.buckets.entries()) {
      if (geos.length === 0) continue;
      const mat = this.materials.get(key);
      if (!mat) {
        geos.forEach((g) => g.dispose());
        continue;
      }
      let entry = byMat.get(mat);
      if (!entry) {
        entry = {
          key,
          geos: [],
          cast: this.castMap.get(key) ?? false,
          recv: this.recvMap.get(key) ?? false,
          ro: this.renderOrderMap.get(key),
        };
        byMat.set(mat, entry);
      }
      entry.geos.push(...geos);
      entry.cast = entry.cast || (this.castMap.get(key) ?? false);
      entry.recv = entry.recv || (this.recvMap.get(key) ?? false);
    }

    for (const [mat, entry] of byMat.entries()) {
      const merged = mergeGeometries(entry.geos, false);
      entry.geos.forEach((g) => g.dispose());
      if (!merged) continue;

      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${prefix}_${entry.key}`;
      mesh.castShadow = entry.cast;
      mesh.receiveShadow = entry.recv;
      if (entry.ro !== undefined) mesh.renderOrder = entry.ro;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
      disposables.push(merged);
    }
    this.buckets.clear();
  }
}

function remapUvRect(geo: THREE.BufferGeometry, rect: [number, number, number, number]): void {
  const [u0, v0, u1, v1] = rect;
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
}

/**
 * Photorealistic Architectural Store Builder (v2 Overhaul)
 * - Slashes architectural draw calls from ~220+ down to ~28 via StaticBatcher + InstancedMesh + Bilingual Atlases
 * - Polished Venetian terrazzo floor with normal/roughness maps + baked CubeCamera reflections
 * - Dense retail architecture across ALL 8 departments (stone bakery ovens, wicker baskets, 12 slatted produce crates,
 *   subway tiles + track spotlights, 6-bay glass dairy coolers, under-shelf LEDs, contact AO strips, 2.8cm price rails)
 */
export function buildStoreWorld(
  assets: HeroAssetLibrary,
  registry: BilingualCanvasRegistry,
  maxAnisotropy: number,
  planarReflector?: PlanarFloorReflector
): StoreHandles {
  const root = new THREE.Group();
  root.name = 'TAZA_StoreWorld';

  const emissiveSignMaterials: THREE.MeshStandardMaterial[] = [];
  const disposables: { dispose: () => void }[] = [];
  const blueprintGeos: THREE.BufferGeometry[] = [];

  const trackBpBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    blueprintGeos.push(g);
  };

  const trackEmissive = (mat: THREE.MeshStandardMaterial) => {
    mat.userData.baseEmissive = mat.emissiveIntensity;
    emissiveSignMaterials.push(mat);
    return mat;
  };

  // =========================================================================
  // LUXURY MILANESE / EREWHON ARCHITECTURAL PBR MATERIALS
  // =========================================================================
  // Deep Heritage Bordeaux accent (kills toy-red plastic look!)
  const matCrimson = new THREE.MeshStandardMaterial({
    color: 0x8a1022,
    roughness: 0.34,
    metalness: 0.16,
  });
  // Warm limestone-ivory architectural plaster walls
  const matWallInner = new THREE.MeshStandardMaterial({
    color: 0xebe6dd,
    roughness: 0.84,
    metalness: 0.02,
  });
  const matWallOuter = new THREE.MeshStandardMaterial({
    color: 0xd9d4cb,
    roughness: 0.78,
    metalness: 0.05,
  });
  // Brushed dark architectural bronze steel (frames, mullions, uprights, crowns)
  const matDarkFrame = new THREE.MeshStandardMaterial({
    color: 0x231f1c,
    roughness: 0.28,
    metalness: 0.80,
  });
  const matCharcoalMatte = new THREE.MeshStandardMaterial({
    color: 0x22201f,
    roughness: 0.64,
    metalness: 0.22,
  });
  const matBasalt = new THREE.MeshStandardMaterial({
    color: 0x282624,
    roughness: 0.74,
    metalness: 0.10,
  });
  // Warm brushed champagne-brass inlay trim!
  const matBrass = new THREE.MeshStandardMaterial({
    color: 0xc8a45c,
    roughness: 0.22,
    metalness: 0.88,
  });
  const matStainless = new THREE.MeshStandardMaterial({
    color: 0xd8dde3,
    roughness: 0.20,
    metalness: 0.90,
  });
  // Warm satin alabaster steel shelves (slightly warm off-white for Erewhon feel)
  const matShelfWhite = new THREE.MeshStandardMaterial({
    color: 0xebe8e2,
    roughness: 0.42,
    metalness: 0.12,
  });
  const matShelfShadow = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.65,
    metalness: 0.15,
  });

  // Fluted Vertical Smoked Oak Wood (endcap portals, checkout fronts, dairy apron!)
  const flutedOakTex = createFlutedOakTextures(maxAnisotropy);
  const matFlutedOak = new THREE.MeshStandardMaterial({
    map: flutedOakTex.map,
    bumpMap: flutedOakTex.bumpMap,
    bumpScale: 0.018,
    roughness: 0.48,
    metalness: 0.04,
  });

  // Honed Dark Pietra-Grey / Charcoal Travertine Countertop Stone!
  const counterStoneTex = createCounterStoneTexture(maxAnisotropy);
  const matCounterStone = new THREE.MeshStandardMaterial({
    map: counterStoneTex,
    roughness: 0.24,
    metalness: 0.10,
  });

  // Glowing Contactless NFC Card Terminal Display ("TAP TO PAY" — radiates subtle bloom!)
  const cardScreenTex = createCardTerminalTexture();
  const matCardScreen = trackEmissive(
    new THREE.MeshStandardMaterial({
      map: cardScreenTex,
      emissiveMap: cardScreenTex,
      emissive: 0xffffff,
      emissiveIntensity: 1.55,
      roughness: 0.15,
    })
  );

  const pegboardTex = createPegboardTexture(maxAnisotropy);
  const matPegboard = new THREE.MeshStandardMaterial({
    map: pegboardTex,
    roughness: 0.54,
    metalness: 0.22,
  });

  const oakTex = createOakPlankTexture(maxAnisotropy);
  const matWood = new THREE.MeshStandardMaterial({
    map: oakTex,
    roughness: 0.58,
    metalness: 0.03,
  });

  const oakSlatTex = createOakSlatWallTexture(maxAnisotropy);
  const matOakSlats = new THREE.MeshStandardMaterial({
    map: oakSlatTex,
    roughness: 0.58,
    metalness: 0.03,
  });

  const sidewalkTex = createSidewalkTexture(maxAnisotropy);
  const matSidewalk = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.74,
    metalness: 0.04,
  });

  const matMulch = new THREE.MeshStandardMaterial({
    color: 0x2c2016,
    roughness: 0.96,
    metalness: 0.0,
  });

  const matDarkRubber = new THREE.MeshStandardMaterial({
    color: 0x18191d,
    roughness: 0.88,
    metalness: 0.04,
  });

  const matGlass = createFresnelGlassMaterial({ frostRim: false, doubleSide: true });
  const matChillerGlass = createFresnelGlassMaterial({ frostRim: true, doubleSide: false });

  // Selective HDR Emissive light emitters (> 1.12 threshold: radiate soft cinematic bloom!)
  const matLedCeil = trackEmissive(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8ec,
      emissiveIntensity: 2.45,
      roughness: 0.2,
    })
  );
  const matShelfLed = trackEmissive(
    new THREE.MeshStandardMaterial({
      color: 0xfffcf5,
      emissive: 0xffeccf,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    })
  );
  const matWarmLed = trackEmissive(
    new THREE.MeshStandardMaterial({
      color: 0xffd792,
      emissive: 0xffa63d,
      emissiveIntensity: 1.95,
      roughness: 0.2,
    })
  );
  const matOvenGlow = trackEmissive(
    new THREE.MeshStandardMaterial({
      color: 0xffa94d,
      emissive: 0xff6b14,
      emissiveIntensity: 2.45,
      roughness: 0.12,
    })
  );
  const matCoolLed = trackEmissive(
    new THREE.MeshStandardMaterial({
      color: 0xdcf4ff,
      emissive: 0x5ccdff,
      emissiveIntensity: 1.85,
      roughness: 0.2,
    })
  );
  const matPosterGold = new THREE.MeshStandardMaterial({
    color: 0xf7b914,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });

  // Subway tile backsplash (Albedo + Relief Bump behind Meat & Deli!)
  const subwayTex = createSubwayTileTextures(maxAnisotropy);
  const matSubway = new THREE.MeshStandardMaterial({
    map: subwayTex.map,
    bumpMap: subwayTex.bumpMap,
    bumpScale: 0.012,
    roughness: 0.18,
    metalness: 0.05,
  });

  // Sleek 2.8cm Recessed C-Channel Bilingual Price Rail Strip (high repeat = realistic miniature tags!)
  const priceRailTex = registry.register(
    1024,
    64,
    (ctx, w, h, lang) => {
      const isAr = lang === 'ar';
      // Dark anodized aluminum C-channel top & bottom lips
      ctx.fillStyle = '#1e242e';
      ctx.fillRect(0, 0, w, h);
      // Clean recessed rail backing
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 6, w, h - 12);

      const prices = [42, 62, 54, 78, 115, 89, 145, 68];
      const tagW = w / prices.length;
      prices.forEach((p, idx) => {
        const tx = idx * tagW;
        const isPromo = idx % 4 === 1;
        // Individual crisp miniature retail talker card
        ctx.fillStyle = isPromo ? '#fde047' : '#ffffff';
        ctx.fillRect(tx + 4, 8, tagW - 8, h - 16);
        ctx.fillStyle = isPromo ? '#b50920' : '#334155';
        ctx.fillRect(tx + 4, 8, 6, h - 16);

        // Mini EAN barcode lines on left
        ctx.fillStyle = '#0f172a';
        for (let b = 0; b < 7; b++) {
          ctx.fillRect(tx + 15 + b * 4, 16, b % 2 === 0 ? 2 : 1, h - 32);
        }

        // Crisp subtle retail price (sized properly for a 2.8cm shelf rail!)
        ctx.fillStyle = isPromo ? '#b50920' : '#0f172a';
        ctx.font = '800 22px "IBM Plex Mono", sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${p} ${isAr ? 'ج' : 'EGP'}`, tx + tagW - 10, h * 0.52);
      });
    },
    { anisotropy: maxAnisotropy }
  );
  priceRailTex.wrapS = THREE.RepeatWrapping;
  priceRailTex.repeat.set(6, 1);
  const matPriceRail = new THREE.MeshStandardMaterial({
    map: priceRailTex,
    roughness: 0.36,
    metalness: 0.08,
  });

  // Soft Contact Shadow AO textures (1 for floor fixtures, 1 horizontal strip for shelf product rows!)
  const floorAoTex = createSoftAoRectTexture();
  const matFloorAo = new THREE.MeshBasicMaterial({
    map: floorAoTex,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const shelfAoTex = createShelfStripAoTexture();
  const matShelfAo = new THREE.MeshBasicMaterial({
    map: shelfAoTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  // Ceiling materials
  const matCeiling = new THREE.MeshStandardMaterial({ color: 0x252c38, roughness: 0.88, metalness: 0.2 });
  const matDuct = new THREE.MeshStandardMaterial({ color: 0x8e99a8, roughness: 0.32, metalness: 0.82 });

  // =========================================================================
  // CONSOLIDATED BILINGUAL ATLASES (3 Draw Calls for ALL Dept Signs, Promos & Lane Numbers!)
  // =========================================================================
  interface DeptSignDef {
    en: string;
    ar: string;
    bg: string;
    pos: [number, number, number];
    rotY: number;
    w: number;
    h: number;
  }
  const deptSigns: DeptSignDef[] = [
    { en: 'FRESH PRODUCE', ar: 'خضار وفاكهة طازجة', bg: '#15803d', pos: [-12.78, 2.74, 1.8], rotY: Math.PI / 2, w: 7.4, h: 0.50 },
    { en: 'ARTISAN BAKERY', ar: 'المخبوزات الطازجة', bg: '#92400e', pos: [-9.2, 2.72, -10.62], rotY: 0, w: 5.8, h: 0.50 },
    { en: 'MEAT & DELI', ar: 'اللحوم والمشويات', bg: '#b50920', pos: [-0.2, 2.76, -10.74], rotY: 0, w: 7.4, h: 0.50 },
    { en: 'DAIRY & EGGS', ar: 'الألبان والبيض', bg: '#0369a1', pos: [8.6, 2.72, -10.62], rotY: 0, w: 6.0, h: 0.50 },
    { en: 'HOME & CARE', ar: 'البيت والعناية', bg: '#0f766e', pos: [12.78, 2.70, -0.5], rotY: -Math.PI / 2, w: 7.4, h: 0.48 },
    { en: 'PANTRY', ar: 'البقالة', bg: '#b50920', pos: [-3.8, 2.66, 3.32], rotY: 0, w: 1.32, h: 0.32 },
    { en: 'GROCERY', ar: 'المعلبات', bg: '#b50920', pos: [-0.2, 2.66, 3.32], rotY: 0, w: 1.32, h: 0.32 },
    { en: 'COFFEE & SWEETS', ar: 'قهوة وحلويات', bg: '#7e22ce', pos: [3.6, 2.66, 3.32], rotY: 0, w: 1.32, h: 0.32 },
    { en: 'BEVERAGES', ar: 'المشروبات', bg: '#0369a1', pos: [7.4, 2.66, 3.32], rotY: 0, w: 1.32, h: 0.32 },
  ];

  // 2 cols x 5 rows = 10 wide slots inside 2048x1024 atlas (1 draw call, crisp undistorted letters!)
  const deptAtlasTex = registry.register(
    2048,
    1024,
    (ctx, w, h, lang) => {
      const cols = 2;
      const rows = 5;
      const cw = w / cols; // 1024px wide slot
      const ch = h / rows; // 204px tall slot
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, w, h);

      deptSigns.forEach((s, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const sx = col * cw;
        const sy = row * ch;

        // Sleek matte architectural charcoal backing + colored department accent band
        ctx.fillStyle = '#141922';
        ctx.fillRect(sx + 6, sy + 4, cw - 12, ch - 8);
        ctx.fillStyle = s.bg;
        ctx.fillRect(sx + 6, sy + 4, cw - 12, 18);
        ctx.fillRect(sx + 6, sy + ch - 14, cw - 12, 10);

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const isSmall = idx >= 5;
        ctx.save();
        ctx.translate(sx + cw * 0.5, sy + ch * 0.53);
        // Compensate gently for ultra-wide 11:1 perimeter headers vs 4:1 gondola headers
        ctx.scale(isSmall ? 1.15 : 0.62, 1.0);
        ctx.font =
          lang === 'ar'
            ? `800 ${isSmall ? 72 : 84}px "Cairo", sans-serif`
            : `800 ${isSmall ? 64 : 78}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(lang === 'ar' ? s.ar : s.en, 0, 0);
        ctx.restore();
      });
    },
    { anisotropy: maxAnisotropy }
  );
  const matDeptAtlas = trackEmissive(
    new THREE.MeshStandardMaterial({
      map: deptAtlasTex,
      emissiveMap: deptAtlasTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.16,
      roughness: 0.42,
      side: THREE.DoubleSide,
    })
  );

  // Hanging Promo Banners Atlas (3x2 inside 1024x1024 = 1 draw call inside roofGroup!)
  const promoAtlasTex = registry.register(
    1024,
    1024,
    (ctx, w, h, lang) => {
      const cols = 3;
      const rows = 2;
      const cw = w / cols;
      const ch = h / rows;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 0, w, h);

      PROMO_BANNERS.forEach((b, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const sx = col * cw + 6;
        const sy = row * ch + 6;
        const sw = cw - 12;
        const sh = ch - 12;

        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.fillStyle = '#b50920';
        ctx.fillRect(sx, sy, sw, sh * 0.22);

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = lang === 'ar' ? '800 32px "Cairo", sans-serif' : '900 30px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(lang === 'ar' ? b.badgeAr : b.badgeEn, sx + sw * 0.5, sy + sh * 0.11);

        ctx.fillStyle = '#18181b';
        ctx.font = lang === 'ar' ? '800 32px "Cairo", sans-serif' : '800 28px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(lang === 'ar' ? b.titleAr : b.titleEn, sx + sw * 0.5, sy + sh * 0.38);

        ctx.fillStyle = '#b50920';
        ctx.font = '900 96px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${b.price}`, sx + sw * 0.5, sy + sh * 0.65);

        ctx.fillStyle = '#18181b';
        ctx.font = lang === 'ar' ? '800 30px "Cairo", sans-serif' : '800 26px "IBM Plex Mono", monospace';
        ctx.fillText(lang === 'ar' ? 'جنيه مصري' : 'EGP', sx + sw * 0.5, sy + sh * 0.87);
      });
    },
    { anisotropy: 4 }
  );
  const matPromoAtlas = new THREE.MeshStandardMaterial({
    map: promoAtlasTex,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });

  // Architectural Bronze & Champagne-Brass Lane Number Monoliths (1..5 = 1 draw call!)
  const laneNumAtlasTex = registry.register(512, 128, (ctx, w, h) => {
    const slotW = w / 5;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#1b1816';
      ctx.fillRect(i * slotW, 0, slotW, h);
      ctx.strokeStyle = '#c8a45c';
      ctx.lineWidth = 5;
      ctx.strokeRect(i * slotW + 6, 6, slotW - 12, h - 12);
      ctx.fillStyle = '#fff9ee';
      ctx.font = '800 68px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`0${i + 1}`, i * slotW + slotW * 0.5, h * 0.54);
    }
  });
  const matLaneNumAtlas = trackEmissive(
    new THREE.MeshStandardMaterial({
      map: laneNumAtlasTex,
      emissiveMap: laneNumAtlasTex,
      emissive: 0xffefd6,
      emissiveIntensity: 1.38,
      roughness: 0.24,
      metalness: 0.18,
    })
  );

  disposables.push(
    matCrimson,
    matWallInner,
    matWallOuter,
    matDarkFrame,
    matCharcoalMatte,
    matBasalt,
    matBrass,
    matStainless,
    matShelfWhite,
    matShelfShadow,
    flutedOakTex.map,
    flutedOakTex.bumpMap,
    matFlutedOak,
    counterStoneTex,
    matCounterStone,
    cardScreenTex,
    matCardScreen,
    pegboardTex,
    matPegboard,
    oakTex,
    matWood,
    oakSlatTex,
    matOakSlats,
    sidewalkTex,
    matSidewalk,
    matMulch,
    matDarkRubber,
    matGlass,
    matChillerGlass,
    matLedCeil,
    matShelfLed,
    matWarmLed,
    matOvenGlow,
    matCoolLed,
    matPosterGold,
    subwayTex.map,
    subwayTex.bumpMap,
    matSubway,
    matPriceRail,
    floorAoTex,
    matFloorAo,
    shelfAoTex,
    matShelfAo,
    matCeiling,
    matDuct,
    matDeptAtlas,
    matPromoAtlas,
    matLaneNumAtlas
  );

  // =========================================================================
  // REGISTER BATCHER BUCKETS
  // =========================================================================
  const B = new StaticBatcher();
  B.registerMaterial('crimson', matCrimson, { castShadow: true, receiveShadow: true });
  B.registerMaterial('wallInner', matWallInner, { castShadow: true, receiveShadow: true });
  B.registerMaterial('wallOuter', matWallOuter, { castShadow: true, receiveShadow: true });
  B.registerMaterial('darkFrame', matDarkFrame, { castShadow: true, receiveShadow: true });
  B.registerMaterial('charcoal', matCharcoalMatte, { castShadow: true, receiveShadow: true });
  B.registerMaterial('basalt', matCharcoalMatte, { castShadow: true, receiveShadow: true });
  B.registerMaterial('brass', matBrass, { castShadow: false, receiveShadow: true });
  B.registerMaterial('stainless', matStainless, { castShadow: false, receiveShadow: true });
  B.registerMaterial('shelfWhite', matShelfWhite, { castShadow: false, receiveShadow: true });
  B.registerMaterial('shelfShadow', matCharcoalMatte, { castShadow: false, receiveShadow: false });
  B.registerMaterial('flutedOak', matFlutedOak, { castShadow: true, receiveShadow: true });
  B.registerMaterial('counterStone', matCounterStone, { castShadow: true, receiveShadow: true });
  B.registerMaterial('cardScreen', matCardScreen);
  B.registerMaterial('pegboard', matPegboard, { castShadow: true, receiveShadow: true });
  B.registerMaterial('wood', matWood, { castShadow: true, receiveShadow: true });
  B.registerMaterial('oakSlats', matOakSlats, { castShadow: false, receiveShadow: true });
  B.registerMaterial('sidewalk', matSidewalk, { castShadow: false, receiveShadow: true });
  B.registerMaterial('mulch', matMulch, { castShadow: false, receiveShadow: true });
  B.registerMaterial('darkRubber', matCharcoalMatte, { castShadow: false, receiveShadow: true });
  B.registerMaterial('glass', matGlass, { renderOrder: 4 });
  B.registerMaterial('chillerGlass', matChillerGlass, { renderOrder: 5 });
  B.registerMaterial('shelfLed', matShelfLed);
  B.registerMaterial('warmLed', matWarmLed);
  B.registerMaterial('ovenGlow', matOvenGlow);
  B.registerMaterial('coolLed', matCoolLed);
  B.registerMaterial('posterGold', matPosterGold);
  B.registerMaterial('subway', matSubway, { receiveShadow: true });
  B.registerMaterial('priceRail', matPriceRail);
  B.registerMaterial('floorAo', matFloorAo, { renderOrder: 2 });
  B.registerMaterial('shelfAo', matShelfAo, { renderOrder: 2 });
  B.registerMaterial('deptAtlas', matDeptAtlas);
  B.registerMaterial('laneNum', matLaneNumAtlas);

  // =========================================================================
  // 1. STUDIO GROUND STAGE, BASALT ARCHITECTURAL PLINTH & CLEARCOAT TERRAZZO FLOOR
  // =========================================================================
  // Warm architectural limestone-slate ground plane below plinth
  const stageMat = new THREE.MeshStandardMaterial({ color: 0xd5cfc6, roughness: 0.90, metalness: 0.0 });
  disposables.push(stageMat);
  const stagePlane = new THREE.Mesh(new THREE.PlaneGeometry(110, 110), stageMat);
  stagePlane.rotation.x = -Math.PI / 2;
  stagePlane.position.set(0, -0.395, 2.0);
  stagePlane.receiveShadow = true;
  root.add(stagePlane);
  disposables.push(stagePlane.geometry);

  // Perimeter soft grounding shadow right under basalt plinth
  B.addPlane('floorAo', 36.5, 34.0, 0, -0.388, 1.5, -Math.PI / 2);

  // Deep Basalt Charcoal Architectural Curb Plinth (steps cleanly up to honed sidewalk terrace!)
  B.addBox('basalt', 32.2, 0.36, 29.6, 0, -0.21, 1.5);
  B.addBox('darkFrame', 32.45, 0.06, 29.85, 0, -0.35, 1.5);
  B.addBox('sidewalk', 31.2, 0.08, 6.4, 0, -0.02, 14.0);
  B.addBox('basalt', 31.5, 0.10, 0.22, 0, -0.01, 17.25);

  // Main 1024x1024 Honed Clearcoat Venetian Terrazzo Floor + Real-Time Planar Reflections!
  const floorTex = LightingRig.createFloorTileTextures(maxAnisotropy);
  disposables.push(floorTex.map, floorTex.roughnessMap, floorTex.normalMap);
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    normalMap: floorTex.normalMap,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughness: 0.92, // Driven by roughnessMap (~0.14..0.22 polished stone / 0.86 matte seams)
    metalness: 0.06,
    clearcoat: 0.78,
    clearcoatRoughness: 0.12,
    reflectivity: 0.88,
  });
  planarReflector?.patchFloorMaterial(floorMat);
  disposables.push(floorMat);

  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(STORE.width, STORE.depth), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0.0, 0);
  floorMesh.receiveShadow = true;
  floorMesh.layers.enable(2);
  floorMesh.name = 'WalkableFloor';
  root.add(floorMesh);
  disposables.push(floorMesh.geometry);

  // =========================================================================
  // 2. ARCHITECTURAL SHELL, BASEBOARDS, PILASTERS & CURTAIN-WALL FACADE
  // =========================================================================
  const H = STORE.height;
  const W = STORE.width;
  const D = STORE.depth;

  // Perimeter structural walls (Back, Left, Right)
  B.addBox('wallInner', W + 0.5, H, 0.36, 0, H / 2, -STORE.halfD - 0.18);
  trackBpBox(W + 0.5, H, 0.36, 0, H / 2, -STORE.halfD - 0.18);

  B.addBox('wallInner', 0.36, H, D + 0.5, -STORE.halfW - 0.18, H / 2, 0);
  trackBpBox(0.36, H, D + 0.5, -STORE.halfW - 0.18, H / 2, 0);

  B.addBox('wallInner', 0.36, H, D + 0.5, STORE.halfW + 0.18, H / 2, 0);
  trackBpBox(0.36, H, D + 0.5, STORE.halfW + 0.18, H / 2, 0);

  // Architectural Exterior Dark-Bronze Roof Parapet Coping + Vertical Facade Reveals
  B.addBox('darkFrame', W + 0.9, 0.16, 0.50, 0, H + 0.06, -STORE.halfD - 0.18);
  B.addBox('darkFrame', 0.50, 0.16, D + 0.9, -STORE.halfW - 0.18, H + 0.06, 0);
  B.addBox('darkFrame', 0.50, 0.16, D + 0.9, STORE.halfW + 0.18, H + 0.06, 0);
  for (let z = -8.5; z <= 8.5; z += 4.25) {
    B.addBox('basalt', 0.14, H, 0.18, -STORE.halfW - 0.40, H / 2, z);
    B.addBox('basalt', 0.14, H, 0.18, STORE.halfW + 0.40, H / 2, z);
    B.addBox('wallOuter', 0.16, H - 0.3, 0.22, -STORE.halfW + 0.08, H / 2, z);
    B.addBox('wallOuter', 0.16, H - 0.3, 0.22, STORE.halfW - 0.08, H / 2, z);
  }
  // Interior dark bronze recessed perimeter kick baseboards & top shadow reveal!
  B.addBox('charcoal', W, 0.16, 0.04, 0, 0.08, -STORE.halfD + 0.02);
  B.addBox('charcoal', 0.04, 0.16, D, -STORE.halfW + 0.02, 0.08, 0);
  B.addBox('charcoal', 0.04, 0.16, D, STORE.halfW - 0.02, 0.08, 0);
  B.addBox('charcoal', W, 0.14, 0.06, 0, H - 0.07, -STORE.halfD + 0.03);
  B.addBox('charcoal', 0.06, 0.14, D, -STORE.halfW + 0.03, H - 0.07, 0);
  B.addBox('charcoal', 0.06, 0.14, D, STORE.halfW - 0.03, H - 0.07, 0);

  // Flagship Milanese Storefront Awning Canopy (Deep Bordeaux + Champagne-Brass Cornice + Warm Cove!)
  B.addBox('crimson', W + 1.0, 1.18, 1.12, 0, H - 0.42, STORE.doorZ + 0.44);
  trackBpBox(W + 1.0, 1.18, 1.12, 0, H - 0.42, STORE.doorZ + 0.44);
  B.addBox('brass', W + 1.06, 0.055, 1.16, 0, H + 0.18, STORE.doorZ + 0.44);
  B.addBox('darkFrame', W + 1.04, 0.07, 1.14, 0, H - 1.03, STORE.doorZ + 0.44);
  B.addBox('warmLed', W - 0.6, 0.03, 0.09, 0, H - 1.06, STORE.doorZ + 0.72);

  // Glowing Bilingual Front Fascia Architectural Lightbox (`TAZA MARKET • تازة ماركت`)
  const fasciaTex = registry.register(
    1024,
    220,
    (ctx, w, h, lang) => {
      ctx.fillStyle = '#8a1022';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fffaf0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (lang === 'ar') {
        ctx.font = '900 110px "Cairo", sans-serif';
        ctx.fillText('تازة ماركت  •  TAZA', w / 2, h / 2 + 2);
      } else {
        ctx.font = '900 104px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('TAZA MARKET', w / 2, h / 2);
      }
      ctx.fillStyle = '#d4b270';
      ctx.fillRect(w * 0.30, h - 22, w * 0.40, 6);
    },
    { anisotropy: maxAnisotropy }
  );
  const fasciaMat = trackEmissive(
    new THREE.MeshStandardMaterial({
      map: fasciaTex,
      emissiveMap: fasciaTex,
      emissive: 0xfff5e4,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    })
  );
  disposables.push(fasciaMat);
  const fasciaSign = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 1.02), fasciaMat);
  fasciaSign.position.set(0, H - 0.42, STORE.doorZ + 1.015);
  fasciaSign.matrixAutoUpdate = false;
  fasciaSign.updateMatrix();
  root.add(fasciaSign);
  disposables.push(fasciaSign.geometry);

  // Unobstructed Floor-to-Ceiling Architectural Curtain-Wall Glazing (ZERO black poster slabs blocking the street!)
  const glassH = H - 1.04;
  const frontSegments: [number, number][] = [
    [-STORE.halfW, STORE.entranceX - 1.5],
    [STORE.entranceX + 1.5, STORE.exitX - 1.3],
    [STORE.exitX + 1.3, STORE.halfW],
  ];
  frontSegments.forEach(([x0, x1]) => {
    const segW = x1 - x0;
    const cx = (x0 + x1) / 2;
    B.addPlane('glass', segW, glassH, cx, glassH / 2, STORE.doorZ);

    const cols = Math.max(2, Math.round(segW / 2.2));
    for (let i = 0; i <= cols; i++) {
      const mx = x0 + (segW * i) / cols;
      B.addBox('darkFrame', 0.08, glassH, 0.14, mx, glassH / 2, STORE.doorZ);
    }
    B.addBox('darkFrame', segW, 0.22, 0.16, cx, 0.11, STORE.doorZ);
    B.addBox('brass', segW, 0.025, 0.17, cx, 0.23, STORE.doorZ);
    B.addBox('darkFrame', segW, 0.075, 0.14, cx, 2.68, STORE.doorZ);
    B.addBox('darkFrame', segW, 0.10, 0.14, cx, glassH - 0.05, STORE.doorZ);
  });

  // AUTOMATIC DOUBLE SLIDING GLASS DOORS (Dynamic Left & Right Leaves — kept separate for GSAP!)
  const doorH = 2.64;
  const leafW = 1.48;
  const buildDoorLeaf = (name: string) => {
    const g = new THREE.Group();
    g.name = name;
    const leafBatch = new StaticBatcher();
    leafBatch.registerMaterial('glass', matGlass, { renderOrder: 4 });
    leafBatch.registerMaterial('darkFrame', matDarkFrame);
    leafBatch.registerMaterial('crimson', matCrimson);
    leafBatch.addPlane('glass', leafW - 0.12, doorH - 0.14, 0, doorH / 2, 0);
    leafBatch.addBox('darkFrame', leafW, 0.08, 0.07, 0, doorH - 0.04, 0);
    leafBatch.addBox('darkFrame', leafW, 0.16, 0.07, 0, 0.08, 0);
    leafBatch.addBox('darkFrame', 0.065, doorH, 0.07, -leafW / 2 + 0.032, doorH / 2, 0);
    leafBatch.addBox('darkFrame', 0.065, doorH, 0.07, leafW / 2 - 0.032, doorH / 2, 0);
    leafBatch.addBox('darkFrame', leafW - 0.14, 0.04, 0.02, 0, 1.24, 0);
    leafBatch.buildInto(g, disposables, name);
    return g;
  };

  const leftDoor = buildDoorLeaf('SlidingDoor_Left');
  leftDoor.position.set(STORE.entranceX - leafW / 2, 0, STORE.doorZ);
  const rightDoor = buildDoorLeaf('SlidingDoor_Right');
  rightDoor.position.set(STORE.entranceX + leafW / 2, 0, STORE.doorZ);
  root.add(leftDoor, rightDoor);

  // Door header beam + transom above entrance & exit + dynamic motion sensor LED
  B.addBox('darkFrame', 3.16, 0.22, 0.24, STORE.entranceX, doorH + 0.11, STORE.doorZ);
  B.addPlane('glass', 3.0, glassH - doorH - 0.22, STORE.entranceX, doorH + 0.22 + (glassH - doorH - 0.22) / 2, STORE.doorZ);
  B.addPlane('glass', 2.6, glassH, STORE.exitX, glassH / 2, STORE.doorZ);
  B.addBox('darkFrame', 0.07, glassH, 0.10, STORE.exitX, glassH / 2, STORE.doorZ);
  B.addBox('darkFrame', 2.7, 0.22, 0.22, STORE.exitX, doorH + 0.11, STORE.doorZ);

  const sensorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.8,
  });
  disposables.push(sensorMat);
  const sensorLed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.08), sensorMat);
  sensorLed.position.set(STORE.entranceX, doorH + 0.16, STORE.doorZ + 0.14);
  root.add(sensorLed);
  disposables.push(sensorLed.geometry);

  // Entrance vestibule mat, architectural entry steps & brushed stainless handrails
  B.addBox('darkRubber', 2.85, 0.025, 1.45, STORE.entranceX, 0.022, STORE.doorZ + 0.78);
  for (const doorX of [STORE.entranceX, STORE.exitX]) {
    B.addBox('basalt', 4.0, 0.10, 1.95, doorX, -0.02, STORE.doorZ + 1.04);
    for (const side of [-1.88, 1.88]) {
      B.addCylinder('stainless', 0.022, 0.022, 0.86, 8, doorX + side, 0.43, STORE.doorZ + 0.25);
      B.addCylinder('stainless', 0.022, 0.022, 0.86, 8, doorX + side, 0.43, STORE.doorZ + 1.82);
      B.addCylinder('stainless', 0.024, 0.024, 1.62, 8, doorX + side, 0.85, STORE.doorZ + 1.04, Math.PI / 2);
    }
  }

  // =========================================================================
  // 3. ARCHITECTURAL BASALT PLANTERS, BOLLARD LIGHTS & MERGED BRANCHING TREES!
  // =========================================================================
  const treeXs = [-12.2, -1.8, 1.4, 4.6, 11.4];
  const treeAMatrices: THREE.Matrix4[] = [];
  const treeBMatrices: THREE.Matrix4[] = [];
  const dummyObj = new THREE.Object3D();

  treeXs.forEach((tx, i) => {
    const tz = STORE.doorZ + 3.55;
    // Heavy chamfered basalt stone architectural planter box + dark organic bark mulch + subtle warm uplight rim!
    B.addBox('basalt', 1.86, 0.34, 1.42, tx, 0.17, tz);
    B.addBox('darkFrame', 1.92, 0.06, 1.48, tx, 0.34, tz);
    B.addBox('mulch', 1.62, 0.05, 1.18, tx, 0.35, tz);
    B.addBox('warmLed', 0.56, 0.015, 0.56, tx, 0.38, tz);
    B.addPlane('floorAo', 2.45, 2.0, tx, 0.024, tz, -Math.PI / 2);

    dummyObj.position.set(tx, 0.36, tz);
    dummyObj.rotation.set(0, i * 1.37 + 0.4, 0);
    dummyObj.scale.setScalar(0.95 + (i % 3) * 0.08);
    dummyObj.updateMatrix();
    if (i % 2 === 0) treeAMatrices.push(dummyObj.matrix.clone());
    else treeBMatrices.push(dummyObj.matrix.clone());
  });

  // 5 Architectural Cylindrical Sidewalk Bollard Lights with warm glowing 3000K diffuser bands!
  [-9.2, -3.5, 0.0, 3.2, 9.8].forEach((bx) => {
    const bz = STORE.doorZ + 5.35;
    B.addCylinder('darkFrame', 0.085, 0.095, 0.62, 10, bx, 0.31, bz);
    B.addCylinder('warmLed', 0.078, 0.078, 0.14, 10, bx, 0.68, bz);
    B.addCylinder('darkFrame', 0.09, 0.09, 0.06, 10, bx, 0.78, bz);
  });

  // Merge ALL 5 branching Blender olive/ficus trees by material (ONLY 2 draw calls: 1 Trunk + 1 Canopy!)
  addMergedStaticAssets(
    assets,
    [
      { bundle: 'street_trees', nodeName: 'StreetTree_A', matrices: treeAMatrices },
      { bundle: 'street_trees', nodeName: 'StreetTree_B', matrices: treeBMatrices },
    ],
    root,
    disposables,
    { castShadow: true, receiveShadow: true, prefix: 'Trees' }
  );

  // =========================================================================
  // 4. REMOVABLE CUTAWAY ROOF GROUP (Merged into ~6 draw calls!)
  // =========================================================================
  const roofGroup = new THREE.Group();
  roofGroup.name = 'CutawayRoofGroup';
  roofGroup.visible = false;

  const RB = new StaticBatcher();
  RB.registerMaterial('ceiling', matCeiling);
  RB.registerMaterial('crimson', matCrimson);
  RB.registerMaterial('duct', matDuct);
  RB.registerMaterial('darkFrame', matDarkFrame);
  RB.registerMaterial('ledCeil', matLedCeil);
  RB.registerMaterial('promoAtlas', matPromoAtlas);

  // Dark matte architectural acoustic ceiling deck
  RB.addBox('ceiling', W + 0.5, 0.18, D + 0.5, 0, H + 0.08, 0);
  // Crimson steel structural beams
  for (let z = -8.5; z <= 8.5; z += 4.25) {
    RB.addBox('crimson', W, 0.15, 0.15, 0, H - 0.16, z);
  }
  // Brushed galvanized HVAC rectangular ducts
  for (const dx of [-7.5, 0.0, 7.5]) {
    RB.addBox('duct', 0.64, 0.34, D - 1.5, dx, H - 0.25, 0);
  }
  // 6 Suspended Linear Architectural LED Troughs (HDR emissive!)
  for (const lx of [-10.2, -5.6, -2.0, 1.7, 5.5, 9.6]) {
    RB.addBox('darkFrame', 0.18, 0.07, D - 2.0, lx, H - 0.24, 0);
    RB.addBox('ledCeil', 0.11, 0.04, D - 2.2, lx, H - 0.285, 0);
  }
  // All 5 Hanging Bilingual Promo Banners merged into 1 single atlas mesh!
  PROMO_BANNERS.forEach((b, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const u0 = (col + 0.02) / 3;
    const u1 = (col + 0.98) / 3;
    const v1 = 1 - (row + 0.02) / 2;
    const v0 = 1 - (row + 0.98) / 2;
    RB.addPlane('promoAtlas', 0.92, 1.12, b.pos[0], b.pos[1], b.pos[2], 0, b.rotY, 0, [u0, v0, u1, v1]);
    for (const wx of [-0.36, 0.36]) {
      RB.addCylinder('darkFrame', 0.006, 0.006, 1.15, 4, b.pos[0] + wx, b.pos[1] + 0.92, b.pos[2]);
    }
  });
  RB.buildInto(roofGroup, disposables, 'Roof');
  root.add(roofGroup);

  // =========================================================================
  // 5. ALL 8 DENSE PHOTOREALISTIC RETAIL DEPARTMENTS
  // =========================================================================
  // Place all 9 consolidated bilingual department & gondola headers (1 single draw call!)
  deptSigns.forEach((s, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const u0 = (col + 0.01) / 2;
    const u1 = (col + 0.99) / 2;
    const v1 = 1 - (row + 0.02) / 5;
    const v0 = 1 - (row + 0.98) / 5;
    B.addPlane('deptAtlas', s.w, s.h, s.pos[0], s.pos[1], s.pos[2], 0, s.rotY, 0, [u0, v0, u1, v1]);
  });

  // --- DEPT 1: FRESH PRODUCE (Oak-Slat Wall + 12 Slatted Wooden Crates + 3 Pendant Lamps + Instanced Fruit Mounds!) ---
  // Vertical warm oak-slat acoustic feature wall behind left Produce rack
  B.addPlane('oakSlats', 9.8, 3.6, -STORE.halfW + 0.03, 1.85, 1.8, 0, Math.PI / 2);

  // Left wall 3-tier matte-black & oak produce display stand
  B.addBox('wood', 1.16, 0.84, 8.6, -12.22, 0.42, 1.8);
  trackBpBox(1.16, 0.84, 8.6, -12.22, 0.42, 1.8);
  B.addBox('charcoal', 1.10, 0.14, 8.5, -12.22, 0.07, 1.8);
  for (const sy of [1.28, 1.92]) {
    B.addBox('wood', 0.86, 0.06, 8.5, -12.35, sy, 1.8, 0, 0, -0.20);
    B.addBox('darkFrame', 0.04, 0.09, 8.5, -11.93, sy - 0.05, 1.8);
    B.addBox('warmLed', 0.04, 0.025, 8.4, -12.02, sy + 0.36, 1.8);
  }
  // Vertical steel canopy uprights framing wall produce rack
  for (let pz = -2.4; pz <= 6.0; pz += 2.1) {
    B.addBox('darkFrame', 0.06, 2.55, 0.06, -11.72, 1.28, pz);
  }

  // Two large tiered oak produce market islands (x = -8.6, z = 0.5 and z = 4.4) with 12 distinct slatted crates!
  const islandZs = [0.5, 4.4];
  const moundRedMats: THREE.Matrix4[] = [];
  const moundOrangeMats: THREE.Matrix4[] = [];
  const moundGreenMats: THREE.Matrix4[] = [];

  islandZs.forEach((iz, idx) => {
    B.addBox('wood', 2.16, 0.72, 2.98, -8.6, 0.42, iz);
    trackBpBox(2.16, 0.78, 2.98, -8.6, 0.39, iz);
    B.addBox('charcoal', 1.98, 0.16, 2.80, -8.6, 0.08, iz);
    B.addBox('darkFrame', 2.22, 0.06, 3.04, -8.6, 0.78, iz);
    B.addPlane('floorAo', 2.85, 3.65, -8.6, 0.004, iz, -Math.PI / 2);

    // 6 distinct slatted wooden produce crates per island (2 columns x 3 rows = 12 overflowing crates!)
    for (let row = 0; row < 3; row++) {
      const cz = iz - 0.94 + row * 0.94;
      for (let col = 0; col < 2; col++) {
        const cx = -8.6 + (col === 0 ? -0.52 : 0.52);
        // Slatted crate perimeter lip walls + chalkboard price tab
        B.addBox('wood', 0.92, 0.12, 0.04, cx, 0.86, cz - 0.42);
        B.addBox('wood', 0.92, 0.12, 0.04, cx, 0.86, cz + 0.42);
        B.addBox('wood', 0.04, 0.12, 0.86, cx - 0.44, 0.86, cz);
        B.addBox('wood', 0.04, 0.12, 0.86, cx + 0.44, 0.86, cz);
        // Small matte-black chalkboard price card tilted on outer edge of crate
        B.addBox('darkFrame', 0.24, 0.12, 0.015, cx + (col === 0 ? -0.45 : 0.45), 0.96, cz, 0, Math.PI / 2, col === 0 ? 0.25 : -0.25);

        // Place dense 32-fruit Blender mound brimming inside each crate!
        dummyObj.position.set(cx, 0.80, cz);
        dummyObj.rotation.set(0, (row + col) * Math.PI * 0.5, 0);
        dummyObj.scale.set(1.02, 1.05, 1.24);
        dummyObj.updateMatrix();
        const kind = (idx * 2 + row + col) % 3;
        if (kind === 0) moundRedMats.push(dummyObj.matrix.clone());
        else if (kind === 1) moundOrangeMats.push(dummyObj.matrix.clone());
        else moundGreenMats.push(dummyObj.matrix.clone());
      }
    }
  });

  // Merge ALL 12 overflowing 32-fruit crate mounds into 1 single vertex-colored draw call (384 fruits!)
  addMergedStaticAssets(
    assets,
    [
      { bundle: 'produce_pack', nodeName: 'MoundRed', matrices: moundRedMats },
      { bundle: 'produce_pack', nodeName: 'MoundOrange', matrices: moundOrangeMats },
      { bundle: 'produce_pack', nodeName: 'MoundGreen', matrices: moundGreenMats },
    ],
    root,
    disposables,
    { receiveShadow: true, prefix: 'ProduceMounds' }
  );

  // 3 Suspended Matte-Black Architectural Cone Pendant Lamps glowing warmly above Fresh Produce!
  for (const pz of [0.5, 2.45, 4.4]) {
    B.addCylinder('darkFrame', 0.008, 0.008, 1.45, 6, -8.6, 3.85, pz);
    B.addCylinder('darkFrame', 0.08, 0.28, 0.24, 14, -8.6, 3.04, pz);
    B.addCylinder('warmLed', 0.07, 0.07, 0.07, 10, -8.6, 2.94, pz);
  }
  // Properly suspended Hanging Produce Dial Scale connected to ceiling rod (ZERO floating silver pan!)
  B.addCylinder('stainless', 0.009, 0.009, 0.96, 6, -8.6, 2.46, 2.45);
  B.addCylinder('darkFrame', 0.14, 0.14, 0.055, 16, -8.6, 2.38, 2.45, Math.PI / 2);
  B.addCylinder('shelfWhite', 0.115, 0.115, 0.062, 16, -8.6, 2.38, 2.45, Math.PI / 2);
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    B.addCylinder(
      'stainless',
      0.004,
      0.004,
      0.34,
      4,
      -8.6 + Math.cos(ang) * 0.09,
      2.12,
      2.45 + Math.sin(ang) * 0.09,
      Math.sin(ang) * 0.28,
      0,
      -Math.cos(ang) * 0.28
    );
  }
  const scaleObj = assets.cloneNode('hero_extras', 'ProduceScale');
  if (scaleObj) {
    scaleObj.position.set(-8.6, 1.94, 2.45);
    scaleObj.scale.setScalar(1.25);
    root.add(scaleObj);
  }

  // --- DEPT 2: ARTISAN BAKERY (Oak-Slat Wall + 2 Glowing Stone Ovens + Wicker Baskets + Front Pastry Counter!) ---
  // Vertical warm oak-slat feature wall behind Bakery
  B.addPlane('oakSlats', 6.8, 3.6, -9.2, 1.85, -STORE.halfD + 0.03);

  // Back artisan oak bread cabinetry
  B.addBox('wood', 6.2, 2.40, 0.88, -9.2, 1.20, -10.38);
  trackBpBox(6.2, 2.40, 0.88, -9.2, 1.20, -10.38);
  B.addBox('charcoal', 6.24, 0.16, 0.92, -9.2, 0.08, -10.36);

  // 2 Recessed Commercial Brushed-Stainless Stone-Deck Bakery Ovens (flanking the central bread racks!)
  for (const ox of [-11.35, -7.05]) {
    B.addBox('stainless', 1.56, 2.24, 0.12, ox, 1.22, -9.90);
    // Upper & lower glowing amber stone-hearth oven windows + horizontal brushed handles!
    for (const oy of [1.10, 1.74]) {
      B.addBox('darkFrame', 1.32, 0.48, 0.06, ox, oy, -9.83);
      B.addPlane('ovenGlow', 1.16, 0.34, ox, oy, -9.795);
      B.addBox('stainless', 0.96, 0.035, 0.07, ox, oy + 0.20, -9.76);
    }
  }

  // Central 3-Tier Backlit Oak Bakery Bread Shelves + Warm 2800K LED Strips + 9 Woven Wicker Baskets!
  const wickerMats: THREE.Matrix4[] = [];
  for (const by of [0.85, 1.32, 1.78]) {
    B.addBox('wood', 2.75, 0.055, 0.68, -9.2, by, -9.72);
    B.addBox('warmLed', 2.65, 0.024, 0.035, -9.2, by + 0.38, -9.44);
    B.addPlane('shelfAo', 2.65, 0.50, -9.2, by + 0.030, -9.72, -Math.PI / 2);

    for (let wi = 0; wi < 4; wi++) {
      dummyObj.position.set(-10.16 + wi * 0.64, by + 0.03, -9.66);
      dummyObj.rotation.set(0.14, 0, 0);
      dummyObj.scale.set(1.06, 1.0, 1.05);
      dummyObj.updateMatrix();
      wickerMats.push(dummyObj.matrix.clone());
    }
  }
  addInstancedAsset(assets, 'bakery_pack', 'WickerBasket', wickerMats, root, disposables, { receiveShadow: true });

  // Front Curved-Glass Artisan Pastry Showcase Counter (low sleek vitrine framing the glowing ovens behind!)
  B.addBox('wood', 3.4, 0.78, 0.74, -9.2, 0.43, -8.45);
  B.addBox('charcoal', 3.30, 0.12, 0.66, -9.2, 0.06, -8.45);
  B.addBox('basalt', 3.48, 0.06, 0.80, -9.2, 0.85, -8.45);
  B.addBox('warmLed', 3.25, 0.022, 0.035, -9.2, 1.24, -8.16);
  B.addPlane('glass', 3.38, 0.42, -9.2, 1.06, -8.10, -0.22);
  B.addPlane('glass', 3.38, 0.42, -9.2, 1.25, -8.38, -Math.PI / 2);
  B.addBox('darkFrame', 0.04, 0.40, 0.04, -10.88, 1.06, -8.15);
  B.addBox('darkFrame', 0.04, 0.40, 0.04, -7.52, 1.06, -8.15);
  B.addPlane('floorAo', 4.0, 1.35, -9.2, 0.004, -8.45, -Math.PI / 2);

  // --- DEPT 3: MEAT & DELI (Beveled Subway Tiles + Track Spotlights + Crimson/Stainless Chilled Counter!) ---
  B.addPlane('subway', 8.8, 3.6, -0.2, 1.88, -STORE.halfD + 0.035);

  // Matte-black suspended track lighting bar + 6 cylindrical architectural spotlights!
  B.addBox('darkFrame', 7.4, 0.055, 0.065, -0.2, 3.32, -8.78);
  for (let si = 0; si < 6; si++) {
    const sx = -3.45 + si * 1.30;
    B.addCylinder('darkFrame', 0.008, 0.008, 1.28, 6, sx, 3.96, -8.78);
    B.addCylinder('darkFrame', 0.055, 0.065, 0.20, 10, sx, 3.16, -8.84, 0.42);
    B.addCylinder('warmLed', 0.050, 0.050, 0.025, 10, sx, 3.07, -8.88, 0.42);
  }

  // Luxury Fluted Smoked-Oak & Honed Pietra-Stone Chilled Deli Showcase Counter
  B.addBox('flutedOak', 7.64, 0.78, 1.32, -0.2, 0.45, -9.15);
  trackBpBox(7.64, 0.88, 1.32, -0.2, 0.44, -9.15);
  B.addBox('charcoal', 7.50, 0.14, 1.18, -0.2, 0.07, -9.15);
  B.addBox('brass', 7.68, 0.025, 1.35, -0.2, 0.85, -9.15);
  B.addBox('counterStone', 7.72, 0.075, 1.40, -0.2, 0.90, -9.15);
  // 5 Stainless vertical section dividers + chilled interior LED strip + 10 miniature slate price stakes
  for (let di = -2; di <= 2; di++) {
    B.addBox('stainless', 0.028, 0.12, 1.20, -0.2 + di * 1.48, 0.98, -9.15);
  }
  B.addBox('coolLed', 7.45, 0.025, 0.04, -0.2, 1.50, -8.68);
  for (let pi = 0; pi < 10; pi++) {
    const px = -3.55 + pi * 0.74;
    B.addBox('darkFrame', 0.12, 0.085, 0.012, px, 1.01, -8.66, -0.28);
  }
  // Angled Refrigerated Frost-Rim Glass Sneeze Guard + brushed stainless stanchions
  B.addPlane('chillerGlass', 7.58, 0.72, -0.2, 1.24, -8.56, -0.25);
  B.addPlane('chillerGlass', 7.58, 0.52, -0.2, 1.56, -8.88, -Math.PI / 2);
  for (const sx of [-3.98, -1.45, 1.05, 3.58]) {
    B.addBox('stainless', 0.032, 0.66, 0.032, sx, 1.24, -8.62, -0.25);
  }
  B.addPlane('floorAo', 8.3, 2.0, -0.2, 0.004, -9.15, -Math.PI / 2);

  // --- DEPT 4: DAIRY & EGGS (6-Bay Commercial Glass-Door Cooler w/ Vertical Cool-Blue LED Strips!) ---
  B.addBox('darkFrame', 6.52, 2.48, 0.98, 8.6, 1.24, -10.35);
  trackBpBox(6.52, 2.48, 0.98, 8.6, 1.24, -10.35);
  B.addBox('wallOuter', 6.26, 1.92, 0.78, 8.6, 1.44, -10.22);
  // Fluted smoked oak lower chiller apron + brushed champagne-brass reveal + intake vent
  B.addBox('flutedOak', 6.56, 0.42, 1.02, 8.6, 0.21, -10.32);
  B.addBox('brass', 6.58, 0.024, 1.04, 8.6, 0.425, -10.31);
  B.addBox('charcoal', 6.32, 0.14, 0.03, 8.6, 0.16, -9.80);

  // 4 Chiller shelves + icy 6200K under-shelf LED strips + shelf AO strips
  for (const dy of [0.65, 1.12, 1.58, 2.02]) {
    B.addBox('shelfWhite', 6.20, 0.042, 0.68, 8.6, dy, -9.94);
    B.addBox('coolLed', 6.12, 0.022, 0.032, 8.6, dy + 0.38, -9.60);
    B.addPlane('shelfAo', 6.12, 0.46, 8.6, dy + 0.024, -9.88, -Math.PI / 2);
  }

  // 6 Individual Anodized Bronze Glass Cooler Doors + Vertical Internal Cool-Blue LED Tubes + Metallic Handles!
  const bayCount = 6;
  const bayW = 6.30 / bayCount; // 1.05m each
  const doorFrontZ = -9.48;
  for (let b = 0; b <= bayCount; b++) {
    const mx = 8.6 - 3.15 + b * bayW;
    B.addBox('darkFrame', 0.055, 2.02, 0.06, mx, 1.44, doorFrontZ);
    // Internal vertical cool-blue LED light strip tucked behind EVERY mullion (radiates soft selective bloom!)
    B.addBox('coolLed', 0.020, 1.88, 0.020, mx, 1.44, doorFrontZ - 0.045);
  }
  B.addBox('darkFrame', 6.38, 0.065, 0.07, 8.6, 2.43, doorFrontZ);
  B.addBox('brass', 6.40, 0.024, 0.08, 8.6, 2.47, doorFrontZ);
  B.addBox('darkFrame', 6.38, 0.065, 0.07, 8.6, 0.44, doorFrontZ);
  for (let b = 0; b < bayCount; b++) {
    const bx = 8.6 - 3.15 + (b + 0.5) * bayW;
    // Single-pass frosted condensation-edge glass door pane
    B.addPlane('chillerGlass', bayW - 0.06, 1.92, bx, 1.44, doorFrontZ);
    // Vertical brushed metallic pull handle with brass escutcheon brackets
    const hx = bx + bayW * 0.36;
    B.addCylinder('stainless', 0.015, 0.015, 0.76, 10, hx, 1.38, doorFrontZ + 0.068);
    B.addBox('brass', 0.024, 0.028, 0.065, hx, 1.72, doorFrontZ + 0.036);
    B.addBox('brass', 0.024, 0.028, 0.065, hx, 1.04, doorFrontZ + 0.036);
  }
  B.addPlane('floorAo', 7.1, 1.7, 8.6, 0.004, -10.1, -Math.PI / 2);

  // --- DEPTS 5, 6, 7: 4 MILANESE FLUTED-OAK & DARK-BRONZE CENTER GONDOLAS ---
  const gondolaXs = [-3.8, -0.2, 3.6, 7.4];
  const shelfHeights = [0.42, 0.84, 1.26, 1.68, 2.08];

  gondolaXs.forEach((gx) => {
    const gLen = 7.4;
    const zCenter = -0.5;
    // Matte micro-perforated graphite steel central spine
    B.addBox('pegboard', 0.12, 2.34, gLen - 0.04, gx, 1.19, zCenter);
    trackBpBox(1.14, 2.40, gLen, gx, 1.20, zCenter);

    // Brushed dark-bronze slotted structural uprights along the spine
    for (let uz = -3.9; uz <= 2.95; uz += 1.37) {
      B.addBox('darkFrame', 0.16, 2.38, 0.055, gx, 1.19, uz);
    }

    // Luxury Fluted Smoked-Oak Endcap Portals framed in Dark Bronze & Champagne Brass (KILLS flat toy-red slabs!)
    for (const ez of [-4.22, 3.22]) {
      B.addBox('flutedOak', 1.18, 2.42, 0.16, gx, 1.23, ez);
      // Dark architectural bronze edge trim framing the fluted oak endcap
      B.addBox('darkFrame', 0.055, 2.46, 0.19, gx - 0.59, 1.23, ez);
      B.addBox('darkFrame', 0.055, 2.46, 0.19, gx + 0.59, 1.23, ez);
      B.addBox('darkFrame', 1.24, 0.08, 0.19, gx, 2.44, ez);
      B.addBox('brass', 1.22, 0.025, 0.20, gx, 2.37, ez);
      B.addBox('stainless', 1.24, 0.09, 0.22, gx, 0.05, ez);
    }

    // Dark Bronze architectural crown + champagne-brass hairline fillet + recessed bronze toe-kick
    B.addBox('darkFrame', 1.18, 0.13, gLen, gx, 2.395, zCenter);
    B.addBox('brass', 1.20, 0.022, gLen + 0.02, gx, 2.325, zCenter);
    B.addBox('charcoal', 1.06, 0.26, gLen, gx, 0.13, zCenter);
    B.addBox('flutedOak', 1.12, 0.11, gLen, gx, 0.30, zCenter);

    // Under-crown selective HDR LED strips illuminating the top shelf!
    for (const side of [-1, 1]) {
      B.addBox('shelfLed', 0.028, 0.015, gLen - 0.28, gx + side * 0.48, 2.310, zCenter);
    }

    // 5 Double-Sided 1.14m Cantilever Shelves + Underside Cavity Return + Under-Shelf LEDs + Contact AO + 2.8cm Price Rails!
    shelfHeights.forEach((sy, tier) => {
      B.addBox('shelfWhite', 1.14, 0.036, gLen - 0.16, gx, sy, zCenter);
      B.addBox('shelfShadow', 1.10, 0.012, gLen - 0.20, gx, sy - 0.022, zCenter);

      for (const side of [-1, 1]) {
        if (tier > 0) {
          B.addBox('shelfLed', 0.026, 0.014, gLen - 0.28, gx + side * 0.48, sy - 0.028, zCenter);
        }
        B.addPlane('shelfAo', gLen - 0.30, 0.44, gx + side * 0.32, sy + 0.020, zCenter, -Math.PI / 2, 0, Math.PI / 2);
        B.addPlane(
          'priceRail',
          gLen - 0.24,
          0.028,
          gx + side * 0.573,
          sy - 0.002,
          zCenter,
          0,
          side === 1 ? Math.PI / 2 : -Math.PI / 2
        );
      }
    });

    B.addPlane('floorAo', 1.88, 8.2, gx, 0.004, zCenter, -Math.PI / 2);
  });

  // --- DEPT 8: HOME & CARE (Right Wall Luxury Gondola x = 12.25) ---
  B.addBox('pegboard', 0.14, 2.38, 7.6, 12.68, 1.19, -0.5);
  trackBpBox(0.72, 2.38, 7.6, 12.30, 1.19, -0.5);
  B.addBox('darkFrame', 0.78, 0.13, 7.6, 12.32, 2.395, -0.5);
  B.addBox('brass', 0.80, 0.022, 7.62, 12.32, 2.325, -0.5);
  B.addBox('flutedOak', 0.74, 2.42, 0.14, 12.30, 1.23, -4.25);
  B.addBox('flutedOak', 0.74, 2.42, 0.14, 12.30, 1.23, 3.25);
  B.addBox('charcoal', 0.68, 0.26, 7.6, 12.32, 0.13, -0.5);
  B.addBox('shelfLed', 0.028, 0.015, 7.3, 11.98, 2.310, -0.5);
  shelfHeights.forEach((sy, tier) => {
    B.addBox('shelfWhite', 0.72, 0.036, 7.4, 12.26, sy, -0.5);
    B.addBox('shelfShadow', 0.68, 0.012, 7.36, 12.26, sy - 0.022, -0.5);
    if (tier > 0) {
      B.addBox('shelfLed', 0.026, 0.014, 7.3, 11.98, sy - 0.028, -0.5);
    }
    B.addPlane('shelfAo', 7.2, 0.44, 12.14, sy + 0.020, -0.5, -Math.PI / 2, 0, Math.PI / 2);
    B.addPlane('priceRail', 7.3, 0.028, 11.898, sy - 0.002, -0.5, 0, -Math.PI / 2);
  });

  // =========================================================================
  // 6. FIVE LUXURY MILANESE CHECKOUT LANES (Fluted Smoked Oak, Beveled Pietra Stone,
  //    Chrome Bag Rail, Impulse Mini-Racks, Glowing NFC Card Terminal, Bronze Pendant!)
  // =========================================================================
  const { material: conveyorMat, uniforms: conveyorUniforms } = createConveyorBeltMaterial();
  disposables.push(conveyorMat);
  const laserRig = createBarcodeLaserRig();
  disposables.push(laserRig.mesh.geometry, laserRig.mesh.material as THREE.Material);

  let latestPosState: PosDisplayState = { lang: 'en', items: [], total: 0, status: 'ready' };
  let redrawPosCanvas: ((lang: Language) => void) | null = null;

  const posTex = registry.register(
    512,
    384,
    (ctx, w, h, lang) => {
      latestPosState.lang = lang;
      drawPosMonitorCanvas(ctx, w, h, latestPosState);
    },
    { mipmaps: false }
  );
  redrawPosCanvas = (lang) => {
    const canvas = posTex.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    drawPosMonitorCanvas(ctx, canvas.width, canvas.height, { ...latestPosState, lang });
    posTex.needsUpdate = true;
  };

  // Crisp dark-mode obsidian POS display (luminous & sharp with zero white bloom blowout!)
  const posScreenMat = trackEmissive(
    new THREE.MeshStandardMaterial({
      map: posTex,
      emissiveMap: posTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.92,
      roughness: 0.14,
    })
  );
  disposables.push(posScreenMat);

  const kraftBags: THREE.Object3D[] = [];
  const chairMats: THREE.Matrix4[] = [];

  CHECKOUT_CONFIG.lanesX.forEach((lx, idx) => {
    const isHero = idx === CHECKOUT_CONFIG.heroLaneIndex;
    const cz = CHECKOUT_CONFIG.laneZ;

    // 1. Recessed bronze plinth toe-kick + Fluted Smoked Oak Architectural Counter Body + Brass Reveal!
    B.addBox('charcoal', 0.90, 0.13, 3.16, lx, 0.065, cz);
    B.addBox('flutedOak', 0.96, 0.72, 3.24, lx, 0.48, cz);
    trackBpBox(0.96, 0.86, 3.25, lx, 0.43, cz);
    // Corner vertical dark-bronze chamfered bumper guards framing the oak cabinet
    for (const cx of [-0.475, 0.475]) {
      for (const ez of [-1.615, 1.615]) {
        B.addBox('darkFrame', 0.055, 0.74, 0.055, lx + cx, 0.48, cz + ez);
      }
    }
    // Warm champagne-brass shadow reveal line directly beneath stone countertop!
    B.addBox('brass', 1.01, 0.022, 3.30, lx, 0.850, cz);

    // 2. 3-Step Beveled Honed Nero Marquina Marble Countertop (dark veined stone exposed on top!)
    B.addBox('darkFrame', 1.03, 0.020, 3.32, lx, 0.870, cz);
    B.addBox('counterStone', 1.06, 0.044, 3.36, lx, 0.902, cz); // Exposed honed dark marble deck!
    // Thin brushed-brass front/rear edge inlay strip (frames stone without covering top surface!)
    B.addBox('brass', 1.07, 0.012, 0.014, lx, 0.902, cz - 1.682);
    B.addBox('brass', 1.07, 0.012, 0.014, lx, 0.902, cz + 1.682);
    B.addBox('brass', 0.014, 0.012, 3.37, lx - 0.532, 0.902, cz);
    B.addBox('brass', 0.014, 0.012, 3.37, lx + 0.532, 0.902, cz);
    B.addPlane('darkFrame', 0.36, 0.28, lx, 0.926, CHECKOUT_CONFIG.scannerPos[2], -Math.PI / 2);

    // 3. Curved Chrome Shopping-Bag Hanger Rail along the bagging bay!
    B.addCylinder('stainless', 0.014, 0.014, 0.82, 8, lx - 0.545, 0.84, cz + 1.15, Math.PI / 2);
    B.addCylinder('stainless', 0.012, 0.012, 0.09, 6, lx - 0.50, 0.84, cz + 0.76, 0, 0, Math.PI / 2);
    B.addCylinder('stainless', 0.012, 0.012, 0.09, 6, lx - 0.50, 0.84, cz + 1.54, 0, 0, Math.PI / 2);

    // 4. Luxury Impulse-Buy Confectionery Stand beside every lane (slim tilted chocolate tablets, mint tins & brass retainer bars!)
    const rackX = lx - 0.61;
    const rackZ = cz - 0.52;
    B.addBox('darkFrame', 0.22, 0.80, 0.92, rackX, 0.40, rackZ);
    B.addBox('flutedOak', 0.23, 0.72, 0.86, rackX, 0.40, rackZ);
    B.addBox('counterStone', 0.24, 0.024, 0.94, rackX, 0.812, rackZ);
    B.addBox('brass', 0.245, 0.012, 0.945, rackX, 0.796, rackZ);

    // Slim angled artisan chocolate tablets + cylindrical brass/dark mint tins on top display tray with brass wire rail!
    B.addCylinder('brass', 0.005, 0.005, 0.86, 6, rackX - 0.095, 0.865, rackZ, Math.PI / 2);
    B.addCylinder('brass', 0.005, 0.005, 0.045, 6, rackX - 0.095, 0.842, rackZ - 0.42);
    B.addCylinder('brass', 0.005, 0.005, 0.045, 6, rackX - 0.095, 0.842, rackZ + 0.42);
    for (let si = 0; si < 7; si++) {
      const sz = rackZ - 0.36 + si * 0.12;
      if (si % 3 === 2) {
        // Cylindrical brushed-brass / charcoal artisan mint tin
        B.addCylinder('brass', 0.028, 0.028, 0.072, 10, rackX + 0.01, 0.860, sz);
        B.addCylinder('darkFrame', 0.029, 0.029, 0.016, 10, rackX + 0.01, 0.892, sz);
      } else {
        // Slim tilted single-origin artisan dark chocolate bar tablet!
        const barKey = si % 3 === 0 ? 'crimson' : 'darkFrame';
        B.addBox(barKey, 0.020, 0.115, 0.076, rackX + 0.02, 0.880, sz, 0, 0, -0.26);
        // Gold foil band around chocolate wrapper
        B.addBox('brass', 0.022, 0.024, 0.078, rackX + 0.02, 0.880, sz, 0, 0, -0.26);
      }
    }

    if (isHero) {
      const beltGeo = new THREE.PlaneGeometry(0.58, 1.85);
      const belt = new THREE.Mesh(beltGeo, conveyorMat);
      belt.rotation.x = -Math.PI / 2;
      belt.position.set(lx, 0.925, cz - 0.35);
      root.add(belt);
      disposables.push(beltGeo);

      laserRig.mesh.position.set(lx, 0.926, CHECKOUT_CONFIG.scannerPos[2]);
      root.add(laserRig.mesh);

      // Warm Suspended Architectural Bronze & Brass Spotlight Pendant directly over Hero Conveyor Belt!
      B.addCylinder('darkFrame', 0.008, 0.008, 1.55, 6, lx, 3.85, cz + 0.05);
      B.addCylinder('darkFrame', 0.09, 0.14, 0.28, 14, lx, 3.04, cz + 0.05);
      B.addCylinder('brass', 0.145, 0.145, 0.028, 14, lx, 2.91, cz + 0.05);
      B.addCylinder('warmLed', 0.115, 0.115, 0.025, 12, lx, 2.895, cz + 0.05);
    } else {
      B.addPlane('darkRubber', 0.58, 1.85, lx, 0.925, cz - 0.35, -Math.PI / 2);
    }

    // 5. Sleek Bronze POS Stand + Customer Monitor + Glowing Backlit NFC Card Payment Terminal!
    B.addCylinder('darkFrame', 0.024, 0.028, 0.68, 8, lx + 0.36, 1.24, cz + 0.38);
    B.addBox('darkFrame', 0.48, 0.36, 0.04, lx + 0.36, 1.58, cz + 0.38, 0, Math.PI + 0.52);
    B.addBox('brass', 0.49, 0.018, 0.045, lx + 0.36, 1.76, cz + 0.38, 0, Math.PI + 0.52);
    // Cashier monitor (slim angled dark bronze bezel)
    B.addBox('darkFrame', 0.40, 0.28, 0.028, lx + 0.36, 1.26, cz + 0.62, 0, 0.15);

    // Realistic Contactless Card / NFC Reader cleanly oriented toward shopper camera with glowing "TAP TO PAY"!
    const cardRotY = Math.PI + 0.54;
    const cardX = lx - 0.32;
    const cardZ = cz + 0.68;
    B.addCylinder('darkFrame', 0.018, 0.030, 0.15, 8, cardX, 0.995, cardZ);
    B.addBox('darkFrame', 0.118, 0.172, 0.034, cardX, 1.115, cardZ, 0, cardRotY, 0);
    B.addBox('brass', 0.122, 0.010, 0.038, cardX, 1.202, cardZ, 0, cardRotY, 0);
    B.addPlane(
      'cardScreen',
      0.098,
      0.132,
      cardX + Math.sin(cardRotY) * 0.019,
      1.122,
      cardZ + Math.cos(cardRotY) * 0.019,
      0,
      cardRotY,
      0
    );

    if (isHero) {
      // Live dynamic customer POS screen facing shopper on Hero Lane #2!
      const posScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.32), posScreenMat);
      const posRot = Math.PI + 0.52;
      posScreen.position.set(
        lx + 0.36 + Math.sin(posRot) * 0.022,
        1.58,
        cz + 0.38 + Math.cos(posRot) * 0.022
      );
      posScreen.rotation.y = posRot;
      root.add(posScreen);
      disposables.push(posScreen.geometry);
    }

    // 6. Sleek Architectural Bronze & Brass Lane Number Monolith (01..05!)
    const u0 = idx / 5 + 0.005;
    const u1 = (idx + 1) / 5 - 0.005;
    B.addBox('laneNum', 0.36, 0.36, 0.36, lx, 2.55, cz + 0.55, 0, 0, 0, [u0, 0.02, u1, 0.98]);
    B.addCylinder('darkFrame', 0.018, 0.018, 1.65, 8, lx, 1.72, cz + 0.55);
    B.addCylinder('brass', 0.032, 0.032, 0.06, 8, lx, 2.35, cz + 0.55);

    // Queue PinTerminal & CheckoutChair for instancing
    dummyObj.position.set(lx + 0.82, 0.0, cz + 0.25);
    dummyObj.rotation.set(0, Math.PI * 0.55, 0);
    dummyObj.scale.setScalar(1.0);
    dummyObj.updateMatrix();
    chairMats.push(dummyObj.matrix.clone());

    B.addPlane('floorAo', 1.85, 4.05, lx - 0.08, 0.004, cz, -Math.PI / 2);

    // Standing dynamic Blender Kraft Paper Bags on Hero Lane #2 (kept separate for squash-stretch animation!)
    if (isHero) {
      CHECKOUT_CONFIG.bagPositions.forEach((bPos, bi) => {
        const bag = assets.cloneNode('kraft_bags', bi === 0 ? 'KraftBag_Open' : 'KraftBag_Packed');
        if (bag) {
          bag.position.set(...bPos);
          bag.rotation.y = bi === 0 ? -0.15 : 0.12;
          bag.scale.setScalar(1.05);
          root.add(bag);
          kraftBags.push(bag);
        }
      });
    }
  });

  // Merge all 5 checkout chairs into 1 single draw call!
  addMergedStaticAssets(
    assets,
    [{ bundle: 'hero_extras', nodeName: 'CheckoutChair', matrices: chairMats }],
    root,
    disposables,
    { prefix: 'CheckoutExtras' }
  );

  // =========================================================================
  // FLUSH ALL STATIC ARCHITECTURAL BUCKETS (~25 merged draw calls total!)
  // =========================================================================
  B.buildInto(root, disposables, 'Arch');

  // Synthesize 1 merged architectural mesh reference for crisp Live CAD Blueprint EdgesGeometry!
  const mergedBpGeo = mergeGeometries(blueprintGeos, false);
  blueprintGeos.forEach((g) => g.dispose());
  const blueprintTargets: THREE.Mesh[] = [];
  if (mergedBpGeo) {
    const bpDummy = new THREE.Mesh(mergedBpGeo);
    bpDummy.updateWorldMatrix(true, false);
    blueprintTargets.push(bpDummy);
    disposables.push(mergedBpGeo);
  }

  return {
    root,
    roofGroup,
    floorMesh,
    stagePlane,
    slidingDoors: { left: leftDoor, right: rightDoor, sensorMat },
    conveyorUniforms,
    laserRig,
    kraftBags,
    updatePosDisplay: (state: PosDisplayState) => {
      latestPosState = state;
      redrawPosCanvas?.(state.lang);
    },
    emissiveSignMaterials,
    blueprintTargets,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Instantiates a multi-part Blender GLB node across N matrices in 1 InstancedMesh per sub-mesh! */
function addInstancedAsset(
  assets: HeroAssetLibrary,
  bundle: HeroBundleName,
  nodeName: string,
  matrices: THREE.Matrix4[],
  parent: THREE.Group,
  disposables: { dispose: () => void }[],
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {}
): void {
  if (matrices.length === 0) return;
  const subs = assets.extractSubMeshes(bundle, nodeName);
  for (const sub of subs) {
    const inst = new THREE.InstancedMesh(sub.geometry, sub.material, matrices.length);
    inst.name = `Inst_${nodeName}_${sub.name}`;
    inst.castShadow = opts.castShadow ?? false;
    inst.receiveShadow = opts.receiveShadow ?? false;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    parent.add(inst);
    disposables.push(sub.geometry);
  }
}

/**
 * Merges multiple static decorative Blender GLB nodes & instance transforms by shared material name
 * into the absolute minimum draw calls (e.g. 5 multi-limb trees -> 2 calls; 12 produce mounds -> 1 call!).
 */
function addMergedStaticAssets(
  assets: HeroAssetLibrary,
  specs: { bundle: HeroBundleName; nodeName: string; matrices: THREE.Matrix4[] }[],
  parent: THREE.Group,
  disposables: { dispose: () => void }[],
  opts: { castShadow?: boolean; receiveShadow?: boolean; prefix?: string } = {}
): void {
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();

  for (const spec of specs) {
    if (spec.matrices.length === 0) continue;
    const subs = assets.extractSubMeshes(spec.bundle, spec.nodeName);
    for (const sub of subs) {
      const matKey = sub.material.name || sub.material.uuid;
      let bucket = buckets.get(matKey);
      if (!bucket) {
        bucket = { mat: sub.material, geos: [] };
        buckets.set(matKey, bucket);
      }

      // Convert template to non-indexed Float32 with consistent attributes
      const base = sub.geometry.index ? sub.geometry.toNonIndexed() : sub.geometry.clone();
      sub.geometry.dispose();
      if (!base.getAttribute('normal')) base.computeVertexNormals();
      if (!base.getAttribute('uv')) {
        base.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(base.getAttribute('position').count * 2), 2));
      }
      // Promote vertex color attribute to Float32 (if present) so mergeGeometries never mismatches UInt16/Float32!
      const colAttr = base.getAttribute('color');
      if (colAttr && (!(colAttr instanceof THREE.BufferAttribute) || !(colAttr.array instanceof Float32Array) || colAttr.normalized)) {
        const out = new Float32Array(colAttr.count * colAttr.itemSize);
        for (let i = 0; i < colAttr.count; i++) {
          out[i * colAttr.itemSize + 0] = colAttr.getX(i);
          out[i * colAttr.itemSize + 1] = colAttr.getY(i);
          out[i * colAttr.itemSize + 2] = colAttr.getZ(i);
          if (colAttr.itemSize > 3) out[i * colAttr.itemSize + 3] = colAttr.getW(i);
        }
        base.setAttribute('color', new THREE.BufferAttribute(out, colAttr.itemSize, false));
      }
      for (const a of Object.keys(base.attributes)) {
        if (a !== 'position' && a !== 'normal' && a !== 'uv' && a !== 'color') {
          base.deleteAttribute(a);
        }
      }

      for (const mat4 of spec.matrices) {
        const instGeo = base.clone();
        instGeo.applyMatrix4(mat4);
        bucket.geos.push(instGeo);
      }
      base.dispose();
    }
  }

  for (const [matKey, bucket] of buckets.entries()) {
    if (bucket.geos.length === 0) continue;
    // Align presence of 'color' attribute across all geos in this material bucket
    const hasColor = bucket.geos.some((g) => Boolean(g.getAttribute('color')));
    if (hasColor) {
      for (const g of bucket.geos) {
        if (!g.getAttribute('color')) {
          const n = g.getAttribute('position').count;
          const ones = new Float32Array(n * 4).fill(1);
          g.setAttribute('color', new THREE.BufferAttribute(ones, 4));
        }
      }
    }
    const merged = mergeGeometries(bucket.geos, false);
    bucket.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.name = `${opts.prefix ?? 'Static'}_${matKey}`;
    mesh.castShadow = opts.castShadow ?? false;
    mesh.receiveShadow = opts.receiveShadow ?? false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    disposables.push(merged);
  }
}

// =========================================================================
// PROCEDURAL ARCHITECTURAL TEXTURES (High-Contrast Retail Materiality!)
// =========================================================================
function drawPosMonitorCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: PosDisplayState
): void {
  const isAr = state.lang === 'ar';
  // Deep obsidian architectural OLED backdrop (zero bloom blowout!)
  ctx.fillStyle = '#0e131a';
  ctx.fillRect(0, 0, w, h);

  // Heritage bordeaux top bar + delicate champagne-gold bottom hairline
  ctx.fillStyle = '#7c1222';
  ctx.fillRect(0, 0, w, 64);
  ctx.fillStyle = '#d4b270';
  ctx.fillRect(0, 62, w, 2);

  ctx.fillStyle = '#faf6f0';
  ctx.font = isAr ? '800 28px "Cairo", sans-serif' : '800 25px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(isAr ? 'تازة • كاشير ٢' : 'TAZA • LANE 02', isAr ? w - 20 : 20, 33);

  const statusColor =
    state.status === 'done' ? '#15803d' : state.status === 'scanning' ? '#b45309' : '#1e293b';
  const statusText =
    state.status === 'done'
      ? isAr ? 'تم بنجاح' : 'PAID OK'
      : state.status === 'scanning'
      ? isAr ? 'جاري المسح' : 'SCANNING'
      : isAr ? 'جاهز' : 'READY';
  ctx.fillStyle = statusColor;
  ctx.beginPath();
  ctx.roundRect(isAr ? 18 : w - 148, 16, 130, 32, 16);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = isAr ? '700 17px "Cairo", sans-serif' : '700 15px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(statusText, isAr ? 83 : w - 83, 33);

  const visible = state.items.slice(-6);
  ctx.textBaseline = 'middle';
  if (visible.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = isAr ? '600 24px "Cairo", sans-serif' : '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isAr ? 'ضع السلة على السير...' : 'Place items on belt...', w / 2, 178);
  } else {
    visible.forEach((it, i) => {
      const y = 98 + i * 32;
      if (i === visible.length - 1) {
        ctx.fillStyle = 'rgba(212, 178, 112, 0.16)';
        ctx.fillRect(14, y - 14, w - 28, 28);
      }
      ctx.fillStyle = i === visible.length - 1 ? '#faf6f0' : '#cbd5e1';
      ctx.font = isAr ? '700 18px "Cairo", sans-serif' : '600 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = isAr ? 'right' : 'left';
      ctx.fillText(it.name.slice(0, 26), isAr ? w - 22 : 22, y);

      ctx.fillStyle = '#e5c687';
      ctx.font = '700 18px "IBM Plex Mono", monospace';
      ctx.textAlign = isAr ? 'left' : 'right';
      ctx.fillText(`${it.price} ${isAr ? 'ج.م' : 'EGP'}`, isAr ? 22 : w - 22, y);
    });
  }

  ctx.fillStyle = '#080b10';
  ctx.fillRect(0, h - 78, w, 78);
  ctx.fillStyle = 'rgba(212, 178, 112, 0.35)';
  ctx.fillRect(0, h - 78, w, 1.5);

  ctx.fillStyle = '#a8a29e';
  ctx.font = isAr ? '700 22px "Cairo", sans-serif' : '700 19px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillText(isAr ? 'الإجمالي' : 'TOTAL DUE', isAr ? w - 24 : 24, h - 38);

  ctx.fillStyle = '#34d399';
  ctx.font = '800 34px "IBM Plex Mono", monospace';
  ctx.textAlign = isAr ? 'left' : 'right';
  ctx.fillText(`${state.total.toLocaleString()} ${isAr ? 'ج.م' : 'EGP'}`, isAr ? 24 : w - 24, h - 38);
}

function createOakPlankTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9e6c42';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    const shade = ((y * 11) % 24) - 12;
    ctx.fillStyle = `rgb(${172 + shade}, ${122 + shade}, ${76 + shade})`;
    ctx.fillRect(0, y + 3, 512, 59);
    // Fine oak grain lines
    ctx.fillStyle = 'rgba(72, 42, 18, 0.14)';
    for (let g = 0; g < 9; g++) {
      ctx.fillRect(0, y + 6 + g * 6, 512, 1.5);
    }
    ctx.fillStyle = 'rgba(54, 30, 12, 0.42)';
    ctx.fillRect(0, y, 512, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createOakSlatWallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  // Deep charcoal acoustic felt backing between vertical oak slats!
  ctx.fillStyle = '#1c1f26';
  ctx.fillRect(0, 0, 512, 512);
  const slatPitch = 32;
  for (let x = 0; x < 512; x += slatPitch) {
    const v = ((x * 13) % 20) - 10;
    const g = ctx.createLinearGradient(x + 4, 0, x + 26, 0);
    g.addColorStop(0, `rgb(${150 + v}, ${104 + v}, ${64 + v})`);
    g.addColorStop(0.4, `rgb(${194 + v}, ${142 + v}, ${92 + v})`);
    g.addColorStop(1, `rgb(${134 + v}, ${92 + v}, ${56 + v})`);
    ctx.fillStyle = g;
    ctx.fillRect(x + 5, 0, 21, 512);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createPegboardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Luxury flagship matte graphite-slate steel backpanel (makes colorful packaging pop!)
  ctx.fillStyle = '#333c49';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle horizontal metallic panel seams
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  for (let y = 0; y < 256; y += 64) {
    ctx.fillRect(0, y, 256, 2);
  }
  // Ultra-fine realistic retail pegboard micro-perforations
  ctx.fillStyle = '#1b212b';
  for (let y = 8; y < 256; y += 16) {
    for (let x = 8; x < 256; x += 16) {
      ctx.beginPath();
      ctx.arc(x, y, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 3);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createSidewalkTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b95a3';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 128) {
    for (let x = 0; x < 512; x += 128) {
      const v = 196 + (((x * 3 + y * 5) % 14) - 7);
      ctx.fillStyle = `rgb(${v + 2}, ${v + 1}, ${v - 2})`;
      ctx.fillRect(x + 3, y + 3, 122, 122);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.strokeRect(x + 4, y + 4, 120, 120);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 2);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

function createSubwayTileTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const aC = document.createElement('canvas');
  aC.width = size;
  aC.height = size;
  const aCtx = aC.getContext('2d')!;
  aCtx.fillStyle = '#5b6676'; // Crisp charcoal architectural grout!
  aCtx.fillRect(0, 0, size, size);

  const bC = document.createElement('canvas');
  bC.width = size;
  bC.height = size;
  const bCtx = bC.getContext('2d')!;
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const tx = col * cw + off + 4;
      const ty = r * rh + 4;
      const tw = cw - 8;
      const th = rh - 8;
      const shade = 238 + ((r * 7 + col * 11) % 8);
      aCtx.fillStyle = `rgb(${shade}, ${shade + 1}, ${shade + 2})`;
      aCtx.fillRect(tx, ty, tw, th);
      // Beveled glossy rim highlight
      aCtx.fillStyle = 'rgba(255,255,255,0.55)';
      aCtx.fillRect(tx, ty, tw, 3);
      aCtx.fillStyle = 'rgba(100,116,139,0.22)';
      aCtx.fillRect(tx, ty + th - 3, tw, 3);

      bCtx.fillStyle = '#cccccc';
      bCtx.fillRect(tx, ty, tw, th);
      bCtx.fillStyle = '#f8f8f8';
      bCtx.fillRect(tx + 4, ty + 4, tw - 8, th - 8);
    }
  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 3);
    tex.anisotropy = Math.min(4, maxAnisotropy);
    return tex;
  };
  return { map: setup(aC, true), bumpMap: setup(bC, false) };
}

function createSoftAoRectTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 16, 64, 64, 64);
  grad.addColorStop(0, 'rgba(12, 18, 30, 0.88)');
  grad.addColorStop(0.62, 'rgba(12, 18, 30, 0.36)');
  grad.addColorStop(1, 'rgba(12, 18, 30, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Smooth banded contact AO strip placed beneath every shelf product row so nothing floats! */
function createShelfStripAoTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(10, 15, 25, 0.0)');
  grad.addColorStop(0.22, 'rgba(10, 15, 25, 0.65)');
  grad.addColorStop(0.45, 'rgba(10, 15, 25, 0.38)');
  grad.addColorStop(0.70, 'rgba(10, 15, 25, 0.72)');
  grad.addColorStop(0.92, 'rgba(10, 15, 25, 0.12)');
  grad.addColorStop(1.0, 'rgba(10, 15, 25, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  return new THREE.CanvasTexture(c);
}

/** 512x512 Luxury Fluted Architectural Smoked Oak (Albedo + Cylindrical Flute Relief Bump Map!) */
function createFlutedOakTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const aC = document.createElement('canvas');
  aC.width = size;
  aC.height = size;
  const aCtx = aC.getContext('2d')!;

  const bC = document.createElement('canvas');
  bC.width = size;
  bC.height = size;
  const bCtx = bC.getContext('2d')!;

  const flutes = 24;
  const pitch = size / flutes;
  for (let i = 0; i < flutes; i++) {
    const x = i * pitch;
    const tone = ((i * 19) % 18) - 9;

    // Warm smoked Milanese walnut-oak rounded vertical reed shading
    const g = aCtx.createLinearGradient(x, 0, x + pitch, 0);
    g.addColorStop(0.0, `rgb(${62 + tone}, ${42 + tone}, ${26 + tone})`);
    g.addColorStop(0.22, `rgb(${132 + tone}, ${90 + tone}, ${54 + tone})`);
    g.addColorStop(0.50, `rgb(${168 + tone}, ${118 + tone}, ${72 + tone})`);
    g.addColorStop(0.78, `rgb(${118 + tone}, ${80 + tone}, ${48 + tone})`);
    g.addColorStop(1.0, `rgb(${54 + tone}, ${36 + tone}, ${22 + tone})`);
    aCtx.fillStyle = g;
    aCtx.fillRect(x, 0, pitch + 0.5, size);

    // Subtle vertical oak grain fibers inside each flute
    aCtx.fillStyle = 'rgba(42, 24, 10, 0.14)';
    aCtx.fillRect(x + pitch * 0.35, 0, 1.2, size);
    aCtx.fillRect(x + pitch * 0.68, 0, 1.0, size);

    // True semicircular cylindrical flute height gradient for bump relief
    const bg = bCtx.createLinearGradient(x, 0, x + pitch, 0);
    bg.addColorStop(0.0, '#121212');
    bg.addColorStop(0.2, '#9a9a9a');
    bg.addColorStop(0.5, '#ffffff');
    bg.addColorStop(0.8, '#9a9a9a');
    bg.addColorStop(1.0, '#121212');
    bCtx.fillStyle = bg;
    bCtx.fillRect(x, 0, pitch + 0.5, size);
  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.anisotropy = Math.min(8, maxAnisotropy);
    return tex;
  };
  return { map: setup(aC, true), bumpMap: setup(bC, false) };
}

/** 512x512 Honed Dark Nero Marquina / Pietra-Grey Marble Countertop with delicate warm mineral veining */
function createCounterStoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b1a19';
  ctx.fillRect(0, 0, size, size);

  // Subtle organic dark marble clouding
  let s = 9012;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 34 + rand() * 88;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(62, 58, 54, 0.24)' : 'rgba(10, 10, 9, 0.32)');
    g.addColorStop(1, 'rgba(27, 26, 25, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Crisp delicate champagne-ivory Nero Marquina mineral veins
  for (let v = 0; v < 11; v++) {
    ctx.strokeStyle = v % 3 === 0 ? 'rgba(218, 198, 162, 0.28)' : 'rgba(218, 214, 206, 0.19)';
    ctx.lineWidth = v % 3 === 0 ? 1.6 : 1.0;
    ctx.beginPath();
    let vx = rand() * size;
    let vy = 0;
    ctx.moveTo(vx, vy);
    for (let step = 0; step < 14; step++) {
      vx += (rand() - 0.36) * 40;
      vy += size / 13;
      ctx.lineTo(vx, vy);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/** Crisp Glowing Contactless NFC Card Reader Display ("TAP TO PAY") */
function createCardTerminalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#07131d';
  ctx.fillRect(0, 0, 256, 320);

  // Subtle emerald/cyan glowing contactless header
  const grad = ctx.createLinearGradient(0, 0, 256, 180);
  grad.addColorStop(0, '#0f293a');
  grad.addColorStop(1, '#081a24');
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, 236, 186);

  // Glowing NFC contactless waves
  ctx.strokeStyle = '#38ef7d';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  for (let r = 18; r <= 54; r += 16) {
    ctx.beginPath();
    ctx.arc(128, 92, r, -Math.PI * 0.32, Math.PI * 0.32);
    ctx.stroke();
  }
  ctx.fillStyle = '#38ef7d';
  ctx.beginPath();
  ctx.arc(124, 92, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e0f7ff';
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TAP TO PAY', 128, 174);

  // Subtle illuminated keypad dots below
  ctx.fillStyle = '#1e3a4c';
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillRect(36 + col * 68, 214 + row * 30, 48, 20);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
