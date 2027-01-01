import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import gsap from 'gsap';
import {
  BLUEPRINT_CAMERA,
  CHECKOUT_CONFIG,
  DOLLHOUSE_CAMERA,
  findWaypointPath,
  SECTION_BY_ID,
  SECTIONS,
  STORE,
  STORE_WALK_BOUNDS,
  WALK_COLLIDERS,
  WAYPOINT_GRAPH,
  type SectionId,
} from '../data/blueprint';
import { RECIPE_BUNDLES, SKU_BY_ID, type ProductSku } from '../data/catalog';
import {
  computeCartSummary,
  SPEEDRUN_TARGETS,
  useMarketStore,
  type Language,
  type LightingMood,
  type NavMode,
  type QualityTier,
} from '../store/useMarketStore';
import { HeroAssetLibrary } from './assets/HeroAssetLoader';
import { SoundEngine } from './audio/SoundEngine';
import { BlueprintOverlay } from './blueprint/BlueprintMode';
import { LightingRig } from './lighting/LightingRig';
import { BilingualCanvasRegistry } from './packaging/CanvasRegistry';
import { buildPackagingAtlases, type PackagingAtlasBundle } from './packaging/PackagingAtlas';
import { CinematicPipeline } from './post/CinematicPipeline';
import { BasketController } from './products/BasketController';
import { ProductManager, type PlacedItemMeta } from './products/ProductManager';
import { PlanarFloorReflector } from './world/PlanarFloorReflector';
import { buildSkyAndStreetscape, type StreetscapeHandles } from './world/SkyAndStreetscape';
import { buildStoreWorld, type StoreHandles } from './world/StoreBuilder';
import { ViralMomentsRig } from './world/ViralMomentsRig';

export interface ProjectedTooltipData {
  visible: boolean;
  x: number;
  y: number;
  skuId: string | null;
}

export interface ProjectedPinPosition {
  id: SectionId;
  x: number;
  y: number;
  visible: boolean;
}

export interface EngineDomHooks {
  onTooltipMove?: (data: ProjectedTooltipData) => void;
  onPinsProject?: (pins: ProjectedPinPosition[]) => void;
}

/**
 * Decoupled Vanilla Three.js (r188) + GSAP (3.15) Supermarket 3D Engine
 * Zero React inside the 60fps loop; strictly uses THREE.Timer, PCFShadowMap, ACESFilmicToneMapping,
 * Baked GI Floor Lightmap, N8AO, Selective HDR Bloom, ARRI Grade, Planar Reflections, and Viral Moments Rig.
 */
export class SupermarketEngine {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sound = new SoundEngine();

  private readonly container: HTMLElement;
  private readonly timer = new THREE.Timer();
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2(99, 99);
  private readonly domHooks: EngineDomHooks;

  private lighting!: LightingRig;
  private assets = new HeroAssetLibrary();
  private canvasRegistry = new BilingualCanvasRegistry();
  private packagingAtlas!: PackagingAtlasBundle;
  private storeWorld!: StoreHandles;
  private streetscape!: StreetscapeHandles;
  private viralRig!: ViralMomentsRig;
  private products!: ProductManager;
  private basket!: BasketController;
  private blueprint!: BlueprintOverlay;
  private pipeline!: CinematicPipeline;
  private planarReflector!: PlanarFloorReflector;
  private unsubStore: (() => void) | null = null;
  private lastSceneDrawCalls = 0;

  // Cinematic shader tween proxies & scroll-to-dive accumulator
  private chromaProxy = { value: 0.00055 };
  private focusBlurProxy = { value: 0.0 };
  private reducedMotion = false;
  private scrollDiveAccum = 0;
  private speedrunLastWholeSec = 30;
  private speedrunClockLeft = 30;
  private speedrunClockElapsed = 0;

  // Walk mode floor click-to-walk reticle + damped inertia
  private walkReticle!: THREE.Mesh;
  private walkKeys = new Set<string>();
  private walkYaw = 0;
  private walkPitch = 0;
  private targetWalkYaw = 0;
  private targetWalkPitch = 0;
  private walkVelX = 0;
  private walkVelZ = 0;
  private walkPhase = 0;
  private walkPrevSin = 0;
  private isDraggingLook = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = false;

  // Pointer & hover state
  private pointerDirty = false;
  private pointerNx = 0;
  private pointerNy = 0;
  private parallaxX = 0;
  private parallaxY = 0;
  private hoveredMeta: PlacedItemMeta | null = null;

  // Camera state
  private currentWaypointId = 'front_left';
  private baseCamPos = new THREE.Vector3(...DOLLHOUSE_CAMERA.pos);
  private baseLookTarget = new THREE.Vector3(...DOLLHOUSE_CAMERA.target);
  private liveLookTarget = new THREE.Vector3(...DOLLHOUSE_CAMERA.target);
  private activeCameraTimeline: gsap.core.Timeline | null = null;
  private checkoutTimeline: gsap.core.Timeline | null = null;
  private checkoutBeltRunning = false;
  private checkoutFlyingMeshes: THREE.Object3D[] = [];
  private autopilotAbort = false;

  // Saved state before entering Live CAD Blueprint Mode
  private preBlueprintCamPos = new THREE.Vector3();
  private preBlueprintLookTarget = new THREE.Vector3();
  private preBlueprintFov = 52;
  private preBlueprintPhase: 'dollhouse' | 'shopping' = 'shopping';

  // Telemetry & zero-recompile adaptive FPS governor
  private fpsFrames = 0;
  private fpsAccum = 0;
  private lowFpsWindows = 0;
  private autoDowngrades = 0;
  private currentDprCap = 1.15;
  private hasInitialTelemetry = false;

  // Scratch vectors (0 per-frame heap allocations!)
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpPinVec = new THREE.Vector3();

  private disposed = false;

  constructor(container: HTMLElement, domHooks: EngineDomHooks = {}) {
    this.container = container;
    this.domHooks = domHooks;
    this.timer.connect(document);
    // Keep camera choreography true to wall-clock time even on software/low-FPS devices
    gsap.ticker.lagSmoothing(0);
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Auto-detect GPU tier (capped DPR 1.15 on Med for silky 60–120fps on integrated laptops & mobile!)
    const initialTier = detectInitialQualityTier();
    useMarketStore.getState().setQualityTier(initialTier);
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    this.currentDprCap = initialTier === 'high' ? 1.5 : initialTier === 'medium' ? (isCoarse ? 1.0 : 1.15) : 1.0;

    const w = container.clientWidth || window.innerWidth;
    const h = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.currentDprCap));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // r186+: PCFShadowMap is already soft!
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const aspect = w / h;
    // Far plane = 220m so our radius-94m procedural Rayleigh sky dome never clips from Dollhouse orbit!
    this.camera = new THREE.PerspectiveCamera(DOLLHOUSE_CAMERA.fov, aspect, 0.08, 220);
    this.camera.position.set(...DOLLHOUSE_CAMERA.pos);
    // MANDATORY in Three.js whenever camera has children (our 3D shopping basket!)
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.42;
    this.controls.minPolarAngle = 0.36;
    this.controls.maxPolarAngle = 1.28;
    this.controls.minDistance = 15;
    this.controls.maxDistance = 42;
    this.controls.target.set(...DOLLHOUSE_CAMERA.target);
    this.controls.update();

    // Real-time planar clearcoat terrazzo reflector (320px/every 3rd frame on Med = <0.5ms amortized!)
    this.planarReflector = new PlanarFloorReflector(initialTier === 'high' ? 512 : 320);
    this.planarReflector.setResolution(initialTier === 'high' ? 512 : 320, initialTier === 'high' ? 1 : 3);
    this.planarReflector.setEnabled(initialTier !== 'low');

    // Full Awwwards Cinematic Post-Processing Pipeline (Baked GI + Bloom + ARRI on Med; + N8AO on High)
    this.pipeline = new CinematicPipeline(this.renderer, this.scene, this.camera, w, h, initialTier);
    this.pipeline.setInteriorProfile(false);

    this.bindEvents();
  }

  public async init(): Promise<void> {
    const store = useMarketStore.getState();
    store.setLoading(5, 'Initializing studio lighting & shaders...');

    // 1. Lighting & dual procedural PMREM
    this.lighting = new LightingRig(this.scene, this.renderer);
    this.lighting.setQuality(store.qualityTier);

    // 2. Load all 9 Blender 5.3.1 Meshopt GLB bundles in parallel (~302 KB total!)
    await this.assets.loadAll((pct, label) => {
      store.setLoading(10 + Math.round(pct * 0.6), label);
    });

    // 3. Build Tier C High-DPI 40-SKU Packaging & ORM Atlases (~70ms)
    store.setLoading(72, 'Painting high-DPI retail packaging atlases...');
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.packagingAtlas = buildPackagingAtlases(maxAniso);

    // 4. Assemble Tier A Luxury Flagship Store + Baked GI Terrazzo Floor
    store.setLoading(80, 'Constructing Milanese flagship architecture...');
    this.storeWorld = buildStoreWorld(this.assets, this.canvasRegistry, maxAniso, this.planarReflector);
    this.scene.add(this.storeWorld.root);

    // 4b. Mount Procedural HDR Rayleigh Sky Dome + Sunlit Milanese Architectural Streetscape
    this.streetscape = buildSkyAndStreetscape();
    this.scene.add(this.streetscape.root);

    // 4c. Mount V4 Viral Living World Rig (Hinged Dairy Doors + Mist, Hanging Produce Scale, Cars, Steam, Checkout Bot!)
    this.viralRig = new ViralMomentsRig(this.scene, this.assets, this.sound);
    this.scene.add(this.viralRig.root);

    // 5. Stock 1,200+ Instanced Sculpted Products (Gable-Top Cartons, Tapered Cans, Blender Hero Displays!)
    store.setLoading(88, 'Stocking 8 departments with 1,200+ 3D products...');
    this.products = new ProductManager(this.assets, this.packagingAtlas);
    this.scene.add(this.products.root);

    // 6. Camera-mounted Blender 3D Shopping Basket + 8x5 Heightmap Bin-Packer
    this.basket = new BasketController(this.scene, this.camera, this.assets, this.products, this.sound);

    // 7. Upgrade #1: Live Interactive 3D CAD Architectural Blueprint Mode
    this.blueprint = new BlueprintOverlay(this.storeWorld.blueprintTargets);
    this.scene.add(this.blueprint.group);

    // 8. Walk Mode Click-to-Walk Floor Reticle Ring (Champagne-Gold luxury ring)
    const retGeo = new THREE.RingGeometry(0.18, 0.27, 36);
    const retMat = new THREE.MeshBasicMaterial({
      color: 0xd4b270,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.walkReticle = new THREE.Mesh(retGeo, retMat);
    this.walkReticle.rotation.x = -Math.PI / 2;
    this.walkReticle.position.y = 0.02;
    this.walkReticle.visible = false;
    this.scene.add(this.walkReticle);

    // 9. One-time static CubeCamera PMREM bake for fallback low-tier & clearcoat env reflections!
    store.setLoading(93, 'Baking architectural terrazzo reflections...');
    const wasPlanar = this.planarReflector.enabled;
    this.planarReflector.setEnabled(false);
    this.lighting.bakeFloorReflection(this.storeWorld.floorMesh, this.storeWorld.roofGroup);
    this.planarReflector.setEnabled(wasPlanar);

    // 10. Pre-warm GPU shader pipelines (zero stutter on frame 1!)
    store.setLoading(96, 'Pre-compiling WebGL 2 shaders...');
    this.lighting.requestShadowUpdate();
    await this.renderer.compileAsync(this.scene, this.camera);

    // React seamlessly to 360° Inspect Modal open/close for shallow-DOF focus pull
    this.unsubStore = useMarketStore.subscribe((state, prev) => {
      if (state.inspectedSkuId !== prev.inspectedSkuId) {
        this.setInspectFocus(Boolean(state.inspectedSkuId));
      }
    });

    // Wire imperative callbacks to Zustand HUD
    store.setEngineCallbacks({
      enterStore: () => this.enterStore('produce'),
      returnToDollhouse: () => this.returnToDollhouse(),
      goToSection: (id) => this.goToSection(id),
      setNavMode: (mode) => this.setNavMode(mode),
      toggleBlueprint: (enabled) => this.toggleBlueprint(enabled),
      setLightingMood: (mood) => this.setLightingMood(mood),
      setQualityTier: (tier) => this.setQualityTier(tier),
      setLanguage: (lang) => this.setLanguage(lang),
      setMuted: (muted) => this.setMuted(muted),
      addItemFromUI: (skuId) => this.addItemBySkuId(skuId),
      removeOneFromCart: (skuId) => this.removeOneFromCart(skuId),
      startCheckout: () => this.startCheckout(),
      skipCheckout: () => this.skipCheckout(),
      resetAndShopAgain: () => this.resetAndShopAgain(),
      runRecipeAutopilot: (bundleId) => this.runRecipeAutopilot(bundleId),
      cancelAutopilot: () => this.cancelAutopilot(),
      startSpeedrun: () => this.startSpeedrun(),
      cancelSpeedrun: () => this.cancelSpeedrun(),
    });

    // Expose read/debug hook for Visual QA automation
    (window as unknown as Record<string, unknown>).__TAZA_ENGINE__ = this;

    store.setLoading(100, 'Ready!');
    store.setPhase('dollhouse');
    this.renderer.setAnimationLoop(this.tick);
  }

  /** Provide a fresh standalone 3D mesh for the 360° Product Inspect Turntable Modal */
  public createInspectMesh(skuId: string): THREE.Object3D | null {
    const sku = SKU_BY_ID[skuId];
    if (!sku || !this.products) return null;
    return this.products.createSingleProductMesh(sku, 1.0);
  }

  /** Subtle optical chromatic-aberration pulse on cinema camera dives & scanner beats */
  private pulseChroma(peak = 0.0024, duration = 0.72): void {
    if (this.reducedMotion || !this.pipeline?.isActive()) return;
    gsap.killTweensOf(this.chromaProxy);
    const tl = gsap.timeline();
    tl.to(this.chromaProxy, {
      value: peak,
      duration: duration * 0.28,
      ease: 'power2.out',
      onUpdate: () => this.pipeline.setChroma(this.chromaProxy.value),
    });
    tl.to(this.chromaProxy, {
      value: 0.00055,
      duration: duration * 0.72,
      ease: 'power2.inOut',
      onUpdate: () => this.pipeline.setChroma(this.chromaProxy.value),
    });
  }

  /** Smooth marginal optical bokeh DOF focus pull (Checkout Theatre, 360° Inspect, Thermal Receipt) */
  private animateFocusBlur(target: number, duration = 0.65): void {
    if (!this.pipeline) return;
    gsap.killTweensOf(this.focusBlurProxy);
    gsap.to(this.focusBlurProxy, {
      value: target,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => this.pipeline.setFocusBlur(this.focusBlurProxy.value),
    });
  }

  /** Shallow-DOF + telephoto focus pull when opening the 360° Product Inspect Modal */
  private setInspectFocus(active: boolean): void {
    const store = useMarketStore.getState();
    if (store.phase !== 'shopping') return;
    this.animateFocusBlur(active ? 0.56 : 0.0, 0.45);
    gsap.to(this.camera, {
      fov: active ? 47.5 : 52,
      duration: 0.48,
      ease: 'power2.out',
      onUpdate: () => this.camera.updateProjectionMatrix(),
    });
  }

  // =========================================================================
  // STAGE 2: CINEMATIC ANTI-CLIP SPLINE DIVE THROUGH SLIDING GLASS DOORS
  // =========================================================================
  public enterStore(targetSection: SectionId = 'produce', fromAutopilot = false): Promise<void> {
    const store = useMarketStore.getState();
    if (store.phase === 'entering') return Promise.resolve();
    this.sound.unlock();
    if (!fromAutopilot) {
      this.cancelAutopilot();
    }

    if (store.blueprintOpen) {
      this.exitBlueprintVisuals();
    }

    store.setPhase('entering');
    store.setActiveSection(targetSection);
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.activeCameraTimeline?.kill();

    const p0 = this.camera.position.clone();
    const targetSec = SECTION_BY_ID[targetSection];
    const ex = STORE.entranceX;
    const dz = STORE.doorZ;

    // Anti-wall-clip safeguard: if orbiting behind the building, swing gracefully around front plaza!
    const posPts: THREE.Vector3[] = [p0];
    if (p0.z < dz + 1.5) {
      const sideX = p0.x >= 0 ? STORE.halfW + 4.5 : -STORE.halfW - 4.5;
      posPts.push(new THREE.Vector3(sideX, 8.5, dz + 7.5));
    }
    posPts.push(
      new THREE.Vector3(ex, 2.25, dz + 5.6),
      new THREE.Vector3(ex, 1.72, dz - 0.6),
      new THREE.Vector3(ex + 0.3, 1.70, dz - 5.2),
      new THREE.Vector3(...targetSec.camPos)
    );
    const posCurve = new THREE.CatmullRomCurve3(posPts, false, 'centripetal', 0.5);

    const lookPts = [
      this.controls.target.clone(),
      new THREE.Vector3(ex, 1.9, dz),
      new THREE.Vector3(ex - 1.5, 1.5, dz - 6.5),
      new THREE.Vector3(...targetSec.lookTarget),
    ];
    const lookCurve = new THREE.CatmullRomCurve3(lookPts, false, 'centripetal', 0.5);

    const dur = this.reducedMotion ? 0.55 : 2.35;

    return new Promise((resolve) => {
      const proxy = { u: 0 };
      const tl = gsap.timeline({
        onComplete: () => {
          this.baseCamPos.set(...targetSec.camPos);
          this.baseLookTarget.set(...targetSec.lookTarget);
          this.liveLookTarget.copy(this.baseLookTarget);
          this.currentWaypointId = targetSec.waypointNode;
          this.syncWalkOrientationFromCamera();
          this.lighting.focusSectionLight(targetSection);
          useMarketStore.getState().setPhase('shopping');
          resolve();
        },
      });
      this.activeCameraTimeline = tl;

      // Smooth FOV shift from architectural 40° maquette to immersive 52° interior
      tl.to(
        this.camera,
        {
          fov: 52,
          duration: dur * 0.85,
          ease: 'power2.inOut',
          onUpdate: () => this.camera.updateProjectionMatrix(),
        },
        0
      );

      // Glide along CatmullRom spline
      tl.to(
        proxy,
        {
          u: 1,
          duration: dur,
          ease: 'power2.inOut',
          onUpdate: () => {
            posCurve.getPoint(proxy.u, this.camera.position);
            lookCurve.getPoint(proxy.u, this.liveLookTarget);
            this.camera.lookAt(this.liveLookTarget);
          },
        },
        0
      );

      // Subtle cinema lens chromatic-aberration pulse during doorway glide
      tl.call(() => this.pulseChroma(0.0028, 0.85), undefined, dur * 0.24);

      // Open automatic sliding glass doors + green IR sensor + whoosh chime!
      tl.call(
        () => {
          this.sound.playSlidingDoors();
          this.sound.setAmbienceActive(true, false);
          this.storeWorld.slidingDoors.sensorMat.emissive.setHex(0x22c55e);
        },
        undefined,
        dur * 0.34
      );
      tl.to(
        this.storeWorld.slidingDoors.left.position,
        {
          x: STORE.entranceX - 0.74 - 1.25,
          duration: 0.72,
          ease: 'power2.out',
          onUpdate: () => this.lighting.requestShadowUpdate(),
        },
        dur * 0.34
      );
      tl.to(
        this.storeWorld.slidingDoors.right.position,
        {
          x: STORE.entranceX + 0.74 + 1.25,
          duration: 0.72,
          ease: 'power2.out',
        },
        dur * 0.34
      );

      // Seal roof seamlessly + swap PMREM studio -> interior + reveal Milanese streetscape & tighten N8AO!
      tl.call(
        () => {
          this.storeWorld.roofGroup.visible = true;
          this.storeWorld.roofGroup.position.y = 0.65;
          this.lighting.setInteriorState(true, 0.75);
          this.streetscape.setInteriorMode(true);
          this.pipeline.setInteriorProfile(true);
        },
        undefined,
        dur * 0.54
      );
      tl.to(
        this.storeWorld.roofGroup.position,
        {
          y: 0,
          duration: 0.68,
          ease: 'power2.out',
          onComplete: () => this.lighting.requestShadowUpdate(),
        },
        dur * 0.54
      );

      // Equip 3D shopping basket right before landing
      tl.call(() => this.basket.setEquipped(true, true), undefined, dur * 0.78);

      // Close glass doors softly behind shopper
      tl.to(
        this.storeWorld.slidingDoors.left.position,
        { x: STORE.entranceX - 0.74, duration: 0.85, ease: 'power2.inOut' },
        dur * 0.92
      );
      tl.to(
        this.storeWorld.slidingDoors.right.position,
        {
          x: STORE.entranceX + 0.74,
          duration: 0.85,
          ease: 'power2.inOut',
          onComplete: () => {
            this.storeWorld.slidingDoors.sensorMat.emissive.setHex(0x38bdf8);
          },
        },
        dur * 0.92
      );
    });
  }

  public returnToDollhouse(): void {
    this.cancelAutopilot();
    this.stopCheckoutPlayback();
    this.activeCameraTimeline?.kill();
    this.sound.playUiSwitch(false);
    this.sound.setAmbienceActive(false);

    const store = useMarketStore.getState();
    this.exitBlueprintVisuals();
    this.viralRig?.closeAllDairyDoors();
    store.resetSpeedrun();
    this.scrollDiveAccum = 0;
    store.setNavMode('rail');
    this.walkReticle.visible = false;
    this.basket.setEquipped(false, true);
    this.storeWorld.roofGroup.visible = false;
    this.streetscape.setInteriorMode(false);
    this.pipeline.setInteriorProfile(false);
    this.lighting.setCheckoutFocus(false);
    this.animateFocusBlur(0.0, 0.55);
    this.lighting.setInteriorState(false, 0.9);
    this.lighting.requestShadowUpdate();

    store.setPhase('dollhouse');

    gsap.to(this.camera, {
      fov: DOLLHOUSE_CAMERA.fov,
      duration: 1.0,
      ease: 'power2.inOut',
      onUpdate: () => this.camera.updateProjectionMatrix(),
    });
    gsap.to(this.camera.position, {
      x: DOLLHOUSE_CAMERA.pos[0],
      y: DOLLHOUSE_CAMERA.pos[1],
      z: DOLLHOUSE_CAMERA.pos[2],
      duration: 1.15,
      ease: 'power2.inOut',
    });
    gsap.to(this.controls.target, {
      x: DOLLHOUSE_CAMERA.target[0],
      y: DOLLHOUSE_CAMERA.target[1],
      z: DOLLHOUSE_CAMERA.target[2],
      duration: 1.15,
      ease: 'power2.inOut',
      onUpdate: () => this.camera.lookAt(this.controls.target),
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.autoRotate = true;
      },
    });
  }

  // =========================================================================
  // STAGE 3: ZERO-CLIP WAYPOINT GRAPH RAIL NAVIGATION
  // =========================================================================
  public goToSection(sectionId: SectionId, durationOverride?: number): Promise<void> {
    const store = useMarketStore.getState();
    if (store.phase === 'dollhouse') {
      return this.enterStore(sectionId);
    }

    // If Live CAD Blueprint Mode is open, exit it directly into the chosen aisle!
    if (store.blueprintOpen) {
      this.exitBlueprintVisuals();
      this.storeWorld.roofGroup.visible = true;
      this.basket.setEquipped(true, true);
      this.lighting.setInteriorState(true, 0.65);
    }

    this.streetscape.setInteriorMode(true);
    this.pipeline.setInteriorProfile(true);
    this.lighting.setCheckoutFocus(false);
    this.animateFocusBlur(0.0, 0.45);
    this.pulseChroma(0.0020, 0.62);

    if (store.navMode === 'walk') {
      store.setNavMode('rail');
      this.walkReticle.visible = false;
    }

    const sec = SECTION_BY_ID[sectionId];
    if (!sec) return Promise.resolve();
    store.setActiveSection(sectionId);
    this.lighting.focusSectionLight(sectionId);
    this.sound.playUiSwitch(true);

    if (sectionId !== 'dairy') {
      this.viralRig?.closeAllDairyDoors();
    }

    // Find open-corridor waypoint path via BFS (zero gondola clipping!)
    const startNode = this.findNearestWaypointId(this.camera.position);
    const graphPts = findWaypointPath(startNode, sec.waypointNode).map((p) => new THREE.Vector3(...p));

    const pts: THREE.Vector3[] = [this.camera.position.clone()];
    for (const gp of graphPts) {
      if (gp.distanceTo(pts[pts.length - 1]) > 0.7) {
        pts.push(gp);
      }
    }
    const endPos = new THREE.Vector3(...sec.camPos);
    if (endPos.distanceTo(pts[pts.length - 1]) > 0.4) {
      pts.push(endPos);
    } else {
      pts[pts.length - 1].copy(endPos);
    }

    const posCurve =
      pts.length >= 2
        ? new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5)
        : new THREE.LineCurve3(this.camera.position.clone(), endPos);

    const startLook = this.liveLookTarget.clone();
    const endLook = new THREE.Vector3(...sec.lookTarget);

    let pathLen = 0;
    for (let i = 1; i < pts.length; i++) pathLen += pts[i].distanceTo(pts[i - 1]);
    const dur = durationOverride ?? THREE.MathUtils.clamp(0.65 + pathLen * 0.068, 0.75, 1.75);

    this.activeCameraTimeline?.kill();
    const proxy = { u: 0 };

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          this.baseCamPos.copy(endPos);
          this.baseLookTarget.copy(endLook);
          this.liveLookTarget.copy(endLook);
          this.currentWaypointId = sec.waypointNode;
          this.syncWalkOrientationFromCamera();
          // WOW #1: Hinged Dairy glass door swings open with swirling volumetric cold chill mist!
          if (sectionId === 'dairy') {
            this.viralRig?.openDairyDoorForWorldX(8.8, true);
          }
          resolve();
        },
      });
      this.activeCameraTimeline = tl;

      tl.to(
        this.camera,
        {
          fov: 52,
          duration: Math.min(0.6, dur),
          ease: 'power2.out',
          onUpdate: () => this.camera.updateProjectionMatrix(),
        },
        0
      );

      tl.to(
        proxy,
        {
          u: 1,
          duration: dur,
          ease: 'power2.inOut',
          onUpdate: () => {
            posCurve.getPoint(proxy.u, this.camera.position);
            // Smooth look ahead then settle into ideal shelf framing
            const lookT = THREE.MathUtils.smoothstep(proxy.u, 0, 1);
            this.liveLookTarget.lerpVectors(startLook, endLook, lookT);
            this.camera.lookAt(this.liveLookTarget);
          },
        },
        0
      );
    });
  }

  private findNearestWaypointId(pos: THREE.Vector3): string {
    let bestId = this.currentWaypointId;
    let bestDist = Infinity;
    for (const node of Object.values(WAYPOINT_GRAPH)) {
      const d = Math.hypot(pos.x - node.pos[0], pos.z - node.pos[2]);
      if (d < bestDist) {
        bestDist = d;
        bestId = node.id;
      }
    }
    return bestId;
  }

  private exitBlueprintVisuals(): void {
    this.blueprint.setVisible(false);
    this.storeWorld.root.visible = true;
    this.products.root.visible = true;
    if (this.streetscape) this.streetscape.root.visible = true;
    if (this.viralRig) this.viralRig.root.visible = true;
    useMarketStore.getState().setBlueprintOpen(false);
  }

  // =========================================================================
  // UPGRADE #1: LIVE INTERACTIVE 3D CAD BLUEPRINT MODE ([M])
  // =========================================================================
  public toggleBlueprint(enabled: boolean): void {
    const store = useMarketStore.getState();
    if (store.phase !== 'dollhouse' && store.phase !== 'shopping') return;
    if (store.blueprintOpen === enabled) return;
    this.sound.playUiSwitch(enabled);
    this.activeCameraTimeline?.kill();

    if (enabled) {
      this.preBlueprintCamPos.copy(this.camera.position);
      this.preBlueprintLookTarget.copy(
        store.phase === 'dollhouse' ? this.controls.target : this.liveLookTarget
      );
      this.preBlueprintFov = this.camera.fov;
      this.preBlueprintPhase = store.phase;

      store.setBlueprintOpen(true);
      this.controls.enabled = false;
      this.controls.autoRotate = false;
      this.storeWorld.roofGroup.visible = false;
      this.storeWorld.root.visible = false;
      this.products.root.visible = false;
      this.streetscape.root.visible = false;
      if (this.viralRig) this.viralRig.root.visible = false;
      this.animateFocusBlur(0.0, 0.25);
      this.basket.setEquipped(false, false);
      this.walkReticle.visible = false;
      this.blueprint.setVisible(true);

      // Deep blueprint sky background
      const bpBg = new THREE.Color(0x061224);
      if (this.scene.background instanceof THREE.Color) {
        gsap.to(this.scene.background, { r: bpBg.r, g: bpBg.g, b: bpBg.b, duration: 0.65 });
      }
      gsap.to(this.camera, {
        fov: BLUEPRINT_CAMERA.fov,
        duration: 0.75,
        ease: 'power2.inOut',
        onUpdate: () => this.camera.updateProjectionMatrix(),
      });
      gsap.to(this.camera.position, {
        x: BLUEPRINT_CAMERA.pos[0],
        y: BLUEPRINT_CAMERA.pos[1],
        z: BLUEPRINT_CAMERA.pos[2],
        duration: 0.85,
        ease: 'power3.inOut',
      });
      gsap.to(this.liveLookTarget, {
        x: BLUEPRINT_CAMERA.target[0],
        y: BLUEPRINT_CAMERA.target[1],
        z: BLUEPRINT_CAMERA.target[2],
        duration: 0.85,
        ease: 'power3.inOut',
        onUpdate: () => this.camera.lookAt(this.liveLookTarget),
      });
    } else {
      this.exitBlueprintVisuals();
      this.lighting.setMood(store.lightingMood, 0.7);

      const restoringShopping = this.preBlueprintPhase === 'shopping';
      this.storeWorld.roofGroup.visible = restoringShopping;
      this.streetscape.setInteriorMode(restoringShopping);
      this.pipeline.setInteriorProfile(restoringShopping);
      if (restoringShopping) this.basket.setEquipped(true, true);

      gsap.to(this.camera, {
        fov: this.preBlueprintFov,
        duration: 0.7,
        ease: 'power2.inOut',
        onUpdate: () => this.camera.updateProjectionMatrix(),
      });
      gsap.to(this.camera.position, {
        x: this.preBlueprintCamPos.x,
        y: this.preBlueprintCamPos.y,
        z: this.preBlueprintCamPos.z,
        duration: 0.8,
        ease: 'power3.inOut',
      });
      gsap.to(this.liveLookTarget, {
        x: this.preBlueprintLookTarget.x,
        y: this.preBlueprintLookTarget.y,
        z: this.preBlueprintLookTarget.z,
        duration: 0.8,
        ease: 'power3.inOut',
        onUpdate: () => this.camera.lookAt(this.liveLookTarget),
        onComplete: () => {
          if (!restoringShopping) {
            this.controls.target.copy(this.preBlueprintLookTarget);
            this.controls.enabled = true;
            this.controls.autoRotate = true;
          }
        },
      });
    }
  }

  // =========================================================================
  // UPGRADE #2: HYBRID GUIDED RAIL <-> FREE-ROAM FIRST-PERSON / CLICK-TO-WALK
  // =========================================================================
  public setNavMode(mode: NavMode): void {
    const store = useMarketStore.getState();
    if (store.phase !== 'shopping') return;
    if (store.blueprintOpen) this.toggleBlueprint(false);
    this.sound.playUiSwitch(mode === 'walk');
    store.setNavMode(mode);

    if (mode === 'walk') {
      this.activeCameraTimeline?.kill();
      this.camera.position.y = 1.60;
      this.syncWalkOrientationFromCamera();
    } else {
      this.walkReticle.visible = false;
      this.goToSection(store.activeSection, 0.85);
    }
  }

  private syncWalkOrientationFromCamera(): void {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.walkYaw = Math.atan2(-dir.x, -dir.z);
    this.walkPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9)), -0.82, 0.72);
    this.targetWalkYaw = this.walkYaw;
    this.targetWalkPitch = this.walkPitch;
    this.walkVelX = 0;
    this.walkVelZ = 0;
  }

  private updateWalkMode(dt: number, elapsed: number): number {
    const speed = this.walkKeys.has('ShiftLeft') || this.walkKeys.has('ShiftRight') ? 5.0 : 3.4;
    let moveFwd = 0;
    let moveStrafe = 0;
    if (this.walkKeys.has('KeyW') || this.walkKeys.has('ArrowUp')) moveFwd += 1;
    if (this.walkKeys.has('KeyS') || this.walkKeys.has('ArrowDown')) moveFwd -= 1;
    if (this.walkKeys.has('KeyD') || this.walkKeys.has('ArrowRight')) moveStrafe += 1;
    if (this.walkKeys.has('KeyA') || this.walkKeys.has('ArrowLeft')) moveStrafe -= 1;

    // Silky damped drag-look inertia
    this.walkYaw = THREE.MathUtils.damp(this.walkYaw, this.targetWalkYaw, 14, dt);
    this.walkPitch = THREE.MathUtils.damp(this.walkPitch, this.targetWalkPitch, 14, dt);

    // Desired horizontal velocity with diagonal normalization + smooth inertia coast!
    let wantVx = 0;
    let wantVz = 0;
    if (moveFwd !== 0 || moveStrafe !== 0) {
      this.activeCameraTimeline?.kill();
      const invLen = 1 / Math.hypot(moveFwd, moveStrafe);
      const nf = moveFwd * invLen;
      const ns = moveStrafe * invLen;
      this.tmpFwd.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
      this.tmpRight.set(Math.cos(this.walkYaw), 0, -Math.sin(this.walkYaw));
      wantVx = (this.tmpFwd.x * nf + this.tmpRight.x * ns) * speed;
      wantVz = (this.tmpFwd.z * nf + this.tmpRight.z * ns) * speed;
    }

    this.walkVelX = THREE.MathUtils.damp(this.walkVelX, wantVx, 10, dt);
    this.walkVelZ = THREE.MathUtils.damp(this.walkVelZ, wantVz, 10, dt);

    const horizSpeed = Math.hypot(this.walkVelX, this.walkVelZ);
    let bob = 0;
    if (horizSpeed > 0.04) {
      this.moveWithAabbSlide(this.walkVelX * dt, this.walkVelZ * dt);
      this.walkPhase += dt * (4.2 + horizSpeed * 1.45);
      const curSin = Math.sin(this.walkPhase);
      bob = curSin * Math.min(0.024, horizSpeed * 0.0065);
      if (this.walkPrevSin >= 0 && curSin < 0 && horizSpeed > 0.75) {
        this.sound.playFootstep();
      }
      this.walkPrevSin = curSin;
      this.detectActiveSectionAt(this.camera.position.x, this.camera.position.z);
    } else if (!this.reducedMotion) {
      // Subtle organic Steadicam breathing when standing still
      bob = Math.sin(elapsed * 0.92) * 0.005;
    }

    // Apply smooth FPS yaw/pitch orientation
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 1.60 + bob, 12, dt);
    const lookDist = 4.0;
    this.liveLookTarget.set(
      this.camera.position.x - Math.sin(this.walkYaw) * Math.cos(this.walkPitch) * lookDist,
      this.camera.position.y + Math.sin(this.walkPitch) * lookDist,
      this.camera.position.z - Math.cos(this.walkYaw) * Math.cos(this.walkPitch) * lookDist
    );
    this.camera.lookAt(this.liveLookTarget);
    return bob;
  }

  private moveWithAabbSlide(dx: number, dz: number): void {
    const r = 0.48;
    const isBlocked = (x: number, z: number) => {
      if (
        x < STORE_WALK_BOUNDS.minX ||
        x > STORE_WALK_BOUNDS.maxX ||
        z < STORE_WALK_BOUNDS.minZ ||
        z > STORE_WALK_BOUNDS.maxZ
      ) {
        return true;
      }
      for (const box of WALK_COLLIDERS) {
        if (x > box.minX - r && x < box.maxX + r && z > box.minZ - r && z < box.maxZ + r) {
          return true;
        }
      }
      return false;
    };

    const nx = this.camera.position.x + dx;
    if (!isBlocked(nx, this.camera.position.z)) {
      this.camera.position.x = nx;
    }
    const nz = this.camera.position.z + dz;
    if (!isBlocked(this.camera.position.x, nz)) {
      this.camera.position.z = nz;
    }
  }

  private detectActiveSectionAt(x: number, z: number): void {
    let best: SectionId = useMarketStore.getState().activeSection;
    let bestDist = Infinity;
    for (const sec of SECTIONS) {
      const [minX, maxX, minZ, maxZ] = sec.zoneBounds;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const d = Math.hypot(x - cx, z - cz);
      if (d < bestDist) {
        bestDist = d;
        best = sec.id;
      }
    }
    if (best !== useMarketStore.getState().activeSection) {
      useMarketStore.getState().setActiveSection(best);
      this.lighting.focusSectionLight(best);
    }
  }

  // =========================================================================
  // CART & PRODUCT PICKING ACTIONS (with WOW #1 Dairy Door & WOW #2 Produce Scale!)
  // =========================================================================
  public addItemBySkuId(skuId: string, fromWorldPos?: THREE.Vector3): void {
    const sku = SKU_BY_ID[skuId];
    if (!sku) return;
    const store = useMarketStore.getState();
    store.addCartItem(skuId);
    const origin = fromWorldPos ?? this.products.getRepresentativeWorldPos(skuId);

    // WOW #1: Picking any Dairy item swings open the nearest frosted chiller door with cold mist!
    if (sku.sectionId === 'dairy') {
      this.viralRig?.openDairyDoorForWorldX(origin.x, true);
    }

    // WOW #2: Picking any Fresh Produce item weighs it LIVE on the hanging produce scale first!
    if (
      sku.sectionId === 'produce' &&
      !store.autopilotRunning &&
      store.phase === 'shopping' &&
      this.viralRig
    ) {
      const tempFruit = this.products.createSingleProductMesh(sku, 1.0);
      this.viralRig.weighProduceAndRelease(tempFruit, origin, sku, store.lang === 'ar', (launchPos) => {
        this.basket.tossProductIntoBasket(sku, launchPos);
      });
    } else {
      this.basket.tossProductIntoBasket(sku, origin);
    }

    // Check 30-Second Grocery Speedrun progress!
    if (store.speedrun.active && !store.speedrun.won && !store.speedrun.failed) {
      if (
        store.speedrun.targetSkuIds.includes(skuId) &&
        !store.speedrun.collectedSkuIds.includes(skuId)
      ) {
        const nextCollected = [...store.speedrun.collectedSkuIds, skuId];
        const allDone = store.speedrun.targetSkuIds.every((id) => nextCollected.includes(id));
        if (allDone) {
          store.setSpeedrun({
            active: false,
            won: true,
            timeLeft: this.speedrunClockLeft,
            elapsed: this.speedrunClockElapsed,
            collectedSkuIds: nextCollected,
          });
          this.sound.playSpeedrunWin();
          setTimeout(() => {
            if (useMarketStore.getState().phase === 'shopping') {
              this.startCheckout();
            }
          }, 950);
        } else {
          store.setSpeedrun({ collectedSkuIds: nextCollected });
          this.sound.playUiSwitch(true);
        }
      }
    }
  }

  public removeOneFromCart(skuId: string): void {
    useMarketStore.getState().removeCartItem(skuId);
    this.basket.removeOneItem(skuId);
    this.sound.playUiSwitch(false);
  }

  // =========================================================================
  // V4 VIRAL MINI-GAME: 30-SECOND GROCERY SPEEDRUN CHALLENGE!
  // =========================================================================
  public async startSpeedrun(): Promise<void> {
    this.sound.unlock();
    this.cancelAutopilot();
    this.stopCheckoutPlayback();
    this.basket.clearAllItems();

    const store = useMarketStore.getState();
    store.clearCart();
    this.speedrunLastWholeSec = 30;
    this.speedrunClockLeft = 30;
    this.speedrunClockElapsed = 0;
    store.setSpeedrun({
      active: false,
      won: false,
      failed: false,
      timeLeft: 30,
      elapsed: 0,
      targetSkuIds: [...SPEEDRUN_TARGETS],
      collectedSkuIds: [],
    });

    if (store.phase === 'dollhouse') {
      await this.enterStore('produce', true);
    } else if (store.phase !== 'shopping') {
      store.setPhase('shopping');
      this.basket.setEquipped(true, true);
      await this.goToSection('produce', 0.65);
    } else {
      await this.goToSection('produce', 0.55);
    }

    this.speedrunClockLeft = 30;
    this.speedrunClockElapsed = 0;
    this.speedrunLastWholeSec = 30;
    useMarketStore.getState().setSpeedrun({ active: true, timeLeft: 30, elapsed: 0 });
    this.sound.playSpeedrunTick(false);
  }

  public cancelSpeedrun(): void {
    useMarketStore.getState().resetSpeedrun();
  }

  // =========================================================================
  // UPGRADE #6: SMART "CHEF'S RECIPE BUNDLE" AUTO-SHOP AUTOPILOT TOUR!
  // =========================================================================
  public async runRecipeAutopilot(bundleId: string): Promise<void> {
    const bundle = RECIPE_BUNDLES.find((b) => b.id === bundleId);
    if (!bundle) return;
    this.sound.unlock();
    this.autopilotAbort = false;

    const store = useMarketStore.getState();
    store.resetSpeedrun();
    store.setActiveBundle(bundleId);
    store.setAutopilotRunning(true);

    if (store.phase === 'dollhouse') {
      const firstSku = SKU_BY_ID[bundle.skuIds[0]];
      await this.enterStore(firstSku?.sectionId ?? 'produce', true);
    }

    for (const skuId of bundle.skuIds) {
      if (this.autopilotAbort) break;
      const sku = SKU_BY_ID[skuId];
      if (!sku) continue;
      await this.goToSection(sku.sectionId, 0.72);
      if (this.autopilotAbort) break;
      await waitMs(160);
      if (this.autopilotAbort) break;
      this.addItemBySkuId(sku.id);
      await waitMs(480);
    }

    useMarketStore.getState().setAutopilotRunning(false);
    if (!this.autopilotAbort) {
      await waitMs(220);
      if (!this.autopilotAbort) {
        this.startCheckout();
      }
    }
  }

  public cancelAutopilot(): void {
    this.autopilotAbort = true;
    useMarketStore.getState().setAutopilotRunning(false);
  }

  // =========================================================================
  // STAGE 4 & 5: CHECKOUT THEATRE (CONVEYOR + RED LASER + LIVE 3D POS + BAGS + RECEIPT!)
  // =========================================================================
  public async startCheckout(): Promise<void> {
    const store = useMarketStore.getState();
    const summary = computeCartSummary(store.cart, store.activeBundleId);
    if (summary.itemCount === 0) return;

    this.cancelAutopilot();
    this.viralRig?.closeAllDairyDoors();
    if (store.blueprintOpen) {
      this.exitBlueprintVisuals();
    }
    this.walkReticle.visible = false;
    store.setCartDrawerOpen(false);
    store.setInspectedSkuId(null);
    store.setPhase('checkout');
    store.setNavMode('rail');
    this.products.setHovered(null);
    this.domHooks.onTooltipMove?.({ visible: false, x: 0, y: 0, skuId: null });

    // Cinema focus pull: reveal sunlit Milanese streetscape, pool warm pendant spotlight, marginal bokeh DOF!
    this.streetscape.setInteriorMode(true);
    this.pipeline.setInteriorProfile(true);
    this.lighting.setCheckoutFocus(true);
    this.pulseChroma(0.0024, 0.8);
    this.animateFocusBlur(0.36, 0.9);

    // Flatten every picked unit for the belt parade
    const flatSkus: ProductSku[] = [];
    summary.entries.forEach(({ sku, qty }) => {
      for (let i = 0; i < qty; i++) flatSkus.push(sku);
    });

    store.setCheckoutLive({
      scannedCount: 0,
      totalCount: flatSkus.length,
      liveTotal: 0,
      lastScannedName: '',
    });
    this.storeWorld.updatePosDisplay({
      lang: store.lang,
      items: [],
      total: 0,
      status: 'ready',
    });

    // 1. Glide camera smoothly to Hero Checkout Lane #2 looking toward sunlit Milanese streetscape
    this.activeCameraTimeline?.kill();
    const startNode = this.findNearestWaypointId(this.camera.position);
    const graphPts = findWaypointPath(startNode, CHECKOUT_CONFIG.waypointNode).map(
      (p) => new THREE.Vector3(...p)
    );
    const pts = [this.camera.position.clone(), ...graphPts, new THREE.Vector3(...CHECKOUT_CONFIG.camPos)];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    const startLook = this.liveLookTarget.clone();
    const endLook = new THREE.Vector3(...CHECKOUT_CONFIG.lookTarget);

    await new Promise<void>((resolve) => {
      const p = { u: 0 };
      const tl = gsap.timeline({ onComplete: () => resolve() });
      this.activeCameraTimeline = tl;
      tl.to(
        this.camera,
        {
          fov: 45,
          duration: 1.15,
          ease: 'power2.inOut',
          onUpdate: () => this.camera.updateProjectionMatrix(),
        },
        0
      );
      tl.to(
        p,
        {
          u: 1,
          duration: 1.25,
          ease: 'power2.inOut',
          onUpdate: () => {
            curve.getPoint(p.u, this.camera.position);
            this.liveLookTarget.lerpVectors(startLook, endLook, THREE.MathUtils.smoothstep(p.u, 0, 1));
            this.camera.lookAt(this.liveLookTarget);
          },
        },
        0
      );
    });

    if (useMarketStore.getState().phase !== 'checkout') return;

    // 2. Place 3D shopping basket onto the checkout loading deck via scene.attach()!
    await this.basket.placeOnCheckoutDeck(CHECKOUT_CONFIG.basketDeckPos);
    if (useMarketStore.getState().phase !== 'checkout') return;

    // 3. Start rubber conveyor belt + motor hum + parade every item across red barcode laser!
    this.checkoutBeltRunning = true;
    this.sound.setConveyorRunning(true);

    const tl = gsap.timeline({
      onComplete: () => {
        this.finishCheckoutToReceipt();
      },
    });
    this.checkoutTimeline = tl;

    const stagger = flatSkus.length > 8 ? 0.38 : 0.62;
    const beltStart = new THREE.Vector3(...CHECKOUT_CONFIG.beltStart);
    const scannerPos = new THREE.Vector3(...CHECKOUT_CONFIG.scannerPos);
    const beltEnd = new THREE.Vector3(...CHECKOUT_CONFIG.beltEnd);
    const scannedPosList: { name: string; price: number }[] = [];
    let runningTotal = 0;

    flatSkus.forEach((sku, idx) => {
      const t0 = idx * stagger;
      const bagIdx = idx < 5 ? 0 : 1;
      const bagWorld = new THREE.Vector3(...CHECKOUT_CONFIG.bagPositions[bagIdx]);
      const bagTarget = new THREE.Vector3(
        bagWorld.x + ((idx % 3) - 1) * 0.04,
        bagWorld.y + 0.14 + Math.floor(idx / 4) * 0.05,
        bagWorld.z
      );

      // Remove from basket visual & spawn on belt!
      const beltItem = this.products.createSingleProductMesh(sku, 0.92);
      beltItem.visible = false;
      this.scene.add(beltItem);
      this.checkoutFlyingMeshes.push(beltItem);

      const startPos = new THREE.Vector3(
        CHECKOUT_CONFIG.basketDeckPos[0],
        CHECKOUT_CONFIG.basketDeckPos[1] + 0.14,
        CHECKOUT_CONFIG.basketDeckPos[2]
      );

      // Hop from basket onto belt entry (0.32s)
      const hopIn = { u: 0 };
      tl.call(
        () => {
          beltItem.visible = true;
          beltItem.position.copy(startPos);
          // Hide one packed item inside basket as it unpacks
          const bItem = this.basket.packedItems[idx];
          if (bItem) bItem.mesh.visible = false;
          this.sound.playGrabPop();
        },
        undefined,
        t0
      );
      tl.to(
        hopIn,
        {
          u: 1,
          duration: 0.30,
          ease: 'power1.inOut',
          onUpdate: () => {
            beltItem.position.lerpVectors(startPos, beltStart, hopIn.u);
            beltItem.position.y += 4 * hopIn.u * (1 - hopIn.u) * 0.24;
          },
        },
        t0
      );

      // Slide along conveyor belt directly over red barcode scanner (0.78s)
      tl.to(
        beltItem.position,
        {
          x: scannerPos.x,
          y: scannerPos.y + 0.02,
          z: scannerPos.z,
          duration: 0.78,
          ease: 'none',
        },
        t0 + 0.30
      );

      // EXACT SCAN BEAT: Red laser flash + 2720 Hz BEEP + Bot Nod + Live 3D POS redraw!
      tl.call(
        () => {
          const lang = useMarketStore.getState().lang;
          const label = lang === 'ar' ? sku.nameAr : sku.nameEn;
          runningTotal += sku.price;
          scannedPosList.push({ name: label, price: sku.price });

          this.sound.playScannerBeep();
          this.lighting.flashScannerAt(CHECKOUT_CONFIG.scannerPos);
          this.viralRig?.botReactToScan();
          this.pulseChroma(0.0014, 0.24);
          this.storeWorld.laserRig.uniforms.uScanPulse.value = 1.0;
          gsap.to(this.storeWorld.laserRig.uniforms.uScanPulse, {
            value: 0,
            duration: 0.22,
            ease: 'power2.out',
          });
          this.storeWorld.updatePosDisplay({
            lang,
            items: [...scannedPosList],
            total: runningTotal,
            status: 'scanning',
          });
          useMarketStore.getState().setCheckoutLive({
            scannedCount: scannedPosList.length,
            liveTotal: runningTotal,
            lastScannedName: label,
          });
        },
        undefined,
        t0 + 1.08
      );

      // Continue to belt end (0.24s) then hop into Kraft Paper Bag (0.36s)!
      tl.to(
        beltItem.position,
        {
          x: beltEnd.x,
          y: beltEnd.y + 0.02,
          z: beltEnd.z,
          duration: 0.24,
          ease: 'none',
        },
        t0 + 1.08
      );

      const hopBag = { u: 0 };
      tl.to(
        hopBag,
        {
          u: 1,
          duration: 0.36,
          ease: 'power1.inOut',
          onUpdate: () => {
            beltItem.position.lerpVectors(beltEnd, bagTarget, hopBag.u);
            beltItem.position.y += 4 * hopBag.u * (1 - hopBag.u) * 0.34;
            beltItem.rotation.y = hopBag.u * Math.PI * 0.8;
          },
          onComplete: () => {
            // Tactile Kraft Paper Bag squash-stretch + crinkle sound!
            this.sound.playKraftCrinkle();
            const bagObj = this.storeWorld.kraftBags[bagIdx];
            if (bagObj) {
              gsap.killTweensOf(bagObj.scale);
              bagObj.scale.set(1.13, 0.92, 1.13);
              gsap.to(bagObj.scale, {
                x: 1.05,
                y: 1.05,
                z: 1.05,
                duration: 0.32,
                ease: 'elastic.out(1.2, 0.45)',
              });
            }
          },
        },
        t0 + 1.32
      );
    });
  }

  public skipCheckout(): void {
    this.finishCheckoutToReceipt();
  }

  private finishCheckoutToReceipt(): void {
    this.stopCheckoutPlayback();
    this.viralRig?.botCelebrateCheckout();
    const store = useMarketStore.getState();
    const summary = computeCartSummary(store.cart, store.activeBundleId);
    const items = summary.entries.map((e) => ({
      name: store.lang === 'ar' ? e.sku.nameAr : e.sku.nameEn,
      price: e.sku.price * e.qty,
    }));
    this.storeWorld.updatePosDisplay({
      lang: store.lang,
      items,
      total: summary.total,
      status: 'done',
    });
    store.setCheckoutLive({
      scannedCount: summary.itemCount,
      totalCount: summary.itemCount,
      liveTotal: summary.total,
    });
    this.animateFocusBlur(0.68, 0.72);
    this.sound.setAmbienceActive(true, true); // Duck store ambiance -6dB for receipt finale
    this.sound.playReceiptPrint();
    store.setPhase('receipt');
  }

  private stopCheckoutPlayback(): void {
    this.checkoutTimeline?.kill();
    this.checkoutTimeline = null;
    this.checkoutBeltRunning = false;
    this.sound.setConveyorRunning(false);
    this.checkoutFlyingMeshes.forEach((m) => m.removeFromParent());
    this.checkoutFlyingMeshes = [];
  }

  public resetAndShopAgain(): void {
    this.stopCheckoutPlayback();
    this.lighting.setCheckoutFocus(false);
    this.animateFocusBlur(0.0, 0.55);
    this.basket.clearAllItems();
    useMarketStore.getState().clearCart();
    useMarketStore.getState().resetSpeedrun();
    useMarketStore.getState().setPhase('shopping');
    this.sound.setAmbienceActive(true, false);
    this.basket.setEquipped(true, true);
    this.goToSection('produce', 1.15);
  }

  // =========================================================================
  // SETTINGS: LIGHTING MOOD, BILINGUAL 3D TEXTURES, QUALITY TIER, AUDIO
  // =========================================================================
  public setLightingMood(mood: LightingMood): void {
    useMarketStore.getState().setLightingMood(mood);
    this.sound.playUiSwitch(true);
    if (!useMarketStore.getState().blueprintOpen) {
      this.lighting.setMood(mood, 1.1);
    }
    this.streetscape?.setMood(mood, 1.1);
    this.pipeline?.setMoodWarmth(mood === 'golden' ? 1.48 : mood === 'night' ? 0.58 : 1.0);
    // Boost emissive signage glow in Golden Hour & Night Market!
    const boost = mood === 'night' ? 1.55 : mood === 'golden' ? 1.15 : 1.0;
    this.storeWorld.emissiveSignMaterials.forEach((m) => {
      if (m.userData.baseEmissive === undefined) {
        m.userData.baseEmissive = m.emissiveIntensity;
      }
      gsap.to(m, { emissiveIntensity: m.userData.baseEmissive * boost, duration: 0.9 });
    });
  }

  public setLanguage(lang: Language): void {
    useMarketStore.getState().setLang(lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    // Upgrade #4: Refresh EVERY 3D CanvasTexture live (storefront, banners, POS screen)!
    this.canvasRegistry.setLanguage(lang);
    this.sound.playUiSwitch(true);
  }

  public setQualityTier(tier: QualityTier): void {
    useMarketStore.getState().setQualityTier(tier);
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    this.currentDprCap = tier === 'high' ? 1.5 : tier === 'medium' ? (isCoarse ? 1.0 : 1.15) : 1.0;
    const pr = Math.min(window.devicePixelRatio || 1, this.currentDprCap);
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(pr);
    this.pipeline.applyQuality(tier);
    this.pipeline.setSize(w, h, pr);
    this.planarReflector.setResolution(tier === 'high' ? 512 : 320, tier === 'high' ? 1 : 3);
    this.planarReflector.setEnabled(tier !== 'low');
    this.lighting.setQuality(tier);
  }

  public setMuted(muted: boolean): void {
    useMarketStore.getState().setMuted(muted);
    this.sound.setMuted(muted);
  }

  // =========================================================================
  // INPUT HANDLING & RAYCASTING (Layer 1 Products, Layer 2 Floor, Layer 3 Blueprint)
  // =========================================================================
  private bindEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
  }

  /** WOW #4: Smooth Scroll-to-Dive entry from the Dollhouse maquette straight through the sliding doors */
  private onWheel = (e: WheelEvent) => {
    const store = useMarketStore.getState();
    if (store.phase !== 'dollhouse' || store.blueprintOpen) return;

    // 1. Zooming all the way in close to the storefront glides straight through the doors!
    if (e.deltaY < -8) {
      const camDist = this.camera.position.distanceTo(this.controls.target);
      if (camDist < 17.0) {
        this.scrollDiveAccum = 0;
        this.enterStore('produce');
        return;
      }
    }

    // 2. Deliberate scroll-down gesture (~3-4 notches) launches the FPV doorway dive!
    if (e.deltaY > 0) {
      this.scrollDiveAccum += Math.min(e.deltaY, 150);
      if (this.scrollDiveAccum >= 340) {
        this.scrollDiveAccum = 0;
        this.enterStore('produce');
      }
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNx = this.pointerNdc.x;
    this.pointerNy = this.pointerNdc.y;
    this.pointerDirty = true;

    const store = useMarketStore.getState();
    if (this.isDraggingLook && store.phase === 'shopping' && store.navMode === 'walk') {
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.targetWalkYaw -= dx * 0.0044;
      this.targetWalkPitch = THREE.MathUtils.clamp(this.targetWalkPitch - dy * 0.0038, -0.82, 0.72);
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.sound.unlock();
    const store = useMarketStore.getState();
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragMoved = false;

    if (store.phase === 'shopping' && store.navMode === 'walk' && !store.blueprintOpen) {
      this.isDraggingLook = true;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const wasDragging = this.dragMoved;
    this.isDraggingLook = false;
    this.dragMoved = false;
    if (e.button !== 0 || wasDragging) return;
    if (e.target !== this.renderer.domElement) return;

    const store = useMarketStore.getState();

    // 1. Live CAD Blueprint Mode click -> dive directly into clicked department!
    if (store.blueprintOpen) {
      this.raycaster.layers.set(3);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObjects(this.blueprint.zonePickables, false);
      if (hits.length > 0) {
        const secId = hits[0].object.userData.sectionId as SectionId | undefined;
        if (secId) this.goToSection(secId);
      }
      return;
    }

    if (store.phase !== 'shopping') return;

    // 2. Product Pick Click (Layer 1 priority!)
    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const prodHits = this.raycaster.intersectObjects(this.products.pickables, false);
    if (prodHits.length > 0 && prodHits[0].distance < 9.5) {
      const meta = this.products.resolveIntersection(prodHits[0]);
      if (meta) {
        this.addItemBySkuId(meta.sku.id, prodHits[0].point.clone());
        return;
      }
    }

    // 3. Click-to-Walk Floor Gliding in Walk Mode (Layer 2)
    if (store.navMode === 'walk') {
      this.raycaster.layers.set(2);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const floorHits = this.raycaster.intersectObject(this.storeWorld.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        const tx = THREE.MathUtils.clamp(pt.x, STORE_WALK_BOUNDS.minX, STORE_WALK_BOUNDS.maxX);
        const tz = THREE.MathUtils.clamp(pt.z, STORE_WALK_BOUNDS.minZ, STORE_WALK_BOUNDS.maxZ);
        const dist = Math.hypot(tx - this.camera.position.x, tz - this.camera.position.z);
        if (dist > 0.35 && dist < 14) {
          this.activeCameraTimeline?.kill();
          const tl = gsap.timeline({
            onUpdate: () => this.detectActiveSectionAt(this.camera.position.x, this.camera.position.z),
          });
          this.activeCameraTimeline = tl;
          tl.to(this.camera.position, {
            x: tx,
            z: tz,
            duration: THREE.MathUtils.clamp(dist / 3.8, 0.35, 1.4),
            ease: 'power2.out',
          });
        }
      }
    }
  };

  /** Right-click any hovered product -> opens Upgrade #3: 360° 3D Product Inspect Modal! */
  private onContextMenu = (e: MouseEvent) => {
    const store = useMarketStore.getState();
    if (store.phase === 'shopping' && this.hoveredMeta) {
      e.preventDefault();
      store.setInspectedSkuId(this.hoveredMeta.sku.id);
      this.sound.playUiSwitch(true);
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.walkKeys.add(e.code);
    const store = useMarketStore.getState();
    if (store.inspectedSkuId && e.code === 'Escape') {
      store.setInspectedSkuId(null);
      return;
    }
    if (e.code === 'KeyM' && (store.phase === 'dollhouse' || store.phase === 'shopping')) {
      this.toggleBlueprint(!store.blueprintOpen);
      return;
    }
    if (e.code === 'KeyF' && store.phase === 'shopping') {
      this.setNavMode(store.navMode === 'walk' ? 'rail' : 'walk');
      return;
    }
    if (e.code === 'KeyC' && store.phase === 'shopping') {
      this.startCheckout();
      return;
    }
    if (store.phase === 'shopping' && store.navMode === 'rail' && !store.blueprintOpen) {
      const idx = SECTIONS.findIndex((s) => s.id === store.activeSection);
      if (e.code === 'ArrowRight') {
        this.goToSection(SECTIONS[(idx + 1) % SECTIONS.length].id);
      } else if (e.code === 'ArrowLeft') {
        this.goToSection(SECTIONS[(idx - 1 + SECTIONS.length) % SECTIONS.length].id);
      } else if (e.code.startsWith('Digit')) {
        const n = Number(e.code.replace('Digit', '')) - 1;
        if (n >= 0 && n < SECTIONS.length) this.goToSection(SECTIONS[n].id);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.walkKeys.delete(e.code);
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pr = Math.min(window.devicePixelRatio || 1, this.currentDprCap);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.pipeline?.setSize(w, h, pr);
  };

  // =========================================================================
  // MAIN 60 FPS ANIMATION LOOP (THREE.Timer, Zero Heap Allocations)
  // =========================================================================
  private tick = () => {
    if (this.disposed) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const elapsed = this.timer.getElapsed();
    const store = useMarketStore.getState();

    // 1. Update Controls / Editorial Steadicam Parallax / Free-Roam Damped Walk
    let walkBob = 0;
    if (store.phase === 'dollhouse' && !store.blueprintOpen) {
      this.controls.update();
    } else if (store.phase === 'shopping' && !store.blueprintOpen) {
      if (store.navMode === 'walk') {
        walkBob = this.updateWalkMode(dt, elapsed);
      } else if (!this.activeCameraTimeline?.isActive()) {
        // Editorial damped mouse parallax + subtle organic Steadicam breathing sway
        this.parallaxX = THREE.MathUtils.damp(this.parallaxX, this.pointerNx * 0.13, 5, dt);
        this.parallaxY = THREE.MathUtils.damp(this.parallaxY, this.pointerNy * 0.055, 5, dt);
        const breathX = this.reducedMotion ? 0 : Math.sin(elapsed * 0.82) * 0.009;
        const breathY = this.reducedMotion ? 0 : Math.cos(elapsed * 0.56) * 0.006;
        this.camera.position.set(
          this.baseCamPos.x + this.parallaxX + breathX,
          this.baseCamPos.y + this.parallaxY + breathY,
          this.baseCamPos.z
        );
        this.liveLookTarget.set(
          this.baseLookTarget.x + this.parallaxX * 0.45 + breathX * 0.5,
          this.baseLookTarget.y + this.parallaxY * 0.35 + breathY * 0.5,
          this.baseLookTarget.z
        );
        this.camera.lookAt(this.liveLookTarget);
      }
    }

    // Keep procedural HDR sky dome anchored at infinity around viewer
    if (this.streetscape) {
      this.streetscape.skyMesh.position.copy(this.camera.position);
      this.streetscape.update(elapsed);
    }

    // 2. Update Shaders, Viral Living Systems, Basket Sway & Blueprint Beacon
    this.products.update(elapsed);
    this.viralRig?.update(dt, elapsed);
    if (this.scrollDiveAccum > 0) {
      this.scrollDiveAccum = Math.max(0, this.scrollDiveAccum - dt * 240);
    }
    this.storeWorld.laserRig.uniforms.uTime.value = elapsed;
    if (this.checkoutBeltRunning) {
      this.storeWorld.conveyorUniforms.uBeltOffset.value += dt * 4.8;
    }
    this.basket.update(dt, this.pointerNx, this.pointerNy, walkBob);
    this.blueprint.update(elapsed, this.camera.position);

    // 2b. Step 30-Second Grocery Speedrun Countdown (smooth local clock, 10Hz React sync)
    if (store.speedrun.active && !store.speedrun.won && !store.speedrun.failed && store.phase === 'shopping') {
      this.speedrunClockLeft = Math.max(0, this.speedrunClockLeft - dt);
      this.speedrunClockElapsed = Math.min(30, this.speedrunClockElapsed + dt);
      const whole = Math.ceil(this.speedrunClockLeft);
      if (whole < this.speedrunLastWholeSec && whole > 0) {
        this.speedrunLastWholeSec = whole;
        if (whole <= 10) this.sound.playSpeedrunTick(whole <= 5);
      }
      if (this.speedrunClockLeft <= 0) {
        store.setSpeedrun({
          active: false,
          failed: true,
          timeLeft: 0,
          elapsed: 30,
        });
        this.sound.playUiSwitch(false);
      } else if (Math.floor(this.speedrunClockLeft * 10) !== Math.floor(store.speedrun.timeLeft * 10)) {
        store.setSpeedrun({
          timeLeft: this.speedrunClockLeft,
          elapsed: this.speedrunClockElapsed,
        });
      }
    }

    // 3. Throttled Dirty-Flag Raycast (max 1/frame, zero allocations!)
    if (this.pointerDirty && !this.isDraggingLook) {
      this.pointerDirty = false;
      this.runHoverRaycast(store);
    }

    // 4. Project Hovered Product Tooltip & Dollhouse/Blueprint 3D Department Pins
    this.projectDomOverlays(store);

    // 4b. Real-Time Planar Clearcoat Terrazzo Floor Reflections (Med & High tiers!)
    if (!store.blueprintOpen && this.planarReflector.enabled && store.phase !== 'loading') {
      this.planarReflector.update(
        this.renderer,
        this.scene,
        this.camera,
        this.storeWorld.floorMesh,
        [this.storeWorld.stagePlane, this.basket.basketGroup]
      );
    }

    // 5. Render Frame (Full N8AO + Selective HDR Bloom + ACES + ARRI Grade on Med & High; direct render on Low/Blueprint!)
    if (this.pipeline.isActive() && !store.blueprintOpen) {
      this.pipeline.render(elapsed);
      this.lastSceneDrawCalls = this.pipeline.lastSceneDrawCalls;
    } else {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
    }

    if (!this.hasInitialTelemetry) {
      this.hasInitialTelemetry = true;
      store.setTelemetry(60, this.lastSceneDrawCalls);
    } else if (this.lastSceneDrawCalls !== store.drawCalls) {
      store.setTelemetry(store.fps, this.lastSceneDrawCalls);
    }

    // 6. Rolling FPS Telemetry & Zero-Recompile Adaptive Governor
    this.fpsFrames++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 1.0) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      const calls = this.lastSceneDrawCalls;
      store.setTelemetry(fps, calls);

      if (fps < 46 && this.autoDowngrades < 2 && this.currentDprCap > 1.0) {
        this.lowFpsWindows++;
        if (this.lowFpsWindows >= 2) {
          this.lowFpsWindows = 0;
          this.autoDowngrades++;
          this.currentDprCap = Math.max(1.0, this.currentDprCap - 0.25);
          const pr = Math.min(window.devicePixelRatio || 1, this.currentDprCap);
          const w = this.container.clientWidth || window.innerWidth;
          const h = Math.max(1, this.container.clientHeight || window.innerHeight);
          this.renderer.setPixelRatio(pr);
          this.pipeline.setSize(w, h, pr);
        }
      } else {
        this.lowFpsWindows = 0;
      }
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }
  };

  private runHoverRaycast(store: ReturnType<typeof useMarketStore.getState>): void {
    const canvasEl = this.renderer.domElement;

    if (store.blueprintOpen) {
      this.raycaster.layers.set(3);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObjects(this.blueprint.zonePickables, false);
      const zoneId = hits.length > 0 ? (hits[0].object.userData.sectionId as SectionId) : null;
      this.blueprint.setHoveredZone(zoneId);
      canvasEl.style.cursor = zoneId ? 'pointer' : 'default';
      return;
    }

    if (store.phase !== 'shopping' || store.inspectedSkuId || store.cartDrawerOpen) {
      if (this.hoveredMeta) {
        this.hoveredMeta = null;
        this.products.setHovered(null);
        store.setHoveredSkuId(null);
      }
      this.walkReticle.visible = false;
      canvasEl.style.cursor = store.phase === 'dollhouse' ? 'grab' : 'default';
      return;
    }

    // Layer 1: Product Hover Raycast
    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.products.pickables, false);
    if (hits.length > 0 && hits[0].distance < 9.5) {
      const meta = this.products.resolveIntersection(hits[0]);
      if (meta) {
        if (this.hoveredMeta?.sku.id !== meta.sku.id || this.hoveredMeta?.instanceId !== meta.instanceId) {
          this.hoveredMeta = meta;
          this.products.setHovered(meta);
          store.setHoveredSkuId(meta.sku.id);
          this.sound.playHoverTick();
        }
        this.walkReticle.visible = false;
        canvasEl.style.cursor = 'pointer';
        return;
      }
    }

    if (this.hoveredMeta) {
      this.hoveredMeta = null;
      this.products.setHovered(null);
      store.setHoveredSkuId(null);
    }

    // Layer 2: Click-to-Walk Floor Reticle Preview in Walk Mode
    if (store.navMode === 'walk') {
      this.raycaster.layers.set(2);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const fHits = this.raycaster.intersectObject(this.storeWorld.floorMesh, false);
      if (fHits.length > 0 && fHits[0].distance < 13) {
        this.walkReticle.position.set(fHits[0].point.x, 0.02, fHits[0].point.z);
        this.walkReticle.visible = true;
        canvasEl.style.cursor = 'pointer';
        return;
      }
    }

    this.walkReticle.visible = false;
    canvasEl.style.cursor = store.navMode === 'walk' ? 'grab' : 'default';
  }

  private projectDomOverlays(store: ReturnType<typeof useMarketStore.getState>): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    // 1. Floating hovered product price/tooltip anchored directly to 3D product world coord
    if (this.domHooks.onTooltipMove) {
      if (this.hoveredMeta && store.phase === 'shopping' && !store.blueprintOpen) {
        this.tmpVec.copy(this.hoveredMeta.worldPos);
        this.tmpVec.y += this.hoveredMeta.sku.size[1] * 0.72 + 0.06;
        this.tmpVec.project(this.camera);
        if (this.tmpVec.z < 1) {
          const sx = THREE.MathUtils.clamp((this.tmpVec.x * 0.5 + 0.5) * w, 120, w - 120);
          const sy = THREE.MathUtils.clamp((-this.tmpVec.y * 0.5 + 0.5) * h, 72, h - 120);
          this.domHooks.onTooltipMove({ visible: true, x: sx, y: sy, skuId: this.hoveredMeta.sku.id });
        } else {
          this.domHooks.onTooltipMove({ visible: false, x: 0, y: 0, skuId: null });
        }
      } else {
        this.domHooks.onTooltipMove({ visible: false, x: 0, y: 0, skuId: null });
      }
    }

    // 2. Dollhouse & Live Blueprint floating 3D department pins
    if (this.domHooks.onPinsProject && (store.phase === 'dollhouse' || store.blueprintOpen)) {
      const pins: ProjectedPinPosition[] = SECTIONS.map((sec) => {
        this.tmpPinVec.set(sec.pinPos[0], store.blueprintOpen ? 0.5 : sec.pinPos[1], sec.pinPos[2]);
        this.tmpPinVec.project(this.camera);
        const visible =
          this.tmpPinVec.z < 1 &&
          this.tmpPinVec.x > -0.96 &&
          this.tmpPinVec.x < 0.96 &&
          this.tmpPinVec.y > -0.92 &&
          this.tmpPinVec.y < 0.92;
        return {
          id: sec.id,
          x: (this.tmpPinVec.x * 0.5 + 0.5) * w,
          y: (-this.tmpPinVec.y * 0.5 + 0.5) * h,
          visible,
        };
      });
      this.domHooks.onPinsProject(pins);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubStore?.();
    this.unsubStore = null;
    this.renderer.setAnimationLoop(null);
    this.activeCameraTimeline?.kill();
    this.stopCheckoutPlayback();
    this.timer.dispose();

    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);

    this.controls.dispose();
    this.sound.dispose();
    this.blueprint?.dispose();
    this.basket?.dispose();
    this.products?.dispose();
    this.viralRig?.dispose();
    this.streetscape?.dispose();
    this.storeWorld?.dispose();
    this.packagingAtlas?.dispose();
    this.canvasRegistry.dispose();
    this.assets.dispose();
    this.lighting?.dispose();
    this.planarReflector?.dispose();
    this.pipeline?.dispose();

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function detectInitialQualityTier(): QualityTier {
  try {
    const param = new URLSearchParams(window.location.search).get('gfx');
    if (param === 'high' || param === 'medium' || param === 'low') return param;
    if (param === 'med') return 'medium';
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = (dbg && gl ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '').toLowerCase();
    if (/swiftshader|llvmpipe|software/i.test(name)) return 'low';
    if (isCoarse) return 'medium';
    if (/rtx|gtx|rx 6|rx 7|apple m[1-5]/i.test(name)) return 'high';
    if (/vega|radeon graphics|intel|mesa/i.test(name)) return 'medium';
  } catch {
    // fallback
  }
  return 'medium';
}

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
