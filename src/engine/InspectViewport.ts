import * as THREE from 'three';

/**
 * Upgrade #3: Lightweight dedicated 360° Interactive Luxury Studio Turntable Canvas
 * for the Product Inspect Modal (zero extra network downloads — reuses engine's actual 3D product mesh!).
 */
export class InspectViewport {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pivot = new THREE.Group();
  private readonly timer = new THREE.Timer();
  private dragging = false;
  private prevX = 0;
  private prevY = 0;
  private rotY = 0.45;
  private rotX = 0.14;
  private targetRotY = 0.45;
  private targetRotX = 0.14;
  private disposed = false;

  constructor(container: HTMLElement, productMesh: THREE.Object3D) {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 300;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.05, 20);
    this.camera.position.set(0, 0.13, 0.62);
    this.camera.lookAt(0, -0.01, 0);

    // Luxury 3-point gallery lighting: warm 3200K key + soft cool rim + warm under-bounce
    const hemi = new THREE.HemisphereLight(0xfff7ea, 0x2b241d, 1.25);
    const key = new THREE.DirectionalLight(0xfff2dc, 2.45);
    key.position.set(2.4, 3.6, 3.0);
    const rim = new THREE.DirectionalLight(0xc7e0ff, 1.35);
    rim.position.set(-2.6, 1.8, -2.2);
    const fill = new THREE.DirectionalLight(0xd8b878, 0.55);
    fill.position.set(-1.5, -0.8, 2.0);
    this.scene.add(hemi, key, rim, fill);

    // Normalize bounding box cleanly into gallery turntable frame
    const box = new THREE.Box3().setFromObject(productMesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.05);
    const normScale = 0.285 / maxDim;

    productMesh.position.sub(center);
    const wrapper = new THREE.Group();
    wrapper.add(productMesh);
    wrapper.scale.setScalar(normScale);
    this.pivot.add(wrapper);
    this.scene.add(this.pivot);

    // Honed obsidian marble turntable plinth + delicate champagne-brass edge ring!
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.186, 0.016, 48),
      new THREE.MeshStandardMaterial({ color: 0x1b1917, roughness: 0.24, metalness: 0.28 })
    );
    disc.position.y = -0.166;
    const brassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.178, 0.0028, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0xd4b270, roughness: 0.22, metalness: 0.90 })
    );
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.y = -0.158;
    this.scene.add(disc, brassRing);

    const el = this.renderer.domElement;
    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);

    this.renderer.setAnimationLoop(this.tick);
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = true;
    this.prevX = e.clientX;
    this.prevY = e.clientY;
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.targetRotY += (e.clientX - this.prevX) * 0.013;
    this.targetRotX = THREE.MathUtils.clamp(this.targetRotX + (e.clientY - this.prevY) * 0.0085, -0.55, 0.65);
    this.prevX = e.clientX;
    this.prevY = e.clientY;
  };

  private onUp = () => {
    this.dragging = false;
    this.renderer.domElement.style.cursor = 'grab';
  };

  private tick = () => {
    if (this.disposed) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    if (!this.dragging) {
      this.targetRotY += dt * 0.58;
    }
    // Silky damped turntable inertia
    this.rotY = THREE.MathUtils.damp(this.rotY, this.targetRotY, 10, dt);
    this.rotX = THREE.MathUtils.damp(this.rotX, this.targetRotX, 10, dt);
    this.pivot.rotation.y = this.rotY;
    this.pivot.rotation.x = this.rotX;
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.renderer.dispose();
    el.remove();
  }
}
