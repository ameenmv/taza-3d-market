import * as THREE from 'three';

/**
 * High-Performance Real-Time Planar Floor Reflector for Honed Clearcoat Terrazzo!
 * - Renders a mirrored camera reflection of the store interior into a HalfFloat render target (512px High / 384px Med)
 * - Injects a roughness-modulated, Fresnel-weighted, 5-tap Poisson-softened reflection directly into
 *   floorMat (MeshPhysicalMaterial with clearcoat) so shelves, products, warm oak endcaps, dairy LEDs,
 *   and ceiling light tubes visibly reflect across the honed floor while matte grout seams stay non-reflective!
 */
export class PlanarFloorReflector {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  public readonly textureMatrix = new THREE.Matrix4();
  public enabled = true;

  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly reflectorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly reflectorWorldPos = new THREE.Vector3(0, 0, 0);
  private readonly cameraWorldPos = new THREE.Vector3();
  private readonly rotationMatrix = new THREE.Matrix4();
  private readonly lookAtPos = new THREE.Vector3(0, 0, -1);
  private readonly clipPlane = new THREE.Vector4();
  private readonly view = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly q = new THREE.Vector4();

  private readonly uniforms: {
    tFloorReflect: { value: THREE.Texture };
    uFloorReflectMatrix: { value: THREE.Matrix4 };
    uFloorReflectStrength: { value: number };
    uFloorReflectTexel: { value: THREE.Vector2 };
  };

  private frameCounter = 0;
  private updateInterval = 1;
  private baseStrength = 0.56;

  constructor(resolution = 512) {
    this.renderTarget = new THREE.WebGLRenderTarget(resolution, resolution, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    this.uniforms = {
      tFloorReflect: { value: this.renderTarget.texture },
      uFloorReflectMatrix: { value: this.textureMatrix },
      uFloorReflectStrength: { value: this.baseStrength },
      uFloorReflectTexel: { value: new THREE.Vector2(1 / resolution, 1 / resolution) },
    };
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.uniforms.uFloorReflectStrength.value = enabled ? this.baseStrength : 0.0;
  }

  public setResolution(res: number, updateInterval = 1): void {
    this.updateInterval = updateInterval;
    if (this.renderTarget.width !== res) {
      this.renderTarget.setSize(res, res);
      this.uniforms.uFloorReflectTexel.value.set(1 / res, 1 / res);
    }
  }

  public setStrength(val: number): void {
    this.baseStrength = val;
    if (this.enabled) {
      this.uniforms.uFloorReflectStrength.value = val;
    }
  }

  /**
   * Patches a MeshPhysicalMaterial / MeshStandardMaterial floor material so it blends the live
   * planar reflection cleanly by Fresnel angle & terrazzo roughnessMap (glossy polished stone reflects,
   * matte mortar joints stay completely dry!).
   */
  public patchFloorMaterial(mat: THREE.MeshPhysicalMaterial): void {
    mat.customProgramCacheKey = () => 'taza-planar-terrazzo-v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.tFloorReflect = this.uniforms.tFloorReflect;
      shader.uniforms.uFloorReflectMatrix = this.uniforms.uFloorReflectMatrix;
      shader.uniforms.uFloorReflectStrength = this.uniforms.uFloorReflectStrength;
      shader.uniforms.uFloorReflectTexel = this.uniforms.uFloorReflectTexel;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform mat4 uFloorReflectMatrix;
          varying vec4 vReflectUv;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vReflectUv = uFloorReflectMatrix * modelMatrix * vec4(transformed, 1.0);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D tFloorReflect;
          uniform float uFloorReflectStrength;
          uniform vec2 uFloorReflectTexel;
          varying vec4 vReflectUv;`
        )
        .replace(
          '#include <tonemapping_fragment>',
          `
          if (uFloorReflectStrength > 0.005 && vReflectUv.w > 0.001) {
            vec2 rUv = vReflectUv.xy / vReflectUv.w;
            if (rUv.x > 0.004 && rUv.x < 0.996 && rUv.y > 0.004 && rUv.y < 0.996) {
              // Subtle normal-map bevel ripple + roughness-driven micro-blur!
              vec2 nDistort = (normal.xy - vNormal.xy) * 0.014;
              vec2 baseUv = clamp(rUv + nDistort, 0.004, 0.996);
              float blurSpan = mix(1.0, 4.0, clamp(roughnessFactor, 0.0, 1.0));
              vec2 px = uFloorReflectTexel * blurSpan;

              vec3 refl = texture2D(tFloorReflect, baseUv).rgb * 0.36;
              refl += texture2D(tFloorReflect, clamp(baseUv + vec2( px.x,  px.y), 0.004, 0.996)).rgb * 0.16;
              refl += texture2D(tFloorReflect, clamp(baseUv + vec2(-px.x,  px.y), 0.004, 0.996)).rgb * 0.16;
              refl += texture2D(tFloorReflect, clamp(baseUv + vec2( px.x, -px.y), 0.004, 0.996)).rgb * 0.16;
              refl += texture2D(tFloorReflect, clamp(baseUv + vec2(-px.x, -px.y), 0.004, 0.996)).rgb * 0.16;

              // Fresnel + honed terrazzo polish mask (matte grout > 0.55 roughness reflects almost 0!)
              float ndv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
              float fresnel = pow(1.0 - ndv, 2.5);
              float polishMask = 1.0 - smoothstep(0.18, 0.62, roughnessFactor);
              float weight = clamp((0.18 + 0.56 * fresnel) * polishMask * uFloorReflectStrength, 0.0, 0.60);
              gl_FragColor.rgb = mix(gl_FragColor.rgb, refl, weight);
            }
          }
          #include <tonemapping_fragment>`
        );
    };
  }

  /** Renders the mirrored planar floor reflection pass cleanly before the main composer pass! */
  public update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    floorMesh: THREE.Mesh,
    extraHide: THREE.Object3D[] = []
  ): void {
    if (!this.enabled || !floorMesh.visible) return;
    this.frameCounter++;
    if (this.frameCounter % this.updateInterval !== 0 && this.frameCounter > 2) return;

    this.reflectorWorldPos.setFromMatrixPosition(floorMesh.matrixWorld);
    this.cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    if (this.cameraWorldPos.y <= this.reflectorWorldPos.y + 0.05) return;

    this.rotationMatrix.extractRotation(floorMesh.matrixWorld);
    this.normal.set(0, 0, 1).applyMatrix4(this.rotationMatrix).normalize();

    this.view.subVectors(this.reflectorWorldPos, this.cameraWorldPos);
    if (this.view.dot(this.normal) > 0) return;

    this.view.reflect(this.normal).negate();
    this.view.add(this.reflectorWorldPos);

    this.rotationMatrix.extractRotation(camera.matrixWorld);
    this.lookAtPos.set(0, 0, -1).applyMatrix4(this.rotationMatrix).add(this.cameraWorldPos);

    this.target.subVectors(this.reflectorWorldPos, this.lookAtPos);
    this.target.reflect(this.normal).negate();
    this.target.add(this.reflectorWorldPos);

    this.virtualCamera.position.copy(this.view);
    this.virtualCamera.up.set(0, 1, 0).applyMatrix4(this.rotationMatrix).reflect(this.normal);
    this.virtualCamera.lookAt(this.target);
    this.virtualCamera.fov = camera.fov;
    this.virtualCamera.aspect = camera.aspect;
    this.virtualCamera.near = camera.near;
    this.virtualCamera.far = camera.far;
    this.virtualCamera.updateMatrixWorld();
    this.virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    // Update projective texture matrix
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);

    // Oblique near-plane clipping so geometry below the floor plane never leaks into reflection
    this.reflectorPlane.setFromNormalAndCoplanarPoint(this.normal, this.reflectorWorldPos);
    this.reflectorPlane.applyMatrix4(this.virtualCamera.matrixWorldInverse);
    this.clipPlane.set(
      this.reflectorPlane.normal.x,
      this.reflectorPlane.normal.y,
      this.reflectorPlane.normal.z,
      this.reflectorPlane.constant
    );

    const proj = this.virtualCamera.projectionMatrix;
    this.q.x = (Math.sign(this.clipPlane.x) + proj.elements[8]) / proj.elements[0];
    this.q.y = (Math.sign(this.clipPlane.y) + proj.elements[9]) / proj.elements[5];
    this.q.z = -1.0;
    this.q.w = (1.0 + proj.elements[10]) / proj.elements[14];
    this.clipPlane.multiplyScalar(2.0 / this.clipPlane.dot(this.q));
    proj.elements[2] = this.clipPlane.x;
    proj.elements[6] = this.clipPlane.y;
    proj.elements[10] = this.clipPlane.z + 1.0 - 0.003;
    proj.elements[14] = this.clipPlane.w;

    const prevRT = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevFloorVis = floorMesh.visible;
    const prevHidden = extraHide.map((o) => o.visible);

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    floorMesh.visible = false;
    for (const o of extraHide) o.visible = false;

    renderer.setRenderTarget(this.renderTarget);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, this.virtualCamera);

    floorMesh.visible = prevFloorVis;
    for (let i = 0; i < extraHide.length; i++) extraHide[i].visible = prevHidden[i];
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.xr.enabled = prevXr;
    renderer.setRenderTarget(prevRT);
  }

  public dispose(): void {
    this.renderTarget.dispose();
  }
}
