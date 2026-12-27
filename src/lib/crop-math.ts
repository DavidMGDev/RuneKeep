/**
 * The geometry of the picture cropper (v0.50.14, owner: rotate, mirror, presets, a mask preview).
 *
 * The view is a picture of `w × h` source px drawn at `s` screen px per source px, turned `deg`
 * degrees clockwise about its own centre, with that centre `(cx, cy)` from the frame's centre. Every
 * function here is a worklet so a gesture can call it on the UI thread, and plain enough to test.
 */

export interface CropView {
  s: number;
  deg: number;
  cx: number;
  cy: number;
}

/** How far in a picture may be pushed, as a multiple of the zoom that just covers the frame. */
export const MAX_ZOOM = 8;

/** The zoom at which the turned picture just covers a `fw × fh` frame. */
export function coverScale(w: number, h: number, fw: number, fh: number, deg: number): number {
  'worklet';
  const r = (deg * Math.PI) / 180;
  const ac = Math.abs(Math.cos(r)), as = Math.abs(Math.sin(r));
  return Math.max((fw * ac + fh * as) / w, (fw * as + fh * ac) / h);
}

/**
 * The nearest view that keeps the frame wholly on the picture.
 *
 * Exact, not iterative: in the picture's own (unturned) axes the frame's corners span a box of
 * `2ex × 2ey`, and all four corners are on the picture exactly when that box is. So the zoom has a
 * floor, and the frame centre's offset, taken into those axes, is clamped per axis.
 */
export function clampView(v: CropView, w: number, h: number, fw: number, fh: number): CropView {
  'worklet';
  const r = (v.deg * Math.PI) / 180;
  const c = Math.cos(r), sn = Math.sin(r);
  const ex = (fw / 2) * Math.abs(c) + (fh / 2) * Math.abs(sn);
  const ey = (fw / 2) * Math.abs(sn) + (fh / 2) * Math.abs(c);
  const floor = Math.max((2 * ex) / w, (2 * ey) / h);
  const s = Math.min(Math.max(v.s, floor), floor * MAX_ZOOM);
  // The frame centre relative to the picture centre, turned back into the picture's axes.
  let dx = -v.cx * c - v.cy * sn;
  let dy = v.cx * sn - v.cy * c;
  const lx = Math.max(0, (w * s) / 2 - ex), ly = Math.max(0, (h * s) / 2 - ey);
  dx = Math.min(lx, Math.max(-lx, dx));
  dy = Math.min(ly, Math.max(-ly, dy));
  return { s, deg: v.deg, cx: -(dx * c - dy * sn), cy: -(dx * sn + dy * c) };
}

/** The view that frames the picture point `(px, py)` (source px from its centre) at zoom `s`. */
export function viewAt(s: number, deg: number, px: number, py: number): CropView {
  'worklet';
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r), sn = Math.sin(r);
  const dx = px * s, dy = py * s;
  return { s, deg, cx: -(dx * c - dy * sn), cy: -(dx * sn + dy * c) };
}

/** A straight angle when the turn is within `within` degrees of one, so a picture lands level. */
export function snapAngle(deg: number, within = 2.5): number {
  'worklet';
  const q = Math.round(deg / 90) * 90;
  return Math.abs(deg - q) <= within ? q : deg;
}

/**
 * The same view over the same picture at another pixel size (v0.50.16).
 *
 * Android's `Image.getSize` answers with the size it DECODED, which is a fraction of a big photo's, while the
 * manipulator loads every pixel. Cropping one with the other's numbers took the top left corner.
 */
export const rescaleView = (v: CropView, fromW: number, toW: number): CropView => ({ ...v, s: (v.s * fromW) / toW });

/**
 * The crop, in the pixels of the picture once it has been turned.
 *
 * Every image manipulator this app runs on (canvas, Android's Matrix, iOS's UIView) turns a picture
 * clockwise about its centre onto the bounding box of the result, which is what lets this be worked
 * out before the turn rather than read back after it. Rounded down and clamped inside, because a crop
 * a pixel past the edge throws on Android.
 */
export function cropRect(v: CropView, w: number, h: number, fw: number, fh: number) {
  const r = (v.deg * Math.PI) / 180;
  const m = ((v.deg % 360) + 360) % 360;
  const turned = m > 1e-6 && m < 360 - 1e-6;
  const ac = Math.abs(Math.cos(r)), as = Math.abs(Math.sin(r));
  const W = turned ? Math.floor(w * ac + h * as) : w;
  const H = turned ? Math.floor(w * as + h * ac) : h;
  const width = Math.max(1, Math.min(W, Math.floor(fw / v.s)));
  const height = Math.max(1, Math.min(H, Math.floor(fh / v.s)));
  const originX = Math.max(0, Math.min(W - width, Math.round(W / 2 - v.cx / v.s - fw / v.s / 2)));
  const originY = Math.max(0, Math.min(H - height, Math.round(H / 2 - v.cy / v.s - fh / v.s / 2)));
  return { turned, originX, originY, width, height };
}

/**
 * An absolute SVG path (M, L, C, Z, as the portrait mask is) scaled and moved into a box.
 *
 * Its numbers come in x, y pairs, so they are mapped alternately. That is the whole parser.
 */
export function placePath(d: string, sx: number, sy: number, ox: number, oy: number): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) => {
    const v = parseFloat(n);
    const out = i++ % 2 === 0 ? v * sx + ox : v * sy + oy;
    return String(Math.round(out * 100) / 100);
  });
}
