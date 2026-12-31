import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import gsap from 'gsap';
import type { LightingMood } from '../../store/useMarketStore';

export interface StreetscapeHandles {
  root: THREE.Group;
  interiorBackdropGroup: THREE.Group;
  skyMesh: THREE.Mesh;
  emissiveMaterials: THREE.MeshStandardMaterial[];
  setMood: (mood: LightingMood, duration?: number) => void;
  setInteriorMode: (interior: boolean) => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

/**
 * Living Sunlit / Dusk Milanese Streetscape + Procedural HDR Atmospheric Sky Dome!
 * Replaces the sterile grey void outside the storefront windows with warm travertine facades,
 * glowing café windows, tall bronze European streetlamps, stone boulevard, and Rayleigh sky dome
 * — all merged into just ~6 draw calls!
 */
export function buildSkyAndStreetscape(): StreetscapeHandles {
  const root = new THREE.Group();
  root.name = 'TAZA_SkyAndStreetscape';

  const interiorBackdropGroup = new THREE.Group();
  interiorBackdropGroup.name = 'TAZA_InteriorStreetBackdrop';
  interiorBackdropGroup.visible = false; // Shown cleanly once inside store so Dollhouse camera stays 100% unobstructed!
  root.add(interiorBackdropGroup);

  const disposables: { dispose: () => void }[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];

  // =========================================================================
  // 1. PROCEDURAL HDR ATMOSPHERIC SKY DOME (Rayleigh Horizon + Wispy Clouds + Stars)
  // =========================================================================
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x6e9fd1) },
    uHorizon: { value: new THREE.Color(0xf4e8d8) },
    uGround: { value: new THREE.Color(0xc8c3bc) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.52, 0.72).normalize() },
    uSunCol: { value: new THREE.Color(0xfff1d6) },
    uCloudOpacity: { value: 0.34 },
    uNightFactor: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const skyGeo = new THREE.SphereGeometry(94, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uCloudOpacity;
      uniform float uNightFactor;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise(p);
          p *= 2.03;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Smooth Rayleigh zenith-to-horizon atmospheric blend
        vec3 sky = mix(uHorizon, uZenith, pow(h, 0.58));
        if (d.y < 0.0) {
          sky = mix(uHorizon, uGround, clamp(-d.y * 5.0, 0.0, 1.0));
        }

        // Warm Mie solar glow around sun direction
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 10.0) * 0.34 + pow(sunDot, 96.0) * 0.85;
        sky += uSunCol * sunHalo * (1.0 - uNightFactor * 0.75);

        // Soft wispy architectural sunlight clouds above horizon
        if (d.y > 0.04) {
          vec2 cUv = d.xz / (d.y + 0.22) * 1.45 + vec2(uTime * 0.004, uTime * 0.0015);
          float cl = fbm(cUv);
          float cloudMask = smoothstep(0.48, 0.78, cl) * smoothstep(0.04, 0.26, d.y) * uCloudOpacity;
          vec3 cloudCol = mix(uHorizon * 1.08, uSunCol * 1.15, pow(sunDot, 3.0) * 0.6);
          sky = mix(sky, cloudCol, cloudMask);
        }

        // Subtle crisp starfield in Night Market mode
        if (uNightFactor > 0.05 && d.y > 0.08) {
          vec2 sUv = floor((d.xz / (d.y + 0.45)) * 110.0);
          float st = step(0.9965, hash(sUv)) * smoothstep(0.08, 0.4, d.y);
          sky += vec3(0.85, 0.92, 1.0) * st * uNightFactor * 1.4;
        }

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'HDR_SkyDome';
  skyMesh.frustumCulled = false;
  root.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // =========================================================================
  // 2. ARCHITECTURAL MILANESE STREETLAMPS (Always visible along promenade!)
  // =========================================================================
  const matBronzePost = new THREE.MeshStandardMaterial({
    color: 0x221f1c,
    roughness: 0.32,
    metalness: 0.82,
  });
  const matLampGlobe = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: 0xffbc63,
    emissiveIntensity: 2.3,
    roughness: 0.15,
  });
  matLampGlobe.userData.baseEmissive = 2.3;
  emissiveMaterials.push(matLampGlobe);
  disposables.push(matBronzePost, matLampGlobe);

  const postGeos: THREE.BufferGeometry[] = [];
  const globeGeos: THREE.BufferGeometry[] = [];
  const addGeoAt = (
    list: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (geo.index) geo.dispose();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1)
    );
    g.applyMatrix4(m);
    list.push(g);
  };

  // 4 Tall slim bronze European streetlamps along storefront promenade (z = 16.95)
  [-11.2, -3.8, 3.6, 11.2].forEach((lx) => {
    const lz = 16.95;
    addGeoAt(postGeos, new THREE.CylinderGeometry(0.09, 0.12, 0.52, 10), lx, 0.24, lz);
    addGeoAt(postGeos, new THREE.CylinderGeometry(0.038, 0.058, 3.85, 10), lx, 2.38, lz);
    addGeoAt(postGeos, new THREE.CylinderGeometry(0.16, 0.04, 0.08, 12), lx, 4.30, lz);
    addGeoAt(postGeos, new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12), lx, 4.64, lz);
    addGeoAt(globeGeos, new THREE.SphereGeometry(0.145, 14, 10), lx, 4.46, lz);
  });

  const mergedPosts = mergeGeometries(postGeos, false);
  postGeos.forEach((g) => g.dispose());
  if (mergedPosts) {
    const m = new THREE.Mesh(mergedPosts, matBronzePost);
    m.name = 'Street_BronzeLamps';
    m.castShadow = true;
    root.add(m);
    disposables.push(mergedPosts);
  }
  const mergedGlobes = mergeGeometries(globeGeos, false);
  globeGeos.forEach((g) => g.dispose());
  if (mergedGlobes) {
    const m = new THREE.Mesh(mergedGlobes, matLampGlobe);
    m.name = 'Street_LampGlobes';
    root.add(m);
    disposables.push(mergedGlobes);
  }

  // =========================================================================
  // 3. INTERIOR-VIEW SUNLIT MILANESE BOULEVARD & OPPOSITE ARCHITECTURAL FACADES
  //    (Shown cleanly when inside store so Checkout & Storefront glass look out onto a real city!)
  // =========================================================================
  const matLimestone = new THREE.MeshStandardMaterial({
    color: 0xd9cfc1,
    roughness: 0.78,
    metalness: 0.04,
  });
  const matWarmStone = new THREE.MeshStandardMaterial({
    color: 0xc8bba8,
    roughness: 0.82,
    metalness: 0.04,
  });
  const matBoulevard = new THREE.MeshStandardMaterial({
    color: 0x4b4e54,
    roughness: 0.76,
    metalness: 0.06,
  });
  const matShopGlow = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xffb862,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  });
  matShopGlow.userData.baseEmissive = 1.35;
  emissiveMaterials.push(matShopGlow);

  const matUpperWin = new THREE.MeshStandardMaterial({
    color: 0x263140,
    roughness: 0.18,
    metalness: 0.65,
  });
  const matAwning = new THREE.MeshStandardMaterial({
    color: 0x6f1422,
    roughness: 0.86,
    metalness: 0.04,
  });

  disposables.push(matLimestone, matWarmStone, matBoulevard, matShopGlow, matUpperWin, matAwning);

  const limeGeos: THREE.BufferGeometry[] = [];
  const warmGeos: THREE.BufferGeometry[] = [];
  const roadGeos: THREE.BufferGeometry[] = [];
  const glowGeos: THREE.BufferGeometry[] = [];
  const winGeos: THREE.BufferGeometry[] = [];
  const awningGeos: THREE.BufferGeometry[] = [];
  const backPostGeos: THREE.BufferGeometry[] = [];
  const backGlobeGeos: THREE.BufferGeometry[] = [];

  // European Boulevard Roadway & Opposite Sidewalk Curb (z = 17.4 .. 30.0)
  addGeoAt(roadGeos, new THREE.BoxGeometry(88, 0.08, 11.2), 0, -0.08, 22.9);
  addGeoAt(warmGeos, new THREE.BoxGeometry(88, 0.16, 4.2), 0, -0.01, 29.8);

  // Opposite Milanese Architectural Buildings spanning x = -34..+34 at z = 32..36
  const buildings = [
    { x: -24, w: 15.5, h: 12.5, z: 33.0, warm: false },
    { x: -8.0, w: 15.0, h: 14.2, z: 32.5, warm: true },
    { x: 8.2, w: 15.8, h: 13.0, z: 33.2, warm: false },
    { x: 24.5, w: 15.0, h: 11.8, z: 32.8, warm: true },
  ];

  buildings.forEach((b) => {
    const targetWall = b.warm ? warmGeos : limeGeos;
    // Main facade massing + top architectural cornice + mid belt-course + rusticated plinth
    addGeoAt(targetWall, new THREE.BoxGeometry(b.w, b.h, 3.6), b.x, b.h / 2 - 0.1, b.z);
    addGeoAt(warmGeos, new THREE.BoxGeometry(b.w + 0.55, 0.46, 4.05), b.x, b.h - 0.2, b.z);
    addGeoAt(warmGeos, new THREE.BoxGeometry(b.w + 0.28, 0.26, 3.9), b.x, 3.95, b.z);
    addGeoAt(warmGeos, new THREE.BoxGeometry(b.w + 0.22, 0.55, 3.85), b.x, 0.26, b.z);

    // Ground-floor warm illuminated Milanese boutique / café windows with bronze mullions & awnings!
    const bays = 4;
    const bayStep = (b.w - 2.2) / bays;
    for (let i = 0; i < bays; i++) {
      const wx = b.x - (b.w - 2.2) * 0.5 + (i + 0.5) * bayStep;
      const winW = bayStep * 0.70;
      const winH = 2.65;
      const winZ = b.z - 1.83;

      // Ground-floor warm café window glow
      addGeoAt(glowGeos, new THREE.PlaneGeometry(winW, winH), wx, 1.85, winZ, 0, Math.PI);
      // Dark bronze perimeter piers + transom bar + vertical mullion (gives real glass-pane depth!)
      addGeoAt(backPostGeos, new THREE.BoxGeometry(0.16, 2.95, 0.22), wx - winW * 0.52, 1.85, winZ);
      addGeoAt(backPostGeos, new THREE.BoxGeometry(0.16, 2.95, 0.22), wx + winW * 0.52, 1.85, winZ);
      addGeoAt(backPostGeos, new THREE.BoxGeometry(winW + 0.2, 0.12, 0.20), wx, 3.22, winZ);
      addGeoAt(backPostGeos, new THREE.BoxGeometry(winW, 0.06, 0.12), wx, 2.38, winZ - 0.02);
      addGeoAt(backPostGeos, new THREE.BoxGeometry(0.055, winH, 0.10), wx, 1.85, winZ - 0.02);

      // Sloped heritage bordeaux European café fabric awning projecting out over each ground bay!
      addGeoAt(awningGeos, new THREE.BoxGeometry(winW + 0.24, 0.10, 1.05), wx, 3.44, winZ - 0.45, -0.34, 0, 0);
      addGeoAt(awningGeos, new THREE.BoxGeometry(winW + 0.24, 0.22, 0.06), wx, 3.19, winZ - 0.94);

      // Upper 2 stories of refined tall Parisian/Milanese French windows + mullions + stone sills
      for (const wy of [5.85, 9.25]) {
        if (wy + 1.5 < b.h) {
          addGeoAt(winGeos, new THREE.PlaneGeometry(1.38, 2.18), wx, wy, winZ, 0, Math.PI);
          addGeoAt(backPostGeos, new THREE.BoxGeometry(0.045, 2.18, 0.08), wx, wy, winZ - 0.02);
          addGeoAt(backPostGeos, new THREE.BoxGeometry(1.38, 0.045, 0.08), wx, wy + 0.35, winZ - 0.02);
          addGeoAt(warmGeos, new THREE.BoxGeometry(1.66, 0.14, 0.30), wx, wy - 1.14, b.z - 1.88);
          addGeoAt(warmGeos, new THREE.BoxGeometry(1.62, 0.12, 0.24), wx, wy + 1.16, b.z - 1.86);
        }
      }
    }
  });

  // Opposite-side tall bronze streetlamps (soft warm golden bokeh dots down the street!)
  [-18, -9, 0, 9, 18].forEach((lx) => {
    const lz = 28.2;
    addGeoAt(backPostGeos, new THREE.CylinderGeometry(0.04, 0.06, 4.3, 8), lx, 2.15, lz);
    addGeoAt(backGlobeGeos, new THREE.SphereGeometry(0.16, 12, 8), lx, 4.42, lz);
  });

  const flushInto = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    interiorBackdropGroup.add(mesh);
    disposables.push(merged);
  };

  flushInto(limeGeos, matLimestone, 'Street_FacadesLight');
  flushInto(warmGeos, matWarmStone, 'Street_FacadesWarm');
  flushInto(roadGeos, matBoulevard, 'Street_Boulevard');
  flushInto(glowGeos, matShopGlow, 'Street_CafeGlow');
  flushInto(winGeos, matUpperWin, 'Street_UpperWindows');
  flushInto(awningGeos, matAwning, 'Street_CafeAwnings');
  flushInto(backPostGeos, matBronzePost, 'Street_OppositeLamps');
  flushInto(backGlobeGeos, matLampGlobe, 'Street_OppositeGlobes');

  const setMood = (mood: LightingMood, duration = 1.1) => {
    const presets: Record<
      LightingMood,
      {
        zenith: number;
        horizon: number;
        ground: number;
        sunCol: number;
        sunDir: [number, number, number];
        cloud: number;
        night: number;
        lampBoost: number;
      }
    > = {
      daylight: {
        zenith: 0x6e9fd1,
        horizon: 0xf4e8d8,
        ground: 0xc8c3bc,
        sunCol: 0xfff1d6,
        sunDir: [0.45, 0.52, 0.72],
        cloud: 0.34,
        night: 0.0,
        lampBoost: 0.85,
      },
      golden: {
        zenith: 0x3b4d7a,
        horizon: 0xffa65c,
        ground: 0x8f6b58,
        sunCol: 0xffcc78,
        sunDir: [-0.62, 0.24, 0.74],
        cloud: 0.44,
        night: 0.15,
        lampBoost: 1.35,
      },
      night: {
        zenith: 0x050a18,
        horizon: 0x15223d,
        ground: 0x080d18,
        sunCol: 0x8eb4f0,
        sunDir: [-0.35, 0.58, 0.73],
        cloud: 0.18,
        night: 1.0,
        lampBoost: 1.9,
      },
    };
    const p = presets[mood];
    const zc = new THREE.Color(p.zenith);
    const hc = new THREE.Color(p.horizon);
    const gc = new THREE.Color(p.ground);
    const sc = new THREE.Color(p.sunCol);
    const sd = new THREE.Vector3(...p.sunDir).normalize();

    gsap.to(skyUniforms.uZenith.value, { r: zc.r, g: zc.g, b: zc.b, duration });
    gsap.to(skyUniforms.uHorizon.value, { r: hc.r, g: hc.g, b: hc.b, duration });
    gsap.to(skyUniforms.uGround.value, { r: gc.r, g: gc.g, b: gc.b, duration });
    gsap.to(skyUniforms.uSunCol.value, { r: sc.r, g: sc.g, b: sc.b, duration });
    gsap.to(skyUniforms.uSunDir.value, { x: sd.x, y: sd.y, z: sd.z, duration });
    gsap.to(skyUniforms.uCloudOpacity, { value: p.cloud, duration });
    gsap.to(skyUniforms.uNightFactor, { value: p.night, duration });
    emissiveMaterials.forEach((m) => {
      gsap.to(m, { emissiveIntensity: (m.userData.baseEmissive ?? 1.5) * p.lampBoost, duration });
    });
  };

  return {
    root,
    interiorBackdropGroup,
    skyMesh,
    emissiveMaterials,
    setMood,
    setInteriorMode: (interior: boolean) => {
      interiorBackdropGroup.visible = interior;
    },
    update: (elapsed: number) => {
      skyUniforms.uTime.value = elapsed;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
