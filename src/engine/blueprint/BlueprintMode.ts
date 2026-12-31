import * as THREE from 'three';
import { SECTIONS, STORE, type SectionId } from '../../data/blueprint';

/**
 * Upgrade #1: Live Interactive 3D CAD Architectural Blueprint Mode ([M])
 * Transforms the live 3D supermarket into an interactive cobalt-cyan architectural CAD model
 * with crisp EdgesGeometry linework, metric floor grid (26m x 22m), animated shopper beacon,
 * and clickable 3D department hotzones that dive straight into any aisle!
 */
export class BlueprintOverlay {
  public readonly group = new THREE.Group();
  public readonly zonePickables: THREE.Mesh[] = [];

  private readonly beaconGroup = new THREE.Group();
  private readonly beaconRing: THREE.Mesh;
  private readonly zoneMaterials = new Map<SectionId, THREE.MeshBasicMaterial>();
  private readonly disposables: { dispose: () => void }[] = [];

  private hoveredZone: SectionId | null = null;

  constructor(architecturalTargets: THREE.Mesh[]) {
    this.group.name = 'TAZA_LiveCADBlueprint';
    this.group.visible = false;

    // 1. Deep Architectural Blueprint Backing Slab (28m x 24m cobalt plinth)
    const bgMat = new THREE.MeshBasicMaterial({
      color: 0x071426,
      transparent: true,
      opacity: 0.94,
    });
    const bgPlane = new THREE.Mesh(new THREE.PlaneGeometry(34, 30), bgMat);
    bgPlane.rotation.x = -Math.PI / 2;
    bgPlane.position.set(0, 0.03, 1.0);
    this.group.add(bgPlane);
    this.disposables.push(bgMat, bgPlane.geometry);

    // 2. Metric 1m CAD Floor Grid Lines
    const gridHelper = new THREE.GridHelper(32, 32, 0x38bdf8, 0x133359);
    gridHelper.position.set(0, 0.05, 0);
    this.group.add(gridHelper);
    this.disposables.push(gridHelper.geometry, gridHelper.material as THREE.Material);

    // 3. Crisp Glowing Cyan EdgesGeometry Wireframes over all building & gondola geometry!
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.88,
    });
    this.disposables.push(edgeMat);

    architecturalTargets.forEach((mesh) => {
      mesh.updateWorldMatrix(true, false);
      const edges = new THREE.EdgesGeometry(mesh.geometry, 25);
      const line = new THREE.LineSegments(edges, edgeMat);
      line.matrixAutoUpdate = false;
      line.matrix.copy(mesh.matrixWorld);
      this.group.add(line);
      this.disposables.push(edges);
    });

    // 4. Exterior Metric Dimension Lines (26.0m width x 22.0m depth)
    const dimMat = new THREE.LineBasicMaterial({ color: 0xfde047 });
    this.disposables.push(dimMat);
    const dimPts = [
      // Bottom width ruler (26.0m)
      new THREE.Vector3(-STORE.halfW, 0.12, STORE.halfD + 2.2),
      new THREE.Vector3(STORE.halfW, 0.12, STORE.halfD + 2.2),
      new THREE.Vector3(-STORE.halfW, 0.12, STORE.halfD + 1.6),
      new THREE.Vector3(-STORE.halfW, 0.12, STORE.halfD + 2.8),
      new THREE.Vector3(STORE.halfW, 0.12, STORE.halfD + 1.6),
      new THREE.Vector3(STORE.halfW, 0.12, STORE.halfD + 2.8),
      // Right depth ruler (22.0m)
      new THREE.Vector3(STORE.halfW + 2.0, 0.12, -STORE.halfD),
      new THREE.Vector3(STORE.halfW + 2.0, 0.12, STORE.halfD),
      new THREE.Vector3(STORE.halfW + 1.4, 0.12, -STORE.halfD),
      new THREE.Vector3(STORE.halfW + 2.6, 0.12, -STORE.halfD),
      new THREE.Vector3(STORE.halfW + 1.4, 0.12, STORE.halfD),
      new THREE.Vector3(STORE.halfW + 2.6, 0.12, STORE.halfD),
    ];
    const dimGeo = new THREE.BufferGeometry().setFromPoints(dimPts);
    const dimLines = new THREE.LineSegments(dimGeo, dimMat);
    this.group.add(dimLines);
    this.disposables.push(dimGeo);

    // 5. Eight Interactive Clickable 3D Department Hotzones (Layer 3!)
    SECTIONS.forEach((sec) => {
      const [minX, maxX, minZ, maxZ] = sec.zoneBounds;
      const zw = maxX - minX;
      const zd = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(sec.accentHex),
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.zoneMaterials.set(sec.id, mat);

      const zoneMesh = new THREE.Mesh(new THREE.PlaneGeometry(zw, zd), mat);
      zoneMesh.rotation.x = -Math.PI / 2;
      zoneMesh.position.set(cx, 0.14, cz);
      zoneMesh.layers.set(3); // Layer 3 = Blueprint raycast!
      zoneMesh.userData.sectionId = sec.id;
      this.group.add(zoneMesh);
      this.zonePickables.push(zoneMesh);

      // Crisp border outline around each zone
      const bEdges = new THREE.EdgesGeometry(zoneMesh.geometry);
      const bLine = new THREE.LineSegments(
        bEdges,
        new THREE.LineBasicMaterial({ color: sec.accentHex, transparent: true, opacity: 0.9 })
      );
      bLine.rotation.x = -Math.PI / 2;
      bLine.position.set(cx, 0.16, cz);
      this.group.add(bLine);

      this.disposables.push(mat, zoneMesh.geometry, bEdges, bLine.material as THREE.Material);
    });

    // 6. Pulsing Live Shopper Beacon ("You Are Here")
    const dotGeo = new THREE.CircleGeometry(0.42, 24);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.rotation.x = -Math.PI / 2;

    const ringGeo = new THREE.RingGeometry(0.55, 0.78, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.rotation.x = -Math.PI / 2;

    this.beaconGroup.add(dot, this.beaconRing);
    this.beaconGroup.position.set(STORE.entranceX, 0.25, STORE.doorZ - 2.0);
    this.group.add(this.beaconGroup);
    this.disposables.push(dotGeo, dotMat, ringGeo, ringMat);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setHoveredZone(id: SectionId | null): void {
    if (this.hoveredZone === id) return;
    if (this.hoveredZone) {
      const prev = this.zoneMaterials.get(this.hoveredZone);
      if (prev) prev.opacity = 0.22;
    }
    this.hoveredZone = id;
    if (id) {
      const next = this.zoneMaterials.get(id);
      if (next) next.opacity = 0.56;
    }
  }

  public update(elapsed: number, shopperPos: THREE.Vector3): void {
    if (!this.group.visible) return;
    this.beaconGroup.position.set(shopperPos.x, 0.26, shopperPos.z);
    const pulse = 1.0 + 0.55 * ((elapsed * 1.4) % 1.0);
    this.beaconRing.scale.setScalar(pulse);
    (this.beaconRing.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0,
      0.95 - ((elapsed * 1.4) % 1.0)
    );
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
