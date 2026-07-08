import type { Oklab, Rgb } from './types';

/** sRGB 8-bit channel → linear [0,1]. */
function srgbToLinear(c8: number): number {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear [0,1] → sRGB 8-bit channel. */
function linearToSrgb(c: number): number {
  const clamped = Math.min(1, Math.max(0, c));
  const s = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** sRGB (8-bit channels) → OKLab, per Björn Ottosson's reference implementation. */
export function rgbToOklab(rgb: Rgb): Oklab {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l3 = Math.cbrt(l);
  const m3 = Math.cbrt(m);
  const s3 = Math.cbrt(s);

  return {
    L: 0.2104542553 * l3 + 0.793617785 * m3 - 0.0040720468 * s3,
    a: 1.9779984951 * l3 - 2.428592205 * m3 + 0.4505937099 * s3,
    b: 0.0259040371 * l3 + 0.7827717662 * m3 - 0.808675766 * s3,
  };
}

/** OKLab → sRGB (8-bit channels), out-of-gamut values clamped per channel. */
export function oklabToRgb(lab: Oklab): Rgb {
  const l3 = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const m3 = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const s3 = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;

  const l = l3 * l3 * l3;
  const m = m3 * m3 * m3;
  const s = s3 * s3 * s3;

  return {
    r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/** Squared OKLab distance — cheap comparison metric for nearest-centre search. */
export function oklabDistanceSq(p: Oklab, q: Oklab): number {
  const dL = p.L - q.L;
  const da = p.a - q.a;
  const db = p.b - q.b;
  return dL * dL + da * da + db * db;
}

export function rgbToHex(rgb: Rgb): string {
  const channel = (c: number) => c.toString(16).padStart(2, '0');
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}
