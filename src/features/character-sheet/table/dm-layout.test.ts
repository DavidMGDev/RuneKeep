import { clearSpot, DEFAULT_LOOK, DM_STARTING_LOOK, seatControls, STARTING_LOOK, TABLE_PRESETS, WILD_TABLES } from './deck-look';

// The felt beside the port at 1100x640, 1280x720, 1600x900 and 1920x1080.
const FELTS = [[791, 640], [936, 720], [1182, 900], [1423, 1080]];
const looks = [DEFAULT_LOOK, STARTING_LOOK, DM_STARTING_LOOK, ...TABLE_PRESETS.map((p) => p.look), ...WILD_TABLES];
const PAD = 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

it('gives the six control dice room on every ready-made table, at every desktop size', () => {
  const clashes: string[] = [];
  looks.forEach((l, n) => {
    if (l.controls !== 'dice') return;
    for (const [w, h] of FELTS) {
      const handH = Math.round((h - PAD * 2) * (l.areaSize / 100));
      const top = l.areaY >= 0 ? clamp(l.areaY * h - handH / 2, PAD, h - PAD - handH) : l.areaPos === 'top' ? PAD : l.areaPos === 'middle' ? (h - handH) / 2 : h - PAD - handH;
      const felt = { left: PAD, top: PAD, right: w - PAD, bottom: h - PAD };
      const hand = { left: PAD, top, right: w - PAD, bottom: top + handH };
      const at = seatControls(l, 6, l.ctlDir === 'row' ? 88 : 92, felt, hand, { x: clamp(l.supX * w, 200, w - 200), y: clamp(l.supY * h, 50, h - 50) }, { x: clamp(l.catX * w, 66, w - 66), y: clamp(l.catY * h, 66, h - 66) });
      if (!at.clear) clashes.push(`table ${n} at ${w}x${h}`);
    }
  });
  expect(clashes).toEqual([]);
});

it('seats the six along the bottom of the laid-out DM table, clear of its cards, whatever the screen beside it leaves (v0.50.10)', () => {
  const l = DM_STARTING_LOOK;
  expect(l.handMode).toBe('spread');
  const blocked: string[] = [];
  for (let h = 640; h <= 1100; h += 20) {
    for (let w = 640; w <= 1300; w += 6) {
      const handH = Math.round((h - PAD * 2) * (l.areaSize / 100));
      const top = clamp(l.areaY * h - handH / 2, PAD, h - PAD - handH);
      const at = seatControls(l, 6, 88, { left: PAD, top: PAD, right: w - PAD, bottom: h - PAD }, { left: PAD, top, right: w - PAD, bottom: top + handH },
        { x: clamp(l.supX * w, PAD + 179, w - PAD - 179), y: clamp(l.supY * h, PAD + 40, h - PAD - 40) }, { x: clamp(l.catX * w, PAD + 56, w - PAD - 56), y: clamp(l.catY * h, PAD + 56, h - PAD - 56) });
      if (!at.clear) blocked.push(`${w}x${h}`);
    }
  }
  expect(blocked.slice(0, 12)).toEqual([]);
});

it('leaves a row alone where nothing is in its way', () => {
  expect(clearSpot({ x: 500, y: 400 }, { x: 100, y: 50 }, { left: 0, top: 0, right: 1000, bottom: 800 }, [])).toEqual({ x: 500, y: 400, clear: true });
});
