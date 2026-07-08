import * as THREE from 'three';

/** Edge tint (cool white) so the acrylic sheet borders catch light like real cast acrylic. */
const RIM_COLOR = new THREE.Color(0xdff0ff);
const RIM_STRENGTH = 0.7;
const RIM_ALPHA = 0.5;
const RIM_POWER = 2.5;

/**
 * A clear cast-acrylic sheet material. The body is almost fully transparent (real acrylic is),
 * so 10 stacked sheets don't haze the image; the sheet reads instead through a fresnel edge
 * glow and environment reflection that rise at grazing angles and along the slab edges. The
 * colour lives on a separate flat print mesh sitting on the sheet's front face, so front-on the
 * palette colours stay true and the image reconstructs exactly.
 */
export function makeAcrylicPanelMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xeaf2f8),
    roughness: 0.08,
    metalness: 0,
    envMapIntensity: 0.6,
    side: THREE.DoubleSide,
    transparent: true,
    // Kept very low so 10 stacked sheets barely haze the head-on image; the fresnel edge glow
    // (below) is what reveals each sheet as you orbit off-axis.
    opacity: 0.01,
    depthWrite: false,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: RIM_COLOR };
    shader.uniforms.uRimStrength = { value: RIM_STRENGTH };
    shader.uniforms.uRimAlpha = { value: RIM_ALPHA };
    shader.uniforms.uRimPower = { value: RIM_POWER };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uRimColor;
         uniform float uRimStrength;
         uniform float uRimAlpha;
         uniform float uRimPower;
         void main() {`,
      )
      // Fresnel edge glow: brighten and opacify the sheet toward grazing angles / slab edges,
      // while the head-on face stays near-clear. `normal` and `vViewPosition` are view-space here.
      .replace(
        '#include <opaque_fragment>',
        `float fresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), uRimPower);
         outgoingLight += uRimColor * (fresnel * uRimStrength);
         diffuseColor.a = clamp(diffuseColor.a + fresnel * uRimAlpha, 0.0, 1.0);
         #include <opaque_fragment>`,
      );
  };

  return material;
}
