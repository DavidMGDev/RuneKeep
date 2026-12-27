import { clampView, coverScale, cropRect, placePath, rescaleView, snapAngle, viewAt } from './crop-math';

/** Every frame corner, taken into the picture's own axes, lies on the picture. */
function covered(v: { s: number; deg: number; cx: number; cy: number }, w: number, h: number, fw: number, fh: number) {
  const r = (v.deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => {
    const x = (a * fw) / 2 - v.cx, y = (b * fh) / 2 - v.cy;
    const lx = (x * c + y * s) / v.s, ly = (-x * s + y * c) / v.s;
    return Math.abs(lx) <= w / 2 + 1e-6 && Math.abs(ly) <= h / 2 + 1e-6;
  });
}

describe('crop-math', () => {
  const w = 1200, h = 800, fw = 200, fh = 300;

  it('covers the frame at the floor zoom, unturned and turned', () => {
    for (const deg of [0, 13, -37, 90, 180]) {
      const s = coverScale(w, h, fw, fh, deg);
      expect(covered({ s, deg, cx: 0, cy: 0 }, w, h, fw, fh)).toBe(true);
      expect(covered({ s: s * 0.98, deg, cx: 0, cy: 0 }, w, h, fw, fh)).toBe(false);
    }
  });

  it('clamps any view back onto the picture, and leaves a good one alone', () => {
    for (const deg of [0, 8, -22, 45, 97]) {
      const v = clampView({ s: 0.01, deg, cx: 5000, cy: -4000 }, w, h, fw, fh);
      expect(covered(v, w, h, fw, fh)).toBe(true);
      const ok = clampView({ s: 1, deg, cx: 10, cy: -6 }, w, h, fw, fh);
      expect(ok.cx).toBeCloseTo(10);
      expect(ok.cy).toBeCloseTo(-6);
    }
  });

  it('frames a chosen point of the picture at the frame centre', () => {
    const v = viewAt(2, 30, 100, -50);
    // The frame centre (0,0) relative to the picture centre, back in picture px, is the point.
    const r = (30 * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const x = -v.cx, y = -v.cy;
    expect((x * c + y * s) / v.s).toBeCloseTo(100);
    expect((-x * s + y * c) / v.s).toBeCloseTo(-50);
  });

  it('snaps near a straight angle only', () => {
    expect(snapAngle(88.5)).toBe(90);
    expect(snapAngle(-1.2)).toBe(-0);
    expect(snapAngle(7)).toBe(7);
  });

  it('crops what the frame shows, unturned and a quarter turn', () => {
    expect(cropRect({ s: 0.5, deg: 0, cx: 0, cy: 0 }, w, h, fw, fh)).toEqual({ turned: false, originX: 400, originY: 100, width: 400, height: 600 });
    // A quarter turn makes the picture 800 wide and 1200 tall.
    expect(cropRect({ s: 0.5, deg: 90, cx: 0, cy: 0 }, w, h, fw, fh)).toEqual({ turned: true, originX: 200, originY: 300, width: 400, height: 600 });
    // Moved right on screen, the crop moves left in the picture.
    expect(cropRect({ s: 1, deg: 0, cx: 100, cy: 0 }, w, h, fw, fh).originX).toBe(400);
  });

  it('crops the same part of a photo that was measured at a quarter of its size', () => {
    const v = { s: 0.5, deg: 0, cx: 40, cy: -10 };
    const small = cropRect(v, w, h, fw, fh);
    const big = cropRect(rescaleView(v, w, w * 4), w * 4, h * 4, fw, fh);
    expect(big).toEqual({ turned: false, originX: small.originX * 4, originY: small.originY * 4, width: small.width * 4, height: small.height * 4 });
  });

  it('places a path into a box', () => {
    expect(placePath('M 0 0 L 10 20 C 1 2 3 4 5.5 6 z', 2, 3, 100, 10)).toBe('M 100 10 L 120 70 C 102 16 106 22 111 28 z');
  });
});
