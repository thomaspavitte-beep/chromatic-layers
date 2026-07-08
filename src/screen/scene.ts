import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeAcrylicPanelMaterial } from './glass-material';
import { makePanelGeometry } from './geometry';
import { FloorProjection } from './floor';

/** World-space width of the layer stack; height follows the image aspect. */
export const STACK_WIDTH = 10;
const CAMERA_FOV = 35;
const BACKGROUND = 0x131313;
/** Thickness of each clear acrylic sheet, and how far the colour print floats off its face. */
const PANEL_DEPTH = 0.06;
const PRINT_OFFSET = 0.002;

export interface LayerInput {
  /** Flat vector geometry for the layer's colour print (see makeLayerGeometry). */
  geometry: THREE.BufferGeometry;
  colorHex: string;
  /** Back of the stack first. */
  stackPosition: number;
}

/** One rendered layer: a clear acrylic sheet (glass mode only) plus the colour printed on it. */
interface LayerObject {
  group: THREE.Group;
  print: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

/**
 * Owns the Three.js renderer, camera, controls and the stack of layer planes.
 * Transparency strategy (locked in Phase 1): transparent + depthWrite:false + explicit
 * renderOrder back→front. `setAlphaHash` flips every material to Three's alphaHash mode
 * (order-independent, slight grain) for live comparison.
 */
export class LayerStackScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private layers: LayerObject[] = [];
  private stackHeight = STACK_WIDTH;
  private spacing: number;
  private alphaHash = false;
  private glass = true;
  private floor = new FloorProjection();
  private frameHandle = 0;

  constructor(canvas: HTMLCanvasElement, spacing = 0.4) {
    this.spacing = spacing;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(BACKGROUND);
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 200);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;

    // Soft indoor environment for reflections; keeps front-on colour legible via the lights.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2f3a, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(-0.6, 0.8, -1); // behind and above the stack
    this.scene.add(key);
    this.scene.add(this.floor.mesh);

    const animate = () => {
      this.frameHandle = requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  /** Replace the stack. `layers` come back-of-stack first (dark → light for luminance order). */
  setLayers(layers: LayerInput[], aspect: number): void {
    this.clearLayers();
    this.stackHeight = STACK_WIDTH / aspect;

    for (const layer of layers) {
      const group = new THREE.Group();

      const print = new THREE.Mesh(
        layer.geometry,
        new THREE.MeshBasicMaterial({ color: new THREE.Color(layer.colorHex), side: THREE.DoubleSide }),
      );
      // Colour on top → drawn just after its own sheet; sheets/prints interleave back→front.
      print.renderOrder = layer.stackPosition * 2 + 1;

      if (this.glass) {
        // Every sheet is the same full size, so the stack self-aligns like real acrylic panels.
        const panel = new THREE.Mesh(
          makePanelGeometry(STACK_WIDTH, this.stackHeight, PANEL_DEPTH),
          makeAcrylicPanelMaterial(),
        );
        panel.renderOrder = layer.stackPosition * 2;
        group.add(panel);
        print.position.z = PANEL_DEPTH / 2 + PRINT_OFFSET; // sit on the sheet's front face
      }

      group.add(print);
      this.scene.add(group);
      this.layers.push({ group, print });
    }

    this.floor.setVisible(this.glass);
    this.applyTransparencyMode();
    this.layoutPlanes();
    this.resetCamera();
  }

  setGlass(on: boolean): void {
    this.glass = on;
    this.floor.setVisible(on);
  }

  /** Attach the blurred composite pool beneath the stack (see FloorProjection). */
  setFloorProjection(texture: THREE.Texture): void {
    this.floor.setProjection(texture, STACK_WIDTH, this.stackHeight);
    this.floor.setVisible(this.glass);
  }

  setSpacing(spacing: number): void {
    this.spacing = spacing;
    this.layoutPlanes();
  }

  setAlphaHash(on: boolean): void {
    this.alphaHash = on;
    this.applyTransparencyMode();
  }

  /** Swing the camera around the stack, keeping the current distance. Angles in radians. */
  orbit(azimuth: number, polar = Math.PI / 2): void {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const spherical = new THREE.Spherical(distance, polar, azimuth);
    this.camera.position.setFromSpherical(spherical).add(this.controls.target);
    this.controls.update();
  }

  resetCamera(): void {
    this.camera.position.set(0, 0, this.sweetSpotZ());
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    cancelAnimationFrame(this.frameHandle);
    this.clearLayers();
    this.floor.dispose();
    this.scene.environment?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }

  private clearLayers(): void {
    for (const { group } of this.layers) {
      this.scene.remove(group);
      for (const child of group.children) {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          child.material.dispose();
        }
      }
    }
    this.layers = [];
  }

  private viewAspect(): number {
    return this.camera.aspect || 1;
  }

  private stackDepth(): number {
    return Math.max(0, this.layers.length - 1) * this.spacing;
  }

  /**
   * Camera z of the front-on sweet spot: fit distance to the reference (z=0) plane plus
   * half the stack depth. Also the reference point for the anamorphic layer scaling —
   * from here every compensated plane projects identically, so fitting the reference
   * plane fits the whole stack.
   */
  private sweetSpotZ(): number {
    const fitHeight = Math.max(this.stackHeight, STACK_WIDTH / this.viewAspect());
    const distance = (fitHeight / 2 / Math.tan((CAMERA_FOV * Math.PI) / 360)) * 1.12;
    return distance + this.stackDepth() / 2;
  }

  private layoutPlanes(): void {
    const mid = (this.layers.length - 1) / 2;
    const camZ = this.sweetSpotZ();
    this.layers.forEach(({ group, print }, i) => {
      const z = (i - mid) * this.spacing;
      group.position.z = z;
      // The acrylic sheets stay identical in size (like real fabricated panels); only the
      // colour print is anamorphically scaled — back prints grow, front prints shrink — so
      // every print subtends the same angle from the sweet spot and registers front-on.
      print.scale.setScalar((camZ - z) / camZ);
    });
  }

  /** Transparency mode applies to the colour prints; the clear sheets keep their own blending. */
  private applyTransparencyMode(): void {
    for (const { print } of this.layers) {
      const material = print.material;
      if (this.alphaHash) {
        material.transparent = false;
        material.depthWrite = true;
        material.alphaHash = true;
      } else {
        material.transparent = true;
        material.depthWrite = false;
        material.alphaHash = false;
      }
      material.needsUpdate = true;
    }
  }
}
