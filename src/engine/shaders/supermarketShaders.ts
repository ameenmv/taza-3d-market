import * as THREE from 'three';

export interface ConveyorBeltUniforms {
  uBeltOffset: { value: number };
}

/**
 * Shader 1: Lit PBR Moving Checkout Conveyor Belt (GLSL ES 3.00 via onBeforeCompile)
 * Antialiased fwidth() rubber ribs, center grocery wear track, stationary end-roller AO.
 */
export function createConveyorBeltMaterial(): {
  material: THREE.MeshStandardMaterial;
  uniforms: ConveyorBeltUniforms;
} {
  const uniforms: ConveyorBeltUniforms = {
    uBeltOffset: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.65,
    metalness: 0.08,
  });

  material.customProgramCacheKey = () => 'taza-conveyor-belt-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBeltOffset = uniforms.uBeltOffset;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBeltUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBeltUv = uv;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vBeltUv;\nuniform float uBeltOffset;'
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float endAO = smoothstep(0.0, 0.07, vBeltUv.y) * smoothstep(1.0, 0.93, vBeltUv.y);
        float wearTrack = 1.0 - smoothstep(0.14, 0.46, abs(vBeltUv.x - 0.5));
        float phase = vBeltUv.y * 28.0 - uBeltOffset;
        float fw = max(fwidth(phase), 0.01);
        float rib = smoothstep(0.25 - fw, 0.25 + fw, fract(phase))
                  - smoothstep(0.75 - fw, 0.75 + fw, fract(phase));
        float seam = 1.0 - smoothstep(0.0, 0.03 + fw * 0.1, abs(fract(phase * 0.0625) - 0.5));
        vec3 baseCol = mix(vec3(0.035, 0.038, 0.044), vec3(0.065, 0.070, 0.080), rib * 0.52 + wearTrack * 0.48);
        baseCol *= mix(0.32, 1.0, endAO) * (1.0 - seam * 0.30);
        diffuseColor.rgb = baseCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wearR = 1.0 - smoothstep(0.14, 0.46, abs(vBeltUv.x - 0.5));
        roughnessFactor = clamp(mix(0.72, 0.34, wearR), 0.22, 0.90);`
      );
  };

  return { material, uniforms };
}

export interface LaserScannerRig {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uScanPulse: { value: number };
    uActive: { value: number };
  };
}

/**
 * Shader 2: Multi-Beam Red Barcode Laser Scanner Grid (1 Draw Call, Additive ShaderMaterial)
 * Includes #include <tonemapping_fragment> and #include <colorspace_fragment> per r186 rules.
 */
export function createBarcodeLaserRig(): LaserScannerRig {
  const uniforms = {
    uTime: { value: 0 },
    uScanPulse: { value: 0 },
    uActive: { value: 1.0 },
  };

  // Merge flat emitter aperture + 2 criss-cross rising fan planes into 1 geometry
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const addQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number]
  ) => {
    positions.push(...p0, ...p1, ...p2, ...p3);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vOffset, vOffset + 1, vOffset + 2, vOffset, vOffset + 2, vOffset + 3);
    vOffset += 4;
  };

  // Flat glass window laser grid (0.34 x 0.26m)
  addQuad([-0.17, 0.004, -0.13], [0.17, 0.004, -0.13], [0.17, 0.004, 0.13], [-0.17, 0.004, 0.13]);
  // Two intersecting vertical volumetric laser fans rising 0.24m
  addQuad([-0.15, 0.004, -0.11], [0.15, 0.004, 0.11], [0.22, 0.24, 0.16], [-0.22, 0.24, -0.16]);
  addQuad([-0.15, 0.004, 0.11], [0.15, 0.004, -0.11], [0.22, 0.24, -0.16], [-0.22, 0.24, 0.16]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uScanPulse;
      uniform float uActive;

      float laserLine(vec2 p, float angle, float speed, float width) {
        float c = cos(angle), s = sin(angle);
        vec2 rp = mat2(c, -s, s, c) * p;
        float sweep = sin(uTime * speed + angle * 3.0) * 0.20;
        return exp(-abs(rp.y - sweep) * width);
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float beams = 0.0;
        beams += laserLine(p, 0.0,   7.5, 42.0);
        beams += laserLine(p, 0.62, -6.5, 48.0);
        beams += laserLine(p, -0.62, 7.2, 48.0);
        beams += laserLine(p, 1.24,  9.5, 54.0);
        beams += laserLine(p, -1.24,-5.8, 54.0);

        float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x)
                       * smoothstep(0.0, 0.10, vUv.y) * pow(clamp(1.0 - vUv.y * 0.82, 0.0, 1.0), 1.35);
        float flicker = 0.88 + 0.12 * sin(uTime * 48.0);
        float boost = 1.0 + uScanPulse * 2.4;

        float intensity = clamp(beams, 0.0, 2.5) * edgeFade * flicker * boost * uActive;
        vec3 col = vec3(2.8, 0.08, 0.06) * intensity + vec3(1.0, 0.50, 0.30) * pow(intensity, 3.0) * 0.35;
        gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.95));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  return { mesh, uniforms };
}

/**
 * Architectural Glass Material (ZERO transmission > 0! Single-pass Fresnel opacity + optional chiller frost rim)
 */
export function createFresnelGlassMaterial(opts: {
  frostRim?: boolean;
  doubleSide?: boolean;
  tint?: number;
} = {}): THREE.MeshStandardMaterial {
  const { frostRim = false, doubleSide = true, tint = 0xe4f3ff } = opts;
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    roughness: frostRim ? 0.09 : 0.04,
    metalness: 0.14,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    forceSinglePass: true,
  });

  mat.customProgramCacheKey = () => `taza-fresnel-glass-v2-${frostRim ? 'frost' : 'clear'}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlassUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvGlassUv = uv;');

    const frostSnippet = frostRim
      ? `
        float edgeX = min(vGlassUv.x, 1.0 - vGlassUv.x);
        float edgeY = min(vGlassUv.y, 1.0 - vGlassUv.y);
        float edgeDist = min(edgeX, edgeY);
        // Procedural fine icy condensation frost grain concentrated softly along glass edges & corners
        float grain1 = fract(sin(dot(floor(vGlassUv * vec2(85.0, 145.0)), vec2(12.9898, 78.233))) * 43758.5453);
        float grain2 = fract(sin(dot(floor(vGlassUv * vec2(210.0, 320.0)), vec2(39.346, 11.135))) * 43758.5453);
        float condNoise = mix(grain1, grain2, 0.45);
        float cornerBoost = (1.0 - smoothstep(0.0, 0.26, edgeX)) * (1.0 - smoothstep(0.0, 0.26, edgeY));
        float frostBand = (1.0 - smoothstep(0.0, 0.12 + condNoise * 0.045, edgeDist)) + cornerBoost * 0.45;
        float frost = clamp(frostBand * (0.72 + condNoise * 0.28), 0.0, 1.0);
        // Subtle diagonal architectural reflection band catching overhead retail LEDs
        float sheen = smoothstep(0.32, 0.50, fract(vGlassUv.x * 0.85 + vGlassUv.y * 0.42))
                    * (1.0 - smoothstep(0.50, 0.62, fract(vGlassUv.x * 0.85 + vGlassUv.y * 0.42)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.96, 1.0), frost * 0.72 + sheen * 0.22);
        diffuseColor.a = clamp(diffuseColor.a + frost * 0.34 + sheen * 0.075, 0.11, 0.76);
      `
      : `
        float sheenS = smoothstep(0.36, 0.48, fract(vGlassUv.x * 0.65 + vGlassUv.y * 0.35))
                     * (1.0 - smoothstep(0.48, 0.58, fract(vGlassUv.x * 0.65 + vGlassUv.y * 0.35)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.98, 1.0), sheenS * 0.18);
        diffuseColor.a = clamp(diffuseColor.a + sheenS * 0.05, 0.08, 0.52);
      `;

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlassUv;')
      .replace(
        '#include <opaque_fragment>',
        `
        float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.5);
        diffuseColor.a = mix(0.11, 0.48, fresnel);
        ${frostSnippet}
        #include <opaque_fragment>
        `
      );
  };

  return mat;
}

export interface InstancedHoverUniforms {
  uHoveredId: { value: number };
  uHoverStrength: { value: number };
  uTime: { value: number };
  uHoverColor: { value: THREE.Color };
}

/**
 * Shader 3: Per-Instance Atlas UV Rect + Zero-Draw-Call Hover Rim/Lift Highlight (gl_InstanceID)
 */
export function patchPackagingAtlasHoverShader(
  mat: THREE.MeshStandardMaterial,
  useAtlasRect: boolean
): InstancedHoverUniforms {
  const uniforms: InstancedHoverUniforms = {
    uHoveredId: { value: -1 },
    uHoverStrength: { value: 0 },
    uTime: { value: 0 },
    uHoverColor: { value: new THREE.Color(0xff2e4c) },
  };

  mat.customProgramCacheKey = () => `taza-instanced-hover-${useAtlasRect ? 'atlas' : 'std'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHoveredId = uniforms.uHoveredId;
    shader.uniforms.uHoverStrength = uniforms.uHoverStrength;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uHoverColor = uniforms.uHoverColor;

    const attrDecl = useAtlasRect ? 'attribute vec4 aUvRect;\nvarying vec4 vUvRect;\n' : '';
    const attrPass = useAtlasRect ? 'vUvRect = aUvRect;\n' : '';

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${attrDecl}
        uniform float uHoveredId;
        uniform float uHoverStrength;
        varying float vHoverMask;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vHoverMask = 1.0 - step(0.5, abs(float(gl_InstanceID) - uHoveredId));
          float hLift = vHoverMask * uHoverStrength;
          transformed *= (1.0 + hLift * 0.065);
          transformed.y += hLift * 0.018;
        #else
          vHoverMask = 0.0;
        #endif
        ${attrPass}`
      );

    if (useAtlasRect) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = uv * aUvRect.zw + aUvRect.xy;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = uv * aUvRect.zw + aUvRect.xy;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = uv * aUvRect.zw + aUvRect.xy;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = uv * aUvRect.zw + aUvRect.xy;
        #endif`
      );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uHoverStrength;
        uniform float uTime;
        uniform vec3 uHoverColor;
        varying float vHoverMask;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vHoverMask > 0.5 && uHoverStrength > 0.005) {
          vec3 nH = normalize(vNormal);
          vec3 vH = normalize(vViewPosition);
          float fresH = pow(1.0 - clamp(dot(nH, vH), 0.0, 1.0), 2.2);
          float pulseH = 0.88 + 0.12 * sin(uTime * 5.5);
          totalEmissiveRadiance += uHoverColor * (fresH * 1.15 + 0.16) * pulseH * uHoverStrength;
        }`
      );
  };

  return uniforms;
}
