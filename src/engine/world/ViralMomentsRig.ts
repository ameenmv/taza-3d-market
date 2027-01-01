import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import gsap from 'gsap';
import type { ProductSku } from '../../data/catalog';
import type { HeroAssetLibrary } from '../assets/HeroAssetLoader';
import type { SoundEngine } from '../audio/SoundEngine';
import { createFresnelGlassMaterial } from '../shaders/supermarketShaders';

interface AnimatedCar {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  speed: number;
  dir: 1 | -1;
}

interface HingedDairyDoor {
  pivot: THREE.Group;
  centerX: number;
  isOpen: boolean;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * TAZA V4 Viral Moments & Living World Rig:
 * 1. Interactive Hinged Dairy Cooler Doors (#2 & #3) + Animated Volumetric Cold Chill Mist Shader
 * 2. Interactive Hanging Produce Weight Scale (live physical drop, spinning red dial needle, floating price ticket)
 * 3. Stylized Milanese Boulevard Traffic (4 sleek European cars with glowing HDR headlights & taillights)
 * 4. Rising Warm Golden Bakery/Deli Steam Plumes + Rotating Blender Rotisserie Chickens on Skewers
 * 5. Charming Articulated TAZA Checkout Bot Cashier behind Hero Lane #2 (tracks conveyor items, nods & celebrates!)
 */
export class ViralMomentsRig {
  public readonly root = new THREE.Group();
  public readonly streetTrafficGroup = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly sound: SoundEngine;
  private readonly disposables: { dispose: () => void }[] = [];

  // 1. Hinged Dairy Doors + Volumetric Cold Chill Mist
  private readonly dairyDoors: HingedDairyDoor[] = [];
  private chillMistUniforms: { uTime: { value: number }; uStrength: { value: number } };
  private mistStrengthProxy = { value: 0.0 };

  // 2. Interactive Hanging Produce Weight Scale
  private scalePanGroup!: THREE.Group;
  private scaleNeedle!: THREE.Object3D;
  private scaleTicketSprite!: THREE.Sprite;
  private scaleTicketCanvas!: HTMLCanvasElement;
  private scaleTicketTex!: THREE.CanvasTexture;
  private readonly scalePanRestY = 1.94;
  private readonly scaleWorldCenter = new THREE.Vector3(-8.6, 1.97, 2.45);
  private activeScaleMeshes: THREE.Object3D[] = [];

  // 3. Boulevard Traffic
  private readonly cars: AnimatedCar[] = [];

  // 4. Warm Steam & Rotating Rotisserie Skewers
  private steamUniforms: { uTime: { value: number } };
  private readonly rotisserieRoasts: THREE.Object3D[] = [];

  // 5. TAZA Checkout Bot Cashier
  private botHead!: THREE.Group;
  private botScannerArm!: THREE.Group;
  private botTorso!: THREE.Group;
  private botEyeL!: THREE.Mesh;
  private botEyeR!: THREE.Mesh;
  private botEyeMat!: THREE.MeshStandardMaterial;
  private botNextBlink = 2.8;
  private botExcited = false;

  constructor(scene: THREE.Scene, assets: HeroAssetLibrary, sound: SoundEngine) {
    this.scene = scene;
    this.sound = sound;
    this.root.name = 'TAZA_ViralMomentsRig';
    this.streetTrafficGroup.name = 'TAZA_BoulevardTraffic';
    this.root.add(this.streetTrafficGroup);

    this.chillMistUniforms = {
      uTime: { value: 0 },
      uStrength: { value: 0 },
    };
    this.steamUniforms = {
      uTime: { value: 0 },
    };

    this.buildInteractiveDairyDoors();
    this.buildInteractiveProduceScale(assets);
    this.buildBoulevardTraffic(assets);
    this.buildBakeryAndDeliLife(assets);
    this.buildCheckoutBot();
  }

  // =========================================================================
  // WOW #1: INTERACTIVE HINGED DAIRY COOLER DOORS + VOLUMETRIC COLD CHILL MIST
  // =========================================================================
  private buildInteractiveDairyDoors(): void {
    const bayW = 6.3 / 6; // 1.05m
    const doorFrontZ = -9.48;

    const matBronze = new THREE.MeshStandardMaterial({ color: 0x231f1c, roughness: 0.28, metalness: 0.8 });
    const matStainless = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.2, metalness: 0.9 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xc8a45c, roughness: 0.22, metalness: 0.88 });
    const matDoorGlass = createFresnelGlassMaterial({ frostRim: true, doubleSide: true });
    this.disposables.push(matBronze, matStainless, matBrass, matDoorGlass);

    // Mount real hinged doors on center bays #2 & #3 (right in center of Dairy camera!)
    for (const bayIdx of [2, 3]) {
      const hingeX = 8.6 - 3.15 + bayIdx * bayW + 0.028;
      const pivot = new THREE.Group();
      pivot.position.set(hingeX, 1.44, doorFrontZ);
      this.root.add(pivot);

      const leafW = bayW - 0.056;
      const leafH = 1.94;
      const cx = leafW * 0.5;

      // Slim dark-bronze perimeter leaf frame (top, bottom, left, right)
      const hBarGeo = new THREE.BoxGeometry(leafW, 0.042, 0.036);
      const vBarGeo = new THREE.BoxGeometry(0.036, leafH, 0.036);
      const topBar = new THREE.Mesh(hBarGeo, matBronze);
      topBar.position.set(cx, leafH * 0.5 - 0.02, 0);
      const botBar = new THREE.Mesh(hBarGeo, matBronze);
      botBar.position.set(cx, -leafH * 0.5 + 0.02, 0);
      const leftBar = new THREE.Mesh(vBarGeo, matBronze);
      leftBar.position.set(0.018, 0, 0);
      const rightBar = new THREE.Mesh(vBarGeo, matBronze);
      rightBar.position.set(leafW - 0.018, 0, 0);

      // Single-pass frosted condensation-edge glass pane
      const glassGeo = new THREE.PlaneGeometry(leafW - 0.05, leafH - 0.06);
      const glass = new THREE.Mesh(glassGeo, matDoorGlass);
      glass.position.set(cx, 0, 0.002);
      glass.renderOrder = 6;

      // Brushed stainless pull handle + champagne-brass brackets on right edge
      const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.76, 10);
      const brkGeo = new THREE.BoxGeometry(0.024, 0.028, 0.065);
      const hx = leafW - 0.10;
      const handle = new THREE.Mesh(handleGeo, matStainless);
      handle.position.set(hx, -0.06, 0.068);
      const brkTop = new THREE.Mesh(brkGeo, matBrass);
      brkTop.position.set(hx, 0.28, 0.036);
      const brkBot = new THREE.Mesh(brkGeo, matBrass);
      brkBot.position.set(hx, -0.40, 0.036);

      pivot.add(topBar, botBar, leftBar, rightBar, glass, handle, brkTop, brkBot);
      this.disposables.push(hBarGeo, vBarGeo, glassGeo, handleGeo, brkGeo);

      this.dairyDoors.push({
        pivot,
        centerX: hingeX + cx,
        isOpen: false,
        closeTimer: null,
      });
    }

    // Volumetric Cold Chill Mist Shader (2 layered wispy icy-cyan dry-ice fog ribbons curling down out of open cooler!)
    const mistMat = new THREE.ShaderMaterial({
      uniforms: this.chillMistUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStrength;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0; float a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.05; a *= 0.5; }
          return v;
        }

        void main() {
          if (uStrength < 0.005) discard;
          // Cold heavy vapor pours DOWNWARD (positive v scroll) and curls horizontally!
          vec2 q = vec2(vUv.x * 3.2 + sin(uTime * 0.55 + vUv.y * 4.0) * 0.22, vUv.y * 2.4 + uTime * 0.42);
          float n = fbm(q);
          float n2 = fbm(q * 1.8 - vec2(uTime * 0.2, -uTime * 0.35));
          float wisps = smoothstep(0.32, 0.78, n * 0.65 + n2 * 0.45);
          // Soft oval edge feather so no hard quad border ever shows
          float edgeX = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
          float edgeY = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.38, vUv.y);
          float alpha = wisps * edgeX * edgeY * uStrength * 0.54;
          vec3 icy = mix(vec3(0.76, 0.93, 1.0), vec3(0.95, 0.99, 1.0), n2);
          gl_FragColor = vec4(icy, alpha);
        }
      `,
    });
    this.disposables.push(mistMat);

    const mistGeo = new THREE.PlaneGeometry(2.35, 1.85);
    this.disposables.push(mistGeo);
    const mistFront = new THREE.Mesh(mistGeo, mistMat);
    mistFront.position.set(8.6, 1.15, doorFrontZ + 0.14);
    mistFront.rotation.x = 0.16; // Tilts slightly outward toward the floor
    mistFront.renderOrder = 7;

    const mistLower = new THREE.Mesh(mistGeo, mistMat);
    mistLower.position.set(8.6, 0.68, doorFrontZ + 0.36);
    mistLower.rotation.x = 0.52;
    mistLower.renderOrder = 7;

    this.root.add(mistFront, mistLower);
  }

  public openDairyDoorForWorldX(worldX?: number, playSound = true): void {
    let door = this.dairyDoors[0];
    if (worldX !== undefined && this.dairyDoors.length >= 2) {
      door = Math.abs(worldX - this.dairyDoors[1].centerX) < Math.abs(worldX - this.dairyDoors[0].centerX)
        ? this.dairyDoors[1]
        : this.dairyDoors[0];
    }
    if (!door) return;

    if (door.closeTimer) {
      clearTimeout(door.closeTimer);
      door.closeTimer = null;
    }

    if (!door.isOpen) {
      door.isOpen = true;
      if (playSound) this.sound.playFridgeDoor();
      gsap.killTweensOf(door.pivot.rotation);
      gsap.to(door.pivot.rotation, {
        y: -1.04, // Swings outward ~60° cleanly into the aisle!
        duration: 0.72,
        ease: 'back.out(1.25)',
      });
    }

    // Burst volumetric cold chill mist!
    gsap.killTweensOf(this.mistStrengthProxy);
    gsap.to(this.mistStrengthProxy, {
      value: 1.0,
      duration: 0.45,
      ease: 'power2.out',
      onUpdate: () => {
        this.chillMistUniforms.uStrength.value = this.mistStrengthProxy.value;
      },
    });

    door.closeTimer = setTimeout(() => {
      this.closeDairyDoor(door);
    }, 4200);
  }

  private closeDairyDoor(door: HingedDairyDoor): void {
    if (!door.isOpen) return;
    door.isOpen = false;
    if (door.closeTimer) {
      clearTimeout(door.closeTimer);
      door.closeTimer = null;
    }
    gsap.killTweensOf(door.pivot.rotation);
    gsap.to(door.pivot.rotation, {
      y: 0,
      duration: 0.75,
      ease: 'power2.inOut',
    });

    // If all doors are closed, dissipate chill mist softly
    if (this.dairyDoors.every((d) => !d.isOpen)) {
      gsap.killTweensOf(this.mistStrengthProxy);
      gsap.to(this.mistStrengthProxy, {
        value: 0.0,
        duration: 0.9,
        ease: 'power2.out',
        onUpdate: () => {
          this.chillMistUniforms.uStrength.value = this.mistStrengthProxy.value;
        },
      });
    }
  }

  public closeAllDairyDoors(): void {
    for (const d of this.dairyDoors) this.closeDairyDoor(d);
  }

  // =========================================================================
  // WOW #2: INTERACTIVE HANGING PRODUCE WEIGHT SCALE (Live Drop + Spinning Needle + Price Ticket!)
  // =========================================================================
  private buildInteractiveProduceScale(assets: HeroAssetLibrary): void {
    const sx = -8.6;
    const sz = 2.45;
    const dialY = 2.38;

    const matBronze = new THREE.MeshStandardMaterial({ color: 0x231f1c, roughness: 0.28, metalness: 0.82 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xd4b270, roughness: 0.22, metalness: 0.88 });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0xdde2e8, roughness: 0.18, metalness: 0.92 });
    const matNeedle = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.35, metalness: 0.2 });
    this.disposables.push(matBronze, matBrass, matSteel, matNeedle);

    // 1. Ceiling suspension rod + circular bronze & brass dial bezel
    const rodGeo = new THREE.CylinderGeometry(0.010, 0.010, 1.04, 8);
    const rod = new THREE.Mesh(rodGeo, matSteel);
    rod.position.set(sx, 2.98, sz);

    const bezelGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.062, 24);
    bezelGeo.rotateX(Math.PI / 2);
    const bezel = new THREE.Mesh(bezelGeo, matBronze);
    bezel.position.set(sx, dialY, sz);
    // Rotate dial slightly to face Produce camera cleanly (~42° around Y!)
    bezel.rotation.y = Math.PI * 0.48;

    const brassRimGeo = new THREE.TorusGeometry(0.166, 0.008, 8, 32);
    const rimF = new THREE.Mesh(brassRimGeo, matBrass);
    rimF.position.set(0, 0, 0.032);
    const rimB = new THREE.Mesh(brassRimGeo, matBrass);
    rimB.position.set(0, 0, -0.032);
    bezel.add(rimF, rimB);

    // Crisp High-DPI Weight Dial Face CanvasTexture (0.0 .. 2.0 kg)
    const dialTex = createScaleDialTexture();
    const dialMat = new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.32 });
    const faceGeo = new THREE.CircleGeometry(0.152, 28);
    const faceF = new THREE.Mesh(faceGeo, dialMat);
    faceF.position.set(0, 0, 0.033);
    const faceB = new THREE.Mesh(faceGeo, dialMat);
    faceB.position.set(0, 0, -0.033);
    faceB.rotation.y = Math.PI;
    bezel.add(faceF, faceB);

    // Animated Red Dial Needle (pivots around Z inside dial bezel!)
    const needleGroup = new THREE.Group();
    needleGroup.position.set(0, 0, 0.038);
    const nGeo = new THREE.BoxGeometry(0.011, 0.125, 0.006);
    nGeo.translate(0, 0.048, 0);
    const nMesh = new THREE.Mesh(nGeo, matNeedle);
    const capGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12);
    capGeo.rotateX(Math.PI / 2);
    const capMesh = new THREE.Mesh(capGeo, matBrass);
    needleGroup.add(nMesh, capMesh);
    bezel.add(needleGroup);
    this.scaleNeedle = needleGroup;

    // 2. Animated Hanging Pan + 3 Exact-Anchored Suspension Wires (moves down smoothly on fruit drop!)
    this.scalePanGroup = new THREE.Group();
    this.scalePanGroup.position.set(sx, this.scalePanRestY, sz);

    const wireGeos: THREE.BufferGeometry[] = [];
    const topAnchor = new THREE.Vector3(0, 0.34, 0);
    const upVec = new THREE.Vector3(0, 1, 0);
    const dirVec = new THREE.Vector3();
    const midVec = new THREE.Vector3();
    const qWire = new THREE.Quaternion();
    const mWire = new THREE.Matrix4();
    const sOne = new THREE.Vector3(1, 1, 1);

    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const rimPt = new THREE.Vector3(Math.cos(ang) * 0.145, 0.025, Math.sin(ang) * 0.145);
      dirVec.subVectors(topAnchor, rimPt);
      const len = dirVec.length();
      dirVec.normalize();
      midVec.addVectors(rimPt, topAnchor).multiplyScalar(0.5);
      qWire.setFromUnitVectors(upVec, dirVec);
      mWire.compose(midVec, qWire, sOne);
      const g = new THREE.CylinderGeometry(0.0032, 0.0032, len, 5);
      g.applyMatrix4(mWire);
      wireGeos.push(g);
    }
    const mergedWires = mergeGeometries(wireGeos, false);
    wireGeos.forEach((g) => g.dispose());
    if (mergedWires) {
      this.scalePanGroup.add(new THREE.Mesh(mergedWires, matSteel));
      this.disposables.push(mergedWires);
    }
    const wireGeo = new THREE.BufferGeometry(); // placeholder for disposables list below

    const scalePanModel = assets.cloneNode('hero_extras', 'ProduceScale');
    if (scalePanModel) {
      scalePanModel.scale.setScalar(1.32);
      this.scalePanGroup.add(scalePanModel);
    } else {
      const fallbackPan = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.04, 20), matSteel);
      this.scalePanGroup.add(fallbackPan);
    }

    // 3. Floating Crisp Scale Weight Price Ticket Sprite ("0.68 kg • 42 EGP")
    this.scaleTicketCanvas = document.createElement('canvas');
    this.scaleTicketCanvas.width = 320;
    this.scaleTicketCanvas.height = 110;
    this.scaleTicketTex = new THREE.CanvasTexture(this.scaleTicketCanvas);
    this.scaleTicketTex.colorSpace = THREE.SRGBColorSpace;
    const ticketMat = new THREE.SpriteMaterial({
      map: this.scaleTicketTex,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    this.scaleTicketSprite = new THREE.Sprite(ticketMat);
    this.scaleTicketSprite.position.set(sx, dialY + 0.30, sz);
    this.scaleTicketSprite.scale.set(0.62, 0.21, 1);
    this.scaleTicketSprite.renderOrder = 15;

    this.root.add(rod, bezel, this.scalePanGroup, this.scaleTicketSprite);
    this.disposables.push(rodGeo, bezelGeo, brassRimGeo, dialTex, dialMat, faceGeo, nGeo, capGeo, wireGeo, this.scaleTicketTex, ticketMat);
  }

  /**
   * Viral Produce Scale Sequence:
   * Fruit arcs off crate -> lands in hanging stainless pan -> pan physically drops with spring bounce
   * -> red dial needle whips to real weight + chime -> price ticket flashes -> launches into basket!
   */
  public weighProduceAndRelease(
    tempFruitMesh: THREE.Object3D,
    startWorldPos: THREE.Vector3,
    sku: ProductSku,
    isAr: boolean,
    onLaunchToBasket: (fromPos: THREE.Vector3) => void
  ): void {
    this.scene.add(tempFruitMesh);
    tempFruitMesh.position.copy(startWorldPos);
    this.activeScaleMeshes.push(tempFruitMesh);

    // Deterministic realistic weight in kg (0.35 .. 1.35 kg)
    const kg = +(0.42 + ((sku.price % 7) * 0.14)).toFixed(2);
    const needleRad = -(kg / 2.0) * Math.PI * 1.75; // Clockwise dial sweep!

    // Paint floating obsidian-brass weight ticket
    drawScaleTicket(this.scaleTicketCanvas, kg, sku.price, isAr);
    this.scaleTicketTex.needsUpdate = true;

    const landPos = this.scaleWorldCenter.clone();
    const dropY = this.scalePanRestY - 0.13;

    const hop = { u: 0 };
    const tl = gsap.timeline();

    // 1. Arc from oak crate straight into the hanging scale pan (0.28s)
    tl.to(hop, {
      u: 1,
      duration: 0.28,
      ease: 'power1.inOut',
      onUpdate: () => {
        tempFruitMesh.position.lerpVectors(startWorldPos, landPos, hop.u);
        tempFruitMesh.position.y += 4 * hop.u * (1 - hop.u) * 0.42;
        tempFruitMesh.rotation.y += 0.12;
      },
    });

    // 2. Impact! Pan drops with physical spring bounce + needle swings + chime + ticket pops!
    tl.call(() => {
      this.sound.playScaleWeigh();
      gsap.killTweensOf(this.scalePanGroup.position);
      gsap.killTweensOf(this.scaleNeedle.rotation);
      gsap.killTweensOf(this.scaleTicketSprite.material);
      gsap.to(this.scalePanGroup.position, {
        y: dropY,
        duration: 0.42,
        ease: 'elastic.out(1.25, 0.36)',
      });
      gsap.to(tempFruitMesh.position, {
        y: dropY + 0.04,
        duration: 0.42,
        ease: 'elastic.out(1.25, 0.36)',
      });
      gsap.to(this.scaleNeedle.rotation, {
        z: needleRad,
        duration: 0.44,
        ease: 'elastic.out(1.15, 0.42)',
      });
      gsap.fromTo(
        this.scaleTicketSprite.material,
        { opacity: 0 },
        { opacity: 1, duration: 0.18, ease: 'power2.out' }
      );
    });

    // 3. Hold weighed beat briefly (0.48s) so eye reads the needle & ticket, then launch into basket!
    tl.call(
      () => {
        const launchPos = tempFruitMesh.position.clone();
        tempFruitMesh.removeFromParent();
        const idx = this.activeScaleMeshes.indexOf(tempFruitMesh);
        if (idx >= 0) this.activeScaleMeshes.splice(idx, 1);

        onLaunchToBasket(launchPos);

        // Spring scale pan back up & reset needle to 0.00 kg!
        gsap.to(this.scalePanGroup.position, {
          y: this.scalePanRestY,
          duration: 0.55,
          ease: 'elastic.out(1.1, 0.45)',
        });
        gsap.to(this.scaleNeedle.rotation, {
          z: 0,
          duration: 0.52,
          ease: 'power2.out',
        });
        gsap.to(this.scaleTicketSprite.material, {
          opacity: 0,
          duration: 0.32,
          delay: 0.38,
        });
      },
      undefined,
      '+=0.46'
    );
  }

  // =========================================================================
  // WOW #3A: REAL CC0 3D CAR MODELS ON MILANESE BOULEVARD (Kenney Car Kit CC0 GLBs!)
  // =========================================================================
  private buildBoulevardTraffic(assets: HeroAssetLibrary): void {
    const matHeadlight = new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xffe4a8,
      emissiveIntensity: 2.4, // Soft selective bloom through Checkout glass!
      roughness: 0.12,
    });
    const matTaillight = new THREE.MeshStandardMaterial({
      color: 0xff2a3a,
      emissive: 0xff1c2d,
      emissiveIntensity: 2.15,
      roughness: 0.12,
    });

    // Soft radial oval under-car asphalt contact shadow (0 extra passes!)
    const shadowTex = createCarShadowTexture();
    const matShadow = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(2.35, 4.45);
    shadowGeo.rotateX(-Math.PI / 2);
    this.disposables.push(matHeadlight, matTaillight, shadowTex, matShadow, shadowGeo);

    // 5 distinct CC0 3D vehicles cruising both lanes of the Milanese avenue outside the storefront!
    const laneSpecs: {
      node: string;
      x: number;
      z: number;
      dir: 1 | -1;
      speed: number;
      scale: number;
      tint?: number;
    }[] = [
      { node: 'CarSedanSports', x: -16, z: 20.1, dir: 1, speed: 5.8, scale: 1.44 },
      { node: 'CarSuvLuxury', x: 10, z: 20.1, dir: 1, speed: 5.8, scale: 1.42 },
      { node: 'CarHatchback', x: 24, z: 24.8, dir: -1, speed: 6.4, scale: 1.44 },
      { node: 'CarSedan', x: -4, z: 24.8, dir: -1, speed: 6.4, scale: 1.44 },
      { node: 'CarDelivery', x: -32, z: 20.1, dir: 1, speed: 5.8, scale: 1.38 },
    ];

    let sharedCarPaintMat: THREE.MeshPhysicalMaterial | null = null;

    laneSpecs.forEach((s) => {
      const carModel = assets.cloneNode('street_cars', s.node);
      if (!carModel) return;

      const wheels: THREE.Object3D[] = [];
      carModel.traverse((obj) => {
        if (obj.name.toLowerCase().includes('wheel')) {
          wheels.push(obj);
        }
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const origMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
          if (!sharedCarPaintMat && origMat) {
            sharedCarPaintMat = new THREE.MeshPhysicalMaterial({
              map: origMat.map ?? null,
              color: 0xffffff,
              roughness: 0.28,
              metalness: 0.18,
              clearcoat: 0.88,
              clearcoatRoughness: 0.14,
              reflectivity: 0.9,
              envMapIntensity: 1.15,
            });
            this.disposables.push(sharedCarPaintMat);
          }
          if (sharedCarPaintMat) {
            mesh.material = sharedCarPaintMat;
          }
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        }
      });

      const g = new THREE.Group();
      carModel.scale.setScalar(s.scale);
      carModel.updateMatrixWorld(true);
      const carBox = new THREE.Box3().setFromObject(carModel);
      const halfW = (carBox.max.x - carBox.min.x) * 0.5;
      const frontZ = carBox.max.z;
      const rearZ = carBox.min.z;

      // Ground contact shadow right beneath tires
      const shadowMesh = new THREE.Mesh(shadowGeo, matShadow);
      shadowMesh.position.set(0, 0.015, 0);
      shadowMesh.scale.set((halfW * 2.3) / 2.35, 1, ((frontZ - rearZ) * 1.14) / 4.45);
      shadowMesh.renderOrder = 2;

      // Crisp HDR headlight & ruby taillight lenses flush with each car's actual bumper corners!
      const lampX = Math.max(0.45, halfW * 0.68);
      const hlParts: THREE.BufferGeometry[] = [];
      const tlParts: THREE.BufferGeometry[] = [];
      for (const sx of [-lampX, lampX]) {
        const hl = new THREE.BoxGeometry(0.24, 0.11, 0.06);
        hl.translate(sx, 0.58, frontZ - 0.03);
        hlParts.push(hl);
        const tl = new THREE.BoxGeometry(0.26, 0.11, 0.06);
        tl.translate(sx, 0.64, rearZ + 0.03);
        tlParts.push(tl);
      }
      const hlGeo = mergeGeometries(hlParts, false)!;
      const tlGeo = mergeGeometries(tlParts, false)!;
      hlParts.forEach((p) => p.dispose());
      tlParts.forEach((p) => p.dispose());
      this.disposables.push(hlGeo, tlGeo);

      const headlights = new THREE.Mesh(hlGeo, matHeadlight);
      const taillights = new THREE.Mesh(tlGeo, matTaillight);

      g.add(shadowMesh, carModel, headlights, taillights);
      // Kenney Car Kit forward axis is +Z -> rotate +PI/2 for +X lane, -PI/2 for -X lane!
      g.rotation.y = s.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      g.position.set(s.x, -0.04, s.z);
      this.streetTrafficGroup.add(g);
      this.cars.push({ group: g, wheels, speed: s.speed, dir: s.dir });
    });
  }

  // =========================================================================
  // WOW #3B: BAKERY WARM RISING STEAM + PARISIAN BACKLIT ROTISSERIE GRILL CABINET
  // =========================================================================
  private buildBakeryAndDeliLife(_assets: HeroAssetLibrary): void {
    const steamMat = new THREE.ShaderMaterial({
      uniforms: this.steamUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float sway = sin(vUv.y * 5.0 - uTime * 1.4 + vUv.x * 3.0) * 0.14;
          vec2 p = vec2((vUv.x + sway) * 3.0, vUv.y * 2.2 - uTime * 0.55);
          float n = noise(p) * 0.65 + noise(p * 2.1 + 1.3) * 0.35;
          float wisp = smoothstep(0.42, 0.82, n);
          float fadeX = smoothstep(0.0, 0.32, vUv.x) * smoothstep(1.0, 0.68, vUv.x);
          float fadeY = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
          float alpha = wisp * fadeX * fadeY * 0.28;
          gl_FragColor = vec4(vec3(1.0, 0.94, 0.84), alpha);
        }
      `,
    });
    this.disposables.push(steamMat);

    const steamGeo = new THREE.PlaneGeometry(1.15, 0.82);
    this.disposables.push(steamGeo);

    // Rising warm golden aroma wisps over Artisan Bakery pastry vitrine & Deli rotisserie!
    const steamSpots: [number, number, number][] = [
      [-10.0, 1.48, -7.85],
      [-8.4, 1.48, -7.85],
      [-9.2, 2.05, -9.55],
      [-0.2, 1.55, -8.85],
    ];
    for (const [x, y, z] of steamSpots) {
      const m = new THREE.Mesh(steamGeo, steamMat);
      m.position.set(x, y, z);
      m.renderOrder = 8;
      this.root.add(m);
    }

    // Parisian Wall-Mounted Backlit Rotisserie Oven Cabinet behind Meat & Deli!
    const ovX = -0.2;
    const ovY = 1.98;
    const ovZ = -10.56;

    const matCabinet = new THREE.MeshStandardMaterial({ color: 0x171514, roughness: 0.32, metalness: 0.72 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xd4b270, roughness: 0.24, metalness: 0.88 });
    const matGlowBack = new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff9b35,
      emissiveIntensity: 1.45, // Warm 2600K rotisserie heat-lamp glow!
      roughness: 0.35,
    });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.16, metalness: 0.92 });
    const matRoast = new THREE.MeshPhysicalMaterial({
      color: 0x9a4414,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
    });
    this.disposables.push(matCabinet, matBrass, matGlowBack, matSteel, matRoast);

    // Batch cabinet dark frame (top, bottom, left, right, back) into 1 single draw call!
    const cabParts: THREE.BufferGeometry[] = [];
    const addCabPart = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      cabParts.push(g);
    };
    addCabPart(3.16, 0.08, 0.54, 0, 0.42, 0); // top hood
    addCabPart(3.16, 0.08, 0.54, 0, -0.42, 0); // drip pan base
    addCabPart(0.08, 0.88, 0.54, -1.54, 0, 0); // left cheek
    addCabPart(0.08, 0.88, 0.54, 1.54, 0, 0); // right cheek
    addCabPart(3.04, 0.78, 0.06, 0, 0, -0.24); // rear wall
    const cabGeo = mergeGeometries(cabParts, false)!;
    cabParts.forEach((g) => g.dispose());
    const cabMesh = new THREE.Mesh(cabGeo, matCabinet);
    cabMesh.position.set(ovX, ovY, ovZ);

    // Warm glowing heat-lamp reflector interior + brass front accent rail
    const backGlowGeo = new THREE.PlaneGeometry(2.96, 0.72);
    const backGlow = new THREE.Mesh(backGlowGeo, matGlowBack);
    backGlow.position.set(ovX, ovY, ovZ - 0.19);

    const trimGeo = new THREE.BoxGeometry(3.18, 0.032, 0.032);
    const trimMesh = new THREE.Mesh(trimGeo, matBrass);
    trimMesh.position.set(ovX, ovY + 0.44, ovZ + 0.27);

    // Gleaming stainless spit rod inside the warm oven
    const skewerGeo = new THREE.CylinderGeometry(0.012, 0.012, 3.0, 8);
    skewerGeo.rotateZ(Math.PI / 2);
    const skewer = new THREE.Mesh(skewerGeo, matSteel);
    skewer.position.set(ovX, ovY - 0.02, ovZ + 0.03);

    this.root.add(cabMesh, backGlow, trimMesh, skewer);

    // Sculpted plump golden-glazed Rotisserie Chickens (pure organic body + drumsticks, NO flipping black tray!)
    const roastParts: THREE.BufferGeometry[] = [];
    const body = new THREE.SphereGeometry(0.145, 16, 12);
    body.scale(1.38, 0.92, 0.96);
    roastParts.push(body);
    for (const side of [-1, 1]) {
      const leg = new THREE.CapsuleGeometry(0.044, 0.085, 6, 10);
      leg.rotateZ(Math.PI * 0.42);
      leg.translate(0.05, -0.055, side * 0.105);
      roastParts.push(leg);
      const wing = new THREE.SphereGeometry(0.048, 10, 8);
      wing.scale(1.35, 0.75, 0.65);
      wing.translate(-0.04, 0.03, side * 0.115);
      roastParts.push(wing);
    }
    const roastGeo = mergeGeometries(roastParts, false)!;
    roastParts.forEach((g) => g.dispose());
    this.disposables.push(cabGeo, backGlowGeo, trimGeo, skewerGeo, roastGeo);

    [-0.95, 0.0, 0.95].forEach((dx, idx) => {
      const roast = new THREE.Mesh(roastGeo, matRoast);
      roast.position.set(ovX + dx, ovY - 0.02, ovZ + 0.03);
      roast.rotation.x = idx * 1.15;
      this.root.add(roast);
      this.rotisserieRoasts.push(roast);
    });
  }

  // =========================================================================
  // WOW #3C: CHARMING MILANESE ARTICULATED TAZA CHECKOUT BOT CASHIER (Hero Lane #2!)
  // =========================================================================
  private buildCheckoutBot(): void {
    const botRoot = new THREE.Group();
    // Standing cleanly in the unobstructed Hero Lane #2 cashier window between the Lane 02 pole & Kraft bags!
    botRoot.position.set(2.34, 0.08, 9.08);
    botRoot.rotation.y = -Math.PI * 0.78;
    this.root.add(botRoot);

    const matBronze = new THREE.MeshStandardMaterial({ color: 0x26221f, roughness: 0.28, metalness: 0.78 });
    const matBordeaux = new THREE.MeshStandardMaterial({ color: 0x7c1222, roughness: 0.34, metalness: 0.18 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xd4b270, roughness: 0.22, metalness: 0.90 });
    const matVisor = new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.10, metalness: 0.92 });
    this.botEyeMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xeab308,
      emissiveIntensity: 1.95, // Warm glowing expressive champagne LED eyes!
      roughness: 0.12,
    });
    this.disposables.push(matBronze, matBordeaux, matBrass, matVisor, this.botEyeMat);

    // Base hover-pedestal + tapered luxury torso
    const pedGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.88, 18);
    const ped = new THREE.Mesh(pedGeo, matBronze);
    ped.position.y = 0.44;

    this.botTorso = new THREE.Group();
    this.botTorso.position.y = 0.96;

    const chestGeo = new THREE.CylinderGeometry(0.20, 0.16, 0.38, 18);
    const chest = new THREE.Mesh(chestGeo, matBordeaux);
    chest.position.y = 0.18;
    const collarGeo = new THREE.TorusGeometry(0.185, 0.018, 10, 28);
    collarGeo.rotateX(Math.PI / 2);
    const collar = new THREE.Mesh(collarGeo, matBrass);
    collar.position.y = 0.36;
    this.botTorso.add(chest, collar);

    // Articulated floating rounded head + glossy obsidian visor + expressive glowing eyes!
    this.botHead = new THREE.Group();
    this.botHead.position.set(0, 0.54, 0);

    const headGeo = new THREE.BoxGeometry(0.32, 0.22, 0.25);
    const headShell = new THREE.Mesh(headGeo, matBronze);
    const visorGeo = new THREE.PlaneGeometry(0.26, 0.14);
    const visor = new THREE.Mesh(visorGeo, matVisor);
    visor.position.set(0, 0, 0.127);

    const eyeGeo = new THREE.CapsuleGeometry(0.019, 0.026, 6, 10);
    this.botEyeL = new THREE.Mesh(eyeGeo, this.botEyeMat);
    this.botEyeL.position.set(-0.062, 0.008, 0.132);
    this.botEyeR = new THREE.Mesh(eyeGeo, this.botEyeMat);
    this.botEyeR.position.set(0.062, 0.008, 0.132);

    // Tiny brass concierge antenna beacon on top of head!
    const antennaGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.08, 6);
    const antenna = new THREE.Mesh(antennaGeo, matBrass);
    antenna.position.set(0, 0.15, 0);
    const tipGeo = new THREE.SphereGeometry(0.018, 10, 8);
    const tip = new THREE.Mesh(tipGeo, this.botEyeMat);
    tip.position.set(0, 0.195, 0);

    this.botHead.add(headShell, visor, this.botEyeL, this.botEyeR, antenna, tip);
    this.botTorso.add(this.botHead);

    // Articulated right arm holding a sleek handheld barcode wand!
    this.botScannerArm = new THREE.Group();
    this.botScannerArm.position.set(0.23, 0.28, 0.04);
    const armGeo = new THREE.CapsuleGeometry(0.036, 0.20, 6, 10);
    armGeo.rotateX(Math.PI * 0.38);
    const armMesh = new THREE.Mesh(armGeo, matBronze);
    armMesh.position.set(0, -0.08, 0.10);
    const wandGeo = new THREE.BoxGeometry(0.045, 0.055, 0.11);
    const wand = new THREE.Mesh(wandGeo, matBrass);
    wand.position.set(0, -0.14, 0.22);
    this.botScannerArm.add(armMesh, wand);
    this.botTorso.add(this.botScannerArm);

    botRoot.add(ped, this.botTorso);
    this.disposables.push(pedGeo, chestGeo, collarGeo, headGeo, visorGeo, eyeGeo, antennaGeo, tipGeo, armGeo, wandGeo);
  }

  /** Triggered on every Checkout BEEP — bot nods happily, aims scanner wand, and flashes eyes! */
  public botReactToScan(): void {
    this.botExcited = true;
    gsap.killTweensOf(this.botHead.rotation);
    gsap.killTweensOf(this.botScannerArm.rotation);

    gsap.timeline({
      onComplete: () => {
        this.botExcited = false;
      },
    })
      .to(this.botHead.rotation, { x: 0.24, duration: 0.12, ease: 'power2.out' }, 0)
      .to(this.botHead.rotation, { x: 0.0, duration: 0.26, ease: 'elastic.out(1.2, 0.4)' }, 0.12)
      .to(this.botScannerArm.rotation, { x: 0.36, duration: 0.11, ease: 'power2.out' }, 0)
      .to(this.botScannerArm.rotation, { x: 0.0, duration: 0.24, ease: 'power2.out' }, 0.12);

    this.botEyeMat.emissive.setHex(0x34d399);
    setTimeout(() => {
      if (!this.botExcited) this.botEyeMat.emissive.setHex(0xeab308);
    }, 260);
  }

  public botCelebrateCheckout(): void {
    this.botEyeMat.emissive.setHex(0x34d399);
    gsap.to(this.botTorso.position, {
      y: 1.06,
      duration: 0.22,
      yoyo: true,
      repeat: 3,
      ease: 'power2.out',
      onComplete: () => {
        this.botEyeMat.emissive.setHex(0xeab308);
      },
    });
  }

  // =========================================================================
  // MAIN 60 FPS UPDATE (Zero allocations!)
  // =========================================================================
  public update(dt: number, elapsed: number): void {
    this.chillMistUniforms.uTime.value = elapsed;
    this.steamUniforms.uTime.value = elapsed;

    // 1. Glide CC0 3D Milanese boulevard cars smoothly along both avenue lanes + spin all 4 real wheels!
    for (const c of this.cars) {
      c.group.position.x += c.dir * c.speed * dt;
      if (c.dir === 1 && c.group.position.x > 42) c.group.position.x = -42;
      else if (c.dir === -1 && c.group.position.x < -42) c.group.position.x = 42;
      const wheelSpin = (c.speed / 0.43) * dt;
      for (const w of c.wheels) {
        w.rotation.x += wheelSpin;
      }
    }

    // 2. Slowly rotate Deli rotisserie chickens on horizontal skewer
    for (const r of this.rotisserieRoasts) {
      r.rotation.x += dt * 0.55;
    }

    // 3. Expressive Checkout Bot idle hover breathing + natural eye blinking!
    if (this.botTorso && !this.botExcited) {
      this.botTorso.position.y = 0.96 + Math.sin(elapsed * 2.1) * 0.014;
      this.botHead.rotation.y = Math.sin(elapsed * 0.85) * 0.22;
    }
    if (elapsed >= this.botNextBlink) {
      this.botNextBlink = elapsed + 2.8 + (elapsed % 2.1);
      gsap.to([this.botEyeL.scale, this.botEyeR.scale], {
        y: 0.12,
        duration: 0.065,
        yoyo: true,
        repeat: 1,
        ease: 'power2.inOut',
      });
    }
  }

  public dispose(): void {
    for (const d of this.dairyDoors) {
      if (d.closeTimer) clearTimeout(d.closeTimer);
    }
    for (const m of this.activeScaleMeshes) m.removeFromParent();
    this.activeScaleMeshes = [];
    this.disposables.forEach((d) => d.dispose());
  }
}

function createCarShadowTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w);
  const grad = ctx.createRadialGradient(0, 0, w * 0.14, 0, 0, w * 0.48);
  grad.addColorStop(0, 'rgba(6, 7, 10, 0.82)');
  grad.addColorStop(0.62, 'rgba(6, 7, 10, 0.44)');
  grad.addColorStop(1, 'rgba(6, 7, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScaleDialTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#faf6ee';
  ctx.beginPath();
  ctx.arc(128, 128, 126, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#c8a45c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp weight ticks 0.0 .. 2.0 kg
  for (let i = 0; i <= 20; i++) {
    const ang = -Math.PI * 0.5 + (i / 20) * Math.PI * 1.75;
    const major = i % 5 === 0;
    const r0 = major ? 82 : 96;
    const r1 = 108;
    ctx.strokeStyle = major ? '#1c1917' : '#78716c';
    ctx.lineWidth = major ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(ang) * r0, 128 + Math.sin(ang) * r0);
    ctx.lineTo(128 + Math.cos(ang) * r1, 128 + Math.sin(ang) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#7c1222';
  ctx.font = '800 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('TAZA', 128, 168);
  ctx.fillStyle = '#57534e';
  ctx.font = '700 15px "IBM Plex Mono", monospace';
  ctx.fillText('KG • MAX 2.0', 128, 192);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawScaleTicket(canvas: HTMLCanvasElement, kg: number, price: number, isAr: boolean): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Sleek obsidian-brass floating scale readout pill
  ctx.fillStyle = 'rgba(15, 13, 12, 0.92)';
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 16);
  ctx.fill();

  ctx.strokeStyle = '#d8b878';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#6ee7b7';
  ctx.font = '800 32px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${kg.toFixed(2)} kg`, w * 0.5, 42);

  ctx.fillStyle = '#f8f4ec';
  ctx.font = isAr ? '700 20px "Cairo", sans-serif' : '700 19px "IBM Plex Mono", monospace';
  ctx.fillText(isAr ? `تم الوزن • ${price} ج.م` : `WEIGHED • ${price} EGP`, w * 0.5, 78);
}
