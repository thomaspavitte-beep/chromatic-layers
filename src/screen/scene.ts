import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** World-space width of the layer stack; height follows the image aspect. */
export const STACK_WIDTH = 10;
const CAMERA_FOV = 35;
const BACKGROUND = 0x131313;

export interface LayerInput {
  /** Flat vector geometry for the layer (see makeLayerGeometry). */
  geometry: THREE.BufferGeometry;
  colorHex: string;
  /** Back of the stack first. */
  stackPosition: number;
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
  private planes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private stackHeight = STACK_WIDTH;
  private spacing: number;
  private alphaHash = false;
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

    const animate = () => {
      this.frameHandle = requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  /** Replace the stack. `layers` come back-of-stack first (dark → light for luminance order). */
  setLayers(layers: LayerInput[], aspect: number): void {
    for (const plane of this.planes) {
      this.scene.remove(plane);
      plane.geometry.dispose();
      plane.material.dispose();
    }
    this.planes = [];

    this.stackHeight = STACK_WIDTH / aspect;
    for (const layer of layers) {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(layer.colorHex),
        side: THREE.DoubleSide,
      });
      const plane = new THREE.Mesh(layer.geometry, material);
      plane.renderOrder = layer.stackPosition; // back renders first
      this.scene.add(plane);
      this.planes.push(plane);
    }
    this.applyTransparencyMode();
    this.layoutPlanes();
    this.resetCamera();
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
    this.setLayers([], 1);
    this.controls.dispose();
    this.renderer.dispose();
  }

  private viewAspect(): number {
    return this.camera.aspect || 1;
  }

  private stackDepth(): number {
    return Math.max(0, this.planes.length - 1) * this.spacing;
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
    const mid = (this.planes.length - 1) / 2;
    const camZ = this.sweetSpotZ();
    this.planes.forEach((plane, i) => {
      const z = (i - mid) * this.spacing;
      plane.position.z = z;
      // Anamorphic compensation: back layers grow, front layers shrink, so every layer
      // subtends the same angle from the sweet spot and front-on registration is exact.
      plane.scale.setScalar((camZ - z) / camZ);
    });
  }

  private applyTransparencyMode(): void {
    for (const plane of this.planes) {
      const material = plane.material;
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
