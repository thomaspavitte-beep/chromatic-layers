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

// Explode spring: slightly underdamped for a lively, springy bloom (2·√110 ≈ 21 > 18).
const SPRING_STIFFNESS = 110;
const SPRING_DAMPING = 18;
// Intro: hold flat briefly, then bloom, viewed from a 3/4 angle so the depth is visible.
const INTRO_HOLD_MS = 400;
const INTRO_AZIMUTH = 0.62;
const INTRO_POLAR = 1.3;
// Idle auto-orbit: after this much stillness, drift the azimuth through the front-on sweet spot.
const IDLE_DELAY_MS = 2800;
const IDLE_SPEED = 0.25; // oscillation rate (rad/s of phase)
const IDLE_AMPLITUDE = 0.6; // ±34° swing around front-on
const IDLE_EASE = 1.2; // how quickly the camera eases toward the idle target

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
  private clock = new THREE.Clock();
  // Explode 0 = flat image, 1 = full separation; springs toward its target each frame.
  private explode = 1;
  private explodeVelocity = 0;
  private explodeTarget = 1;
  private bloomAtMs = 0; // intro hold-then-bloom release time
  private lastInteractionMs = 0;
  private idleEnabled = true;
  private idlePhase = 0;
  private wasIdle = false;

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

    // Any camera gesture (drag/wheel) pauses the idle auto-orbit.
    const markInteraction = () => {
      this.lastInteractionMs = performance.now();
    };
    this.controls.addEventListener('start', markInteraction);
    canvas.addEventListener('pointerdown', markInteraction);
    canvas.addEventListener('wheel', markInteraction, { passive: true });

    const animate = () => {
      this.frameHandle = requestAnimationFrame(animate);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.updateExplode(dt);
      this.updateIdleOrbit(dt);
      this.controls.update();
      this.layoutPlanes(); // after controls so the anamorphic scale reads the final camera distance
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  /** Spring the current explode value toward its target (held flat during the intro beat). */
  private updateExplode(dt: number): void {
    if (performance.now() < this.bloomAtMs) return;
    const displacement = this.explodeTarget - this.explode;
    const accel = displacement * SPRING_STIFFNESS - this.explodeVelocity * SPRING_DAMPING;
    this.explodeVelocity += accel * dt;
    this.explode += this.explodeVelocity * dt;
    if (this.explode < 0) {
      this.explode = 0;
      this.explodeVelocity = 0;
    }
  }

  /** After a spell of no interaction, drift the azimuth so the piece resolves and dissolves. */
  private updateIdleOrbit(dt: number): void {
    const idle = this.idleEnabled && performance.now() - this.lastInteractionMs > IDLE_DELAY_MS;
    if (!idle) {
      this.wasIdle = false;
      return;
    }
    if (!this.wasIdle) {
      this.idlePhase = 0;
      this.wasIdle = true;
    }
    this.idlePhase += dt;
    const targetAzimuth = Math.sin(this.idlePhase * IDLE_SPEED) * IDLE_AMPLITUDE;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    const ease = 1 - Math.exp(-IDLE_EASE * dt);
    const azimuth = spherical.theta + (targetAzimuth - spherical.theta) * ease;
    // Ease the polar toward level too, so the swing passes through the true front-on sweet spot.
    const polar = spherical.phi + (Math.PI / 2 - spherical.phi) * ease;
    this.placeCamera(azimuth, polar, spherical.radius);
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
    // Camera is not touched here: playIntro() frames a fresh image; param-change rebuilds
    // (k / smoothing / glass / spacing) preserve whatever view the user is on.
  }

  /** Target explode amount, 0 (flat image) → 1 (full separation). Springs there; pauses idle. */
  setExplode(target: number): void {
    this.explodeTarget = Math.min(1, Math.max(0, target));
    this.lastInteractionMs = performance.now();
  }

  /** Play the load intro: hold flat, then bloom apart, viewed from a 3/4 angle. */
  playIntro(): void {
    this.explode = 0;
    this.explodeVelocity = 0;
    this.bloomAtMs = performance.now() + INTRO_HOLD_MS;
    this.lastInteractionMs = performance.now(); // idle waits until after the bloom settles
    this.wasIdle = false;
    this.placeCamera(INTRO_AZIMUTH, INTRO_POLAR, this.sweetSpotZ());
    this.controls.target.set(0, 0, 0);
    this.controls.update();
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
    this.lastInteractionMs = performance.now();
  }

  setAlphaHash(on: boolean): void {
    this.alphaHash = on;
    this.applyTransparencyMode();
  }

  /** Swing the camera around the stack, keeping the current distance. Angles in radians. */
  orbit(azimuth: number, polar = Math.PI / 2): void {
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.placeCamera(azimuth, polar, distance);
    this.controls.update();
    this.lastInteractionMs = performance.now();
  }

  resetCamera(): void {
    this.placeCamera(0, Math.PI / 2, this.sweetSpotZ());
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.lastInteractionMs = performance.now();
  }

  /** Position the camera on a sphere around the current target. Angles in radians. */
  private placeCamera(azimuth: number, polar: number, distance: number): void {
    const spherical = new THREE.Spherical(distance, polar, azimuth);
    this.camera.position.setFromSpherical(spherical).add(this.controls.target);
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
    const effectiveSpacing = this.spacing * this.explode;
    // Anamorphic reference = the camera's actual distance, so front-on registration is exact
    // at any explode amount and holds even when the user dollies in/out.
    const camDistance = Math.max(0.001, this.camera.position.distanceTo(this.controls.target));
    this.layers.forEach(({ group, print }, i) => {
      const z = (i - mid) * effectiveSpacing;
      group.position.z = z;
      // Sheets stay identical in size; only the colour print scales — back prints grow, front
      // prints shrink — so every print subtends the same angle and registers front-on.
      print.scale.setScalar(Math.max(0.001, (camDistance - z) / camDistance));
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
