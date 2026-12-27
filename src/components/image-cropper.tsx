/**
 * REPOSITION, ZOOM, TURN, MIRROR AND CROP an uploaded picture (v0.42.6, rebuilt v0.50.14, owner).
 *
 * v0.50.14: "a fully custom crop system that is very responsive and very good ... two fingers to
 * reposition it with rotation ... keep some presets and most of all have a preview of how it's going
 * to look on the character sheet considering the mask that it has."
 *
 * ## Why this is still not a library
 *
 * Every cropping package for React Native is either native-only, web-only, or a bridge that needs a
 * config plugin and a rebuild, and none of them draws the sheet's own chamfered mask. This one runs
 * the same code on the web, the desktop and the APK: gesture-handler and Reanimated move the picture
 * on the UI thread, and `expo-image-manipulator` (already shipped) bakes the result. The geometry is
 * in `lib/crop-math`, where it is tested.
 *
 * ## What comes out
 *
 * A NEW FILE, mirrored, turned and cropped to what the frame showed. Not a transform stored beside
 * the original: this app draws portraits in a dozen places (the sheet, the roster, the DM's cast, an
 * encounter row) that would each have to honour it. One file is understood by all of them.
 *
 * The frame's SHAPE is the caller's: a character portrait passes its mask and frame art
 * (`PORTRAIT_CROP`), so the frame shows exactly what the sheet will; an emblem crops a plain square.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';

import { useStageScale } from '@/components/design-stage';
import { RuneButton } from '@/components/rune-button';
import { Body, Display, Rune } from '@/constants/theme';
import { useDesktop, useDesktopPage } from '@/hooks/use-desktop';
import { clampView, coverScale, cropRect, MAX_ZOOM, placePath, rescaleView, snapAngle, viewAt } from '@/lib/crop-math';
import { playSfx } from '@/lib/sfx';

export interface CropResult {
  uri: string;
  width: number;
  height: number;
}

/** The silhouette the picture will be shown through, and the frame art drawn over it. */
export interface CropMask {
  /** An absolute SVG path in a `vw × vh` box that is stretched over the frame. */
  d: string;
  vw: number;
  vh: number;
  /** Frame art, placed in fractions of the frame (it may run past it, as the sheet's name plate does). */
  art?: { source: number; x: number; y: number; w: number; h: number };
  /** The width the sheet draws this at, for the true-size preview. */
  previewW?: number;
}

const EASE = { duration: 240, easing: Easing.out(Easing.cubic) };
/** Screen px of ruler per degree of straightening. */
const PX_PER_DEG = 5;
const SHADE = 'rgba(6,8,13,0.74)';

export function ImageCropper({ uri, aspect = 3 / 4, title = 'Position your picture', mask, onDone, onCancel }: {
  uri: string;
  /** width / height of the frame. A portrait is the sheet's 148 by 222; an emblem is 1. */
  aspect?: number;
  title?: string;
  mask?: CropMask;
  onDone: (result: CropResult) => void;
  onCancel: () => void;
}) {
  const [src, setSrc] = useState<{ width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [mirrored, setMirrored] = useState(false);
  const [fineLabel, setFineLabel] = useState(0);
  const insets = useSafeAreaInsets();
  const stage = useStageScale();
  const inPort = useDesktop(), onPage = useDesktopPage();
  const mouse = !!inPort || !!onPage;

  useEffect(() => {
    let live = true;
    Image.getSize(uri, (width, height) => { if (live) setSrc({ width, height }); }, () => { if (live) setSrc({ width: 600, height: 800 }); });
    return () => { live = false; };
  }, [uri]);

  // ---- Layout: a workspace with the frame in the middle, the controls below it (or beside it when wide).
  const wide = box.w >= 860;
  const sideW = wide ? 340 : 0;
  const headerH = wide ? 0 : 58;
  const controlsH = wide ? 0 : 252;
  const ws = { w: Math.max(0, box.w - sideW), h: Math.max(0, box.h - headerH - controlsH - insets.top - insets.bottom) };
  const art = mask?.art;
  const above = art ? Math.max(0, -art.y) : 0;
  const below = art ? Math.max(0, art.y + art.h - 1) : 0;
  const fh = Math.max(40, Math.min((ws.h - 28) / (1 + above + below), (ws.w - 28) / aspect, 640));
  const fw = fh * aspect;
  const left = (ws.w - fw) / 2;
  const top = (ws.h - fh * (1 + above + below)) / 2 + above * fh;
  const ox = left + fw / 2, oy = top + fh / 2;
  const W = src?.width ?? 1, H = src?.height ?? 1;
  /** The layer's laid-out size: the picture covering the frame unturned. Zoom is a transform on top. */
  const base = coverScale(W, H, fw, fh, 0);

  // ---- The view, on the UI thread.
  const s = useSharedValue(1);
  const deg = useSharedValue(0);
  const cx = useSharedValue(0);
  const cy = useSharedValue(0);
  const flip = useSharedValue(1);
  const grid = useSharedValue(0);
  // Where each gesture was on its last frame. Shared values, because on a phone every worklet holds its
  // own copy of a plain object, so a reset in onStart would never reach onUpdate.
  const px = useSharedValue(0), py = useSharedValue(0), pk = useSharedValue(1), pr = useSharedValue(0);
  const rd = useSharedValue(0), rq = useSharedValue(0);
  // Geometry the worklets read, so a resize never leaves a gesture on stale numbers.
  const g = useSharedValue({ W: 1, H: 1, fw: 1, fh: 1, ox: 0, oy: 0, base: 1, stage: 1 });
  const lastFw = useRef(0);
  useEffect(() => {
    if (!src || fw < 41) return;
    g.value = { W, H, fw, fh, ox, oy, base, stage };
    if (!lastFw.current) {
      // Opens showing the middle of the picture, just covering the frame.
      s.value = coverScale(W, H, fw, fh, 0);
      deg.value = 0; cx.value = 0; cy.value = 0;
    } else if (lastFw.current !== fw) {
      // The window changed size: keep the same crop, at the new frame's scale.
      const k = fw / lastFw.current;
      s.value *= k; cx.value *= k; cy.value *= k;
    }
    lastFw.current = fw;
  }, [src, W, H, fw, fh, ox, oy, base, stage, g, s, deg, cx, cy]);

  /** Bring the view back onto the picture (level it if it is nearly level), animated or at once. */
  const settle = useCallback((animate: boolean, snap: boolean) => {
    'worklet';
    const G = g.value;
    const v = clampView({ s: s.value, deg: snap ? snapAngle(deg.value) : deg.value, cx: cx.value, cy: cy.value }, G.W, G.H, G.fw, G.fh);
    if (animate) {
      s.value = withTiming(v.s, EASE); deg.value = withTiming(v.deg, EASE);
      cx.value = withTiming(v.cx, EASE); cy.value = withTiming(v.cy, EASE);
    } else {
      s.value = v.s; deg.value = v.deg; cx.value = v.cx; cy.value = v.cy;
    }
  }, [g, s, deg, cx, cy]);

  /** Animate to a view, clamped first. */
  const goTo = useCallback((v: { s: number; deg: number; cx: number; cy: number }) => {
    const G = g.value;
    const c = clampView(v, G.W, G.H, G.fw, G.fh);
    s.value = withTiming(c.s, EASE); deg.value = withTiming(c.deg, EASE);
    cx.value = withTiming(c.cx, EASE); cy.value = withTiming(c.cy, EASE);
  }, [g, s, deg, cx, cy]);

  // ---- Gestures: one finger moves it, two pinch about their middle and twist it, all at once.
  const gesture = useMemo(() => {
    const showGrid = () => { 'worklet'; grid.value = withTiming(1, { duration: 120 }); };
    const hideGrid = () => { 'worklet'; grid.value = withTiming(0, { duration: 300 }); };
    const pan = Gesture.Pan()
      .averageTouches(true)
      .onStart(() => { px.value = 0; py.value = 0; showGrid(); })
      .onUpdate((e) => {
        const st = g.value.stage;
        cx.value += (e.translationX - px.value) / st;
        cy.value += (e.translationY - py.value) / st;
        px.value = e.translationX; py.value = e.translationY;
      })
      .onEnd(() => { settle(true, true); hideGrid(); });
    const pinch = Gesture.Pinch()
      .onStart(() => { pk.value = 1; showGrid(); })
      .onUpdate((e) => {
        const G = g.value;
        const floor = coverScale(G.W, G.H, G.fw, G.fh, deg.value);
        // A little give past either end, taken back on release, so the limit is felt rather than hit.
        const to = Math.min(floor * MAX_ZOOM * 1.25, Math.max(floor * 0.6, s.value * (e.scale / pk.value)));
        const k = to / s.value;
        pk.value = e.scale;
        const fx = e.focalX / G.stage - G.ox, fy = e.focalY / G.stage - G.oy;
        cx.value = fx + (cx.value - fx) * k;
        cy.value = fy + (cy.value - fy) * k;
        s.value = to;
      })
      .onEnd(() => { settle(true, true); hideGrid(); });
    const twist = Gesture.Rotation()
      .onStart(() => { pr.value = 0; showGrid(); })
      .onUpdate((e) => {
        const G = g.value;
        const dr = e.rotation - pr.value;
        pr.value = e.rotation;
        // Turned about the fingers, so the spot between them stays under them.
        const ax = e.anchorX / G.stage - G.ox, ay = e.anchorY / G.stage - G.oy;
        const c = Math.cos(dr), sn = Math.sin(dr);
        const rx = cx.value - ax, ry = cy.value - ay;
        cx.value = ax + rx * c - ry * sn;
        cy.value = ay + rx * sn + ry * c;
        deg.value += (dr * 180) / Math.PI;
      })
      .onEnd(() => { settle(true, true); hideGrid(); });
    // Two taps: in to the spot tapped, or back out to fill when already in.
    const twoTaps = Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(24)
      .onEnd((e, ok) => {
        if (!ok) return;
        const G = g.value;
        const floor = coverScale(G.W, G.H, G.fw, G.fh, deg.value);
        let next;
        if (s.value > floor * 1.15) next = { s: floor, deg: deg.value, cx: cx.value, cy: cy.value };
        else {
          const fx = e.x / G.stage - G.ox, fy = e.y / G.stage - G.oy, k = (floor * 2.4) / s.value;
          next = { s: floor * 2.4, deg: deg.value, cx: fx + (cx.value - fx) * k, cy: fy + (cy.value - fy) * k };
        }
        const c = clampView(next, G.W, G.H, G.fw, G.fh);
        s.value = withTiming(c.s, EASE); cx.value = withTiming(c.cx, EASE); cy.value = withTiming(c.cy, EASE);
      });
    return Gesture.Simultaneous(pan, pinch, twist, twoTaps);
  }, [g, s, deg, cx, cy, grid, settle, px, py, pk, pr]);

  // ---- Desktop: the wheel zooms about the pointer; Shift and the wheel turns it.
  const wsRef = useRef<View>(null);
  useEffect(() => {
    const el = wsRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const G = g.value;
      const r = el.getBoundingClientRect();
      const fx = (e.clientX - r.left) / G.stage - G.ox, fy = (e.clientY - r.top) / G.stage - G.oy;
      if (e.shiftKey) {
        const d = (e.deltaY || e.deltaX) * 0.05;
        const c = Math.cos((d * Math.PI) / 180), sn = Math.sin((d * Math.PI) / 180);
        const rx = cx.value - fx, ry = cy.value - fy;
        cx.value = fx + rx * c - ry * sn; cy.value = fy + rx * sn + ry * c;
        deg.value = snapAngle(deg.value + d, 0.4);
      } else {
        const to = s.value * Math.exp(-e.deltaY * 0.0015), k = to / s.value;
        cx.value = fx + (cx.value - fx) * k; cy.value = fy + (cy.value - fy) * k; s.value = to;
      }
      settle(false, false);
      grid.value = 1;
      clearTimeout(quiet);
      quiet = setTimeout(() => { grid.value = withTiming(0, { duration: 300 }); }, 500);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); clearTimeout(quiet); };
  }, [g, s, deg, cx, cy, grid, settle, box.w]);

  // ---- The straighten ruler: drag it to turn the picture up to 45 degrees either way.
  const fineOf = (d: number) => { 'worklet'; return d - Math.round(d / 90) * 90; };
  useAnimatedReaction(() => Math.round(fineOf(deg.value) * 2) / 2, (v, was) => { if (v !== was) runOnJS(setFineLabel)(v); });
  const ruler = useMemo(() => {
    return Gesture.Pan()
      .minDistance(2)
      .onStart(() => { rd.value = deg.value; rq.value = Math.round(deg.value / 90) * 90; grid.value = withTiming(1, { duration: 120 }); })
      .onUpdate((e) => {
        const G = g.value;
        const fine = Math.max(-45, Math.min(45, rd.value - rq.value - e.translationX / G.stage / PX_PER_DEG));
        const to = rq.value + fine, dr = ((to - deg.value) * Math.PI) / 180;
        const c = Math.cos(dr), sn = Math.sin(dr);
        const x = cx.value, y = cy.value;
        cx.value = x * c - y * sn; cy.value = x * sn + y * c;
        deg.value = to;
        // Zoomed in as it turns, as a photo editor does, so the corners never show.
        settle(false, false);
      })
      .onEnd(() => { settle(true, true); grid.value = withTiming(0, { duration: 300 }); });
  }, [g, deg, cx, cy, grid, settle, rd, rq]);
  const ticks = useMemo(() => Array.from({ length: 91 }, (_, i) => i - 45), []);
  const rulerW = Math.min(300, (wide ? sideW : box.w) - 40);
  const tickStyle = useAnimatedStyle(() => ({ transform: [{ translateX: rulerW / 2 - (fineOf(deg.value) + 45) * PX_PER_DEG }] }));

  // ---- Buttons.
  const level = () => goTo({ s: s.value, deg: Math.round(deg.value / 90) * 90, cx: cx.value, cy: cy.value });
  const turn = (by: number) => {
    playSfx('buttonTap');
    const G = g.value;
    const from = snapAngle(deg.value), to = from + by, r = (by * Math.PI) / 180;
    // Keep how far in it was, measured against what covers the frame at each angle.
    const zoom = s.value / coverScale(G.W, G.H, G.fw, G.fh, from);
    goTo({ s: zoom * coverScale(G.W, G.H, G.fw, G.fh, to), deg: to, cx: cx.value * Math.cos(r) - cy.value * Math.sin(r), cy: cx.value * Math.sin(r) + cy.value * Math.cos(r) });
  };
  const mirror = () => {
    playSfx('buttonTap');
    // The frame shows its own mirror image: the picture flips, the turn reverses, the offset swaps sides.
    const next = !mirrored;
    setMirrored(next);
    flip.value = withTiming(next ? -1 : 1, EASE);
    goTo({ s: s.value, deg: -deg.value, cx: -cx.value, cy: cy.value });
  };
  /** Framing presets, as fractions of the picture measured from its middle. */
  const presets: { label: string; zoom: number; py: number }[] = mask
    ? [{ label: 'Whole', zoom: 1, py: 0 }, { label: 'Upper body', zoom: 1.5, py: -0.12 }, { label: 'Face', zoom: 2.4, py: -0.2 }]
    : [{ label: 'Whole', zoom: 1, py: 0 }, { label: 'Closer', zoom: 1.6, py: 0 }];
  const preset = (p: { zoom: number; py: number }) => {
    playSfx('buttonTap');
    const G = g.value, d = snapAngle(deg.value);
    goTo(viewAt(coverScale(G.W, G.H, G.fw, G.fh, d) * p.zoom, d, 0, p.py * G.H));
  };
  const reset = () => {
    playSfx('buttonTap');
    setMirrored(false);
    flip.value = withTiming(1, EASE);
    const G = g.value;
    goTo({ s: coverScale(G.W, G.H, G.fw, G.fh, 0), deg: 0, cx: 0, cy: 0 });
  };

  const done = useCallback(() => {
    if (!src || busy) return;
    setBusy(true);
    playSfx('buttonTap');
    const G = g.value;
    const v = clampView({ s: s.value, deg: deg.value, cx: cx.value, cy: cy.value }, G.W, G.H, G.fw, G.fh);
    void bakeCrop(uri, src, v, G.fw, G.fh, mirrored)
      .then(onDone)
      // A crop that fails hands back the picture as it came, which is what the app did before this
      // existed. Losing somebody's upload to a rounding error would be a poor trade for a feature.
      .catch(() => onDone({ uri, width: src.width, height: src.height }))
      .finally(() => setBusy(false));
  }, [uri, src, busy, mirrored, g, s, deg, cx, cy, onDone]);

  // ---- Drawing.
  const layer = useAnimatedStyle(() => ({
    transform: [{ translateX: cx.value }, { translateY: cy.value }, { rotate: `${deg.value}deg` }, { scale: s.value / g.value.base }, { scaleX: flip.value }],
  }));
  const gridStyle = useAnimatedStyle(() => ({ opacity: grid.value * 0.55 }));
  const shade = `M0 0H${ws.w}V${ws.h}H0Z ` + (mask ? placePath(mask.d, fw / mask.vw, fh / mask.vh, left, top) : `M${left} ${top}h${fw}v${fh}h${-fw}Z`);

  // The true-size preview: beside the controls when wide, in the workspace's corner on a phone.
  const pW = mask?.previewW ? Math.min(mask.previewW, wide ? mask.previewW : (ws.w - fw) / 2 - 14) : 0;
  const showPreview = pW >= 44 && !!src;
  const pz = pW / fw;
  const previewLayer = useAnimatedStyle(() => ({
    transform: [{ translateX: cx.value * pz }, { translateY: cy.value * pz }, { rotate: `${deg.value}deg` }, { scale: (s.value / g.value.base) * pz }, { scaleX: flip.value }],
  }));
  const preview = showPreview && mask ? (
    <View pointerEvents="none" accessibilityLabel="How it will look on the sheet" style={{ alignItems: 'center', gap: 4 }}>
      <View style={{ width: pW * (art?.w ?? 1), height: pW / aspect * (art?.h ?? 1) }}>
        <View style={{ position: 'absolute', left: -(art?.x ?? 0) * pW, top: -(art?.y ?? 0) * (pW / aspect), width: pW, height: pW / aspect, overflow: 'hidden', backgroundColor: Rune.panel }}>
          <Animated.View style={[{ position: 'absolute', left: pW / 2 - (W * base) / 2, top: pW / aspect / 2 - (H * base) / 2, width: W * base, height: H * base }, previewLayer]}>
            <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="stretch" />
          </Animated.View>
          <Svg style={{ position: 'absolute', left: 0, top: 0 }} width={pW} height={pW / aspect}>
            <Path d={`M0 0H${pW}V${pW / aspect}H0Z ` + placePath(mask.d, pW / mask.vw, pW / aspect / mask.vh, 0, 0)} fill={Rune.panel} fillRule="evenodd" />
          </Svg>
        </View>
        {art ? <Image source={art.source} style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }} resizeMode="stretch" /> : null}
      </View>
      {/* On a phone the preview is narrower than its label, which would push it over the frame. */}
      {wide ? <Text style={{ color: Rune.muted, fontSize: 10, fontFamily: Body.semibold, textTransform: 'uppercase', letterSpacing: 0.6 }}>On the sheet</Text> : null}
    </View>
  ) : null;

  const hint = mouse
    ? 'Drag to move. Scroll to zoom, Shift and scroll to turn. Double click to zoom in or out.'
    : 'Drag to move. Pinch to zoom. Twist two fingers to turn. Double tap to zoom in or out.';

  const controls = (
    <View style={{ gap: 10, width: wide ? sideW - 40 : '100%', paddingHorizontal: wide ? 0 : 16, alignItems: 'center' }}>
      {/* Straighten */}
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Pressable onPress={level} accessibilityRole="button" accessibilityLabel="Straighten. Tap to level the picture" hitSlop={8}>
          <Text style={{ color: fineLabel ? Rune.goldText : Rune.muted, fontSize: 11, fontFamily: Body.bold, letterSpacing: 0.4 }}>
            {fineLabel ? `TURNED ${fineLabel > 0 ? '+' : ''}${fineLabel}°, TAP TO LEVEL` : 'STRAIGHTEN'}
          </Text>
        </Pressable>
        <GestureDetector gesture={ruler}>
          <View style={{ width: rulerW, height: 34, overflow: 'hidden' }} accessibilityLabel="Straighten ruler. Drag sideways to turn the picture">
            <Animated.View style={[{ position: 'absolute', left: 0, top: 0, height: 34, width: 91 * PX_PER_DEG }, tickStyle]}>
              {ticks.map((t) => (
                <View key={t} style={{ position: 'absolute', left: (t + 45) * PX_PER_DEG, top: t % 15 === 0 ? 6 : t % 5 === 0 ? 11 : 15, width: 1, height: t % 15 === 0 ? 22 : t % 5 === 0 ? 14 : 8, backgroundColor: t === 0 ? Rune.goldText : 'rgba(249,214,141,0.45)' }} />
              ))}
            </Animated.View>
            <View pointerEvents="none" style={{ position: 'absolute', left: rulerW / 2 - 1, top: 0, width: 2, height: 34, backgroundColor: Rune.red }} />
          </View>
        </GestureDetector>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, width: '100%' }}>
        <RuneButton label="Turn left" kind="ghost" height={34} dense style={{ flex: 1 }} onPress={() => turn(-90)} muteSfx />
        <RuneButton label="Turn right" kind="ghost" height={34} dense style={{ flex: 1 }} onPress={() => turn(90)} muteSfx />
        <RuneButton label={mirrored ? 'Unmirror' : 'Mirror'} kind="ghost" height={34} dense style={{ flex: 1 }} onPress={mirror} muteSfx />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, width: '100%' }}>
        {presets.map((p) => <RuneButton key={p.label} label={p.label} kind="secondary" height={34} dense style={{ flex: 1 }} onPress={() => preset(p)} muteSfx />)}
        <RuneButton label="Reset" kind="ghost" height={34} dense style={{ flex: 1 }} onPress={reset} muteSfx />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, width: '100%' }}>
        <RuneButton label="Cancel" kind="ghost" height={44} style={{ flex: 1 }} onPress={onCancel} />
        <RuneButton label={busy ? 'Cropping' : 'Use this'} kind="primary" height={44} style={{ flex: 1 }} disabled={busy || !src} onPress={done} />
      </View>
    </View>
  );

  return (
    <View
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 10005, backgroundColor: Rune.ink, paddingTop: insets.top, paddingBottom: insets.bottom, flexDirection: wide ? 'row' : 'column' }}
      onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {!wide ? (
        <View style={{ height: headerH, paddingHorizontal: 16, justifyContent: 'center' }}>
          <Text style={{ color: Rune.goldText, fontSize: 16, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>{title}</Text>
          <Text style={{ color: Rune.muted, fontSize: 10.5, fontFamily: Body.regular }} numberOfLines={2}>{hint}</Text>
        </View>
      ) : null}

      <GestureDetector gesture={gesture}>
        <View ref={wsRef} style={{ width: ws.w, height: ws.h, overflow: 'hidden', backgroundColor: '#000' }} accessibilityLabel="The picture. Drag, pinch or twist to place it in the frame">
          {src && ws.w > 0 ? (
            <Animated.View style={[{ position: 'absolute', left: ox - (W * base) / 2, top: oy - (H * base) / 2, width: W * base, height: H * base }, layer]}>
              <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="stretch" />
            </Animated.View>
          ) : null}
          {/* Everything the sheet will not show is shaded: outside the frame, and outside the mask in it. */}
          <Svg pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }} width={ws.w} height={ws.h}>
            <Path d={shade} fill={SHADE} fillRule="evenodd" />
            {!mask ? <Rect x={left} y={top} width={fw} height={fh} fill="none" stroke={Rune.goldEdge} strokeWidth={1.5} /> : null}
          </Svg>
          {/* Thirds, while it moves, to line an eye or a horizon up by. */}
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: fw, height: fh }, gridStyle]}>
            {[1, 2].map((i) => <View key={`v${i}`} style={{ position: 'absolute', left: (fw * i) / 3, top: 0, width: 1, height: fh, backgroundColor: Rune.ivory }} />)}
            {[1, 2].map((i) => <View key={`h${i}`} style={{ position: 'absolute', top: (fh * i) / 3, left: 0, height: 1, width: fw, backgroundColor: Rune.ivory }} />)}
          </Animated.View>
          {art ? (
            <Image source={art.source} resizeMode="stretch" style={{ position: 'absolute', left: left + art.x * fw, top: top + art.y * fh, width: art.w * fw, height: art.h * fh }} />
          ) : null}
          {!wide && preview ? <View pointerEvents="none" style={{ position: 'absolute', right: 8, top: 8 }}>{preview}</View> : null}
        </View>
      </GestureDetector>

      {wide ? (
        <View style={{ width: sideW, paddingHorizontal: 20, paddingVertical: 24, gap: 16, borderLeftWidth: 1, borderLeftColor: 'rgba(218,162,73,0.3)', backgroundColor: Rune.panel, justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ gap: 4, alignSelf: 'stretch' }}>
            <Text style={{ color: Rune.goldText, fontSize: 18, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>{title}</Text>
            <Text style={{ color: Rune.muted, fontSize: 11.5, fontFamily: Body.regular }}>{hint}</Text>
          </View>
          {preview}
          {controls}
        </View>
      ) : (
        <View style={{ height: controlsH, justifyContent: 'center' }}>{controls}</View>
      )}
    </View>
  );
}

/**
 * Bake the view into a new file: mirror, turn, then crop, in that order, which is the order the
 * preview's transforms apply in. Capped at 2048 px on its long side, which is more than any place the
 * app draws a portrait, so a 48 megapixel photo does not ride along in every character file.
 */
export async function bakeCrop(
  uri: string,
  src: { width: number; height: number },
  v: { s: number; deg: number; cx: number; cy: number },
  fw: number,
  fh: number,
  mirrored: boolean,
): Promise<CropResult> {
  const { ImageManipulator, FlipType, SaveFormat } = await import('expo-image-manipulator');
  // Measured on the picture the crop is actually taken from; `src` is only what the screen was drawn with.
  const context = ImageManipulator.manipulate(uri);
  const full = await context.renderAsync();
  const r = cropRect(rescaleView(v, src.width, full.width), full.width, full.height, fw, fh);
  full.release();
  if (mirrored) context.flip(FlipType.Horizontal);
  if (r.turned) context.rotate(v.deg);
  context.crop({ originX: r.originX, originY: r.originY, width: r.width, height: r.height });
  if (Math.max(r.width, r.height) > 2048) context.resize(r.width >= r.height ? { width: 2048 } : { height: 2048 });
  const image = await context.renderAsync();
  const out = await image.saveAsync({ compress: 0.92, format: SaveFormat.JPEG });
  context.release();
  image.release();
  return { uri: out.uri, width: out.width, height: out.height };
}
