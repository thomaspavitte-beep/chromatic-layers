import * as THREE from 'three';

/** Rim tint (warm white) added at grazing angles so slab edges read as lit acrylic. */
const RIM_COLOR = new THREE.Color(0xffffff);
const RIM_STRENGTH = 0.6;
const RIM_POWER = 3.0;

/**
 * A fake-glass material for a layer: flat palette colour that stays true head-on (so the
 * front-on view still reconstructs the image), with a fresnel rim sheen and environment
 * reflection that rise at grazing angles and along the extruded side walls. Cheap — no real
 * transmission (10 transmissive slabs would sort badly and tank the frame rate).
 */
export function makeGlassMaterial(colorHex: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.28,
    metalness: 0,
    envMapIntensity: 0.7,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.94,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: RIM_COLOR };
    shader.uniforms.uRimStrength = { value: RIM_STRENGTH };
    shader.uniforms.uRimPower = { value: RIM_POWER };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uRimColor;
         uniform float uRimStrength;
         uniform float uRimPower;
         void main() {`,
      )
      // Add the fresnel rim just before the fragment is finalised. `normal` and
      // `geometryViewDir`/`vViewPosition` are in view space at this point in the chunk order.
      .replace(
        '#include <opaque_fragment>',
        `vec3 vDir = normalize(vViewPosition);
         float fresnel = pow(1.0 - clamp(dot(normal, vDir), 0.0, 1.0), uRimPower);
         outgoingLight += uRimColor * (fresnel * uRimStrength);
         #include <opaque_fragment>`,
      );
  };

  return material;
}
