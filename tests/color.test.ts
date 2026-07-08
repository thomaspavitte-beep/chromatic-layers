import { describe, expect, it } from 'vitest';
import { oklabToRgb, rgbToHex, rgbToOklab } from '@pipeline';

describe('sRGB ↔ OKLab', () => {
  it('maps white to L≈1, a≈0, b≈0', () => {
    const lab = rgbToOklab({ r: 255, g: 255, b: 255 });
    expect(lab.L).toBeCloseTo(1, 3);
    expect(lab.a).toBeCloseTo(0, 3);
    expect(lab.b).toBeCloseTo(0, 3);
  });

  it('maps black to L≈0', () => {
    const lab = rgbToOklab({ r: 0, g: 0, b: 0 });
    expect(lab.L).toBeCloseTo(0, 3);
  });

  it('matches Ottosson reference values for the sRGB primaries', () => {
    // Reference: https://bottosson.github.io/posts/oklab/ (values rounded to 3 dp).
    const red = rgbToOklab({ r: 255, g: 0, b: 0 });
    expect(red.L).toBeCloseTo(0.628, 3);
    expect(red.a).toBeCloseTo(0.225, 3);
    expect(red.b).toBeCloseTo(0.126, 3);

    const green = rgbToOklab({ r: 0, g: 255, b: 0 });
    expect(green.L).toBeCloseTo(0.866, 3);
    expect(green.a).toBeCloseTo(-0.234, 3);
    expect(green.b).toBeCloseTo(0.179, 3);

    const blue = rgbToOklab({ r: 0, g: 0, b: 255 });
    expect(blue.L).toBeCloseTo(0.452, 3);
    expect(blue.a).toBeCloseTo(-0.032, 3);
    expect(blue.b).toBeCloseTo(-0.312, 3);
  });

  it('round-trips arbitrary colours within 1 bit per channel', () => {
    const samples = [
      { r: 12, g: 200, b: 90 },
      { r: 250, g: 3, b: 128 },
      { r: 77, g: 77, b: 77 },
      { r: 0, g: 255, b: 255 },
      { r: 190, g: 44, b: 12 },
    ];
    for (const rgb of samples) {
      const back = oklabToRgb(rgbToOklab(rgb));
      expect(Math.abs(back.r - rgb.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.g - rgb.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.b - rgb.b)).toBeLessThanOrEqual(1);
    }
  });
});

describe('rgbToHex', () => {
  it('pads channels to two digits', () => {
    expect(rgbToHex({ r: 255, g: 0, b: 10 })).toBe('#ff000a');
  });
});
