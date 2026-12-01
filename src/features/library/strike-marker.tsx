/**
 * WHERE A PICTURE'S FEATURES ARE (owner, v0.50.8).
 *
 * A whole-picture ancestry is one image, so the app cannot see its two features to strike one through in a mixed
 * ancestry. The author draws the strike lines here, over the picture, for Feature 1 and Feature 2, and the sheet
 * draws the lines of the feature a character does not keep, the way the printed ancestries are struck.
 *
 * Two editors, on purpose (owner: "don't confuse tap controls with nice precision mouse control"):
 *  - DESKTOP: drag across the picture to draw a line exactly where it goes; click a line to pick it, Delete removes it.
 *  - PHONE: tap where a line goes and it spans the card; the picked line is nudged up and down and its ends moved
 *    in and out with large buttons, because a fingertip cannot place a 2px line.
 */
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { ArtImage } from '@/components/art-image';
import { ChamferBox } from '@/components/chamfer-box';
import { RuneButton } from '@/components/rune-button';
import { Body, Display, Rune } from '@/constants/theme';
import { FORGED_H, FORGED_W } from '@/features/create/components/forged-card';
import type { StrikeMark } from '@/lib/library';
import { playSfx } from '@/lib/sfx';

export type Strikes = { a: StrikeMark[]; b: StrikeMark[] };
type Side = 'a' | 'b';

/** Feature 1 in gold, Feature 2 in the app's red, so the two sets read apart while they are drawn. */
const TINT: Record<Side, string> = { a: Rune.goldBright, b: Rune.red };
const NAME: Record<Side, string> = { a: 'Feature 1', b: 'Feature 2' };
/** A new phone line spans the card's text column, like the printed strikes. */
const SPAN = { x0: 0.065, x1: 0.935 };
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

export function StrikeMarker({ image, initial, owner, desktop, onSave, onClose }: {
  image: string;
  initial?: Strikes;
  /** Which feature the card's modifiers belong to. */
  owner: 1 | 2;
  desktop: boolean;
  onSave: (strikes: Strikes | undefined, owner: 1 | 2) => void;
  onClose: () => void;
}) {
  const [marks, setMarks] = useState<Strikes>(() => ({ a: [...(initial?.a ?? [])], b: [...(initial?.b ?? [])] }));
  const [side, setSide] = useState<Side>('a');
  const [picked, setPicked] = useState<number | null>(null);
  const [preview, setPreview] = useState<Side | null>(null);
  const [own, setOwn] = useState<1 | 2>(owner);
  const picRef = useRef<View>(null);
  const { width: winW, height: winH } = useWindowDimensions();
  // The picture as large as the window allows, at the card's own shape.
  const cardH = desktop ? Math.min(winH - 140, 900) : Math.min(winH * 0.62, ((winW - 32) * FORGED_H) / FORGED_W);
  const cardW = (cardH * FORGED_W) / FORGED_H;

  const lines = marks[side];
  const setLines = (next: StrikeMark[]) => setMarks((m) => ({ ...m, [side]: next }));
  const add = (m: StrikeMark) => { playSfx('buttonTap'); setLines([...lines, m]); setPicked(lines.length); };
  const remove = (i: number) => { playSfx('buttonTap'); setLines(lines.filter((_, j) => j !== i)); setPicked(null); };
  const change = (i: number, patch: Partial<StrikeMark>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pickSide = (s: Side) => { playSfx('buttonTap'); setSide(s); setPicked(null); };
  const save = () => {
    playSfx('buttonTap');
    onSave(marks.a.length || marks.b.length ? marks : undefined, own);
  };

  // Desktop: Delete or Backspace removes the picked line; Escape closes.
  useEffect(() => {
    if (!desktop || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && picked !== null) { e.preventDefault(); remove(picked); }
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const picture = (
    <View style={{ width: cardW, height: cardH, backgroundColor: Rune.ink }}>
      <ArtImage source={{ uri: image }} fit="contain" />
      {(['a', 'b'] as Side[]).map((s) =>
        marks[s].map((l, i) => {
          const showing = preview ? preview === s : true;
          if (!showing) return null;
          const on = s === side && i === picked && !preview;
          const sw = preview ? Math.max(2, cardH * 0.0055) : on ? 4 : 3;
          return (
            <View key={`${s}${i}`} pointerEvents="none"
              style={{ position: 'absolute', left: l.x0 * cardW, top: l.y * cardH - sw / 2, width: (l.x1 - l.x0) * cardW, height: sw, borderRadius: sw / 2,
                backgroundColor: preview ? Rune.inkText : TINT[s], opacity: preview || s === side ? 1 : 0.45,
                ...(on ? { boxShadow: `0 0 0 2px ${Rune.ink}, 0 0 10px ${TINT[s]}` } : null) } as object} />
          );
        }),
      )}
    </View>
  );

  const tabs = (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {(['a', 'b'] as Side[]).map((s) => (
        <Pressable key={s} onPress={() => pickSide(s)} accessibilityRole="tab" accessibilityState={{ selected: side === s }} style={{ flex: desktop ? undefined : 1 }}>
          <ChamferBox chamfer={6} fill={side === s ? 'rgba(224,181,99,0.12)' : 'transparent'} stroke={side === s ? TINT[s] : 'rgba(218,162,73,0.35)'} strokeWidth={1.4}
            style={{ height: desktop ? 40 : 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: TINT[s] }} />
            <Text style={{ color: side === s ? Rune.ivory : Rune.goldText, fontSize: 13, fontFamily: Body.bold }}>{`${NAME[s]} lines`}</Text>
            <Text style={{ color: Rune.muted, fontSize: 12, fontFamily: Body.medium }}>{marks[s].length}</Text>
          </ChamferBox>
        </Pressable>
      ))}
    </View>
  );

  const ownerPick = (
    <View style={{ gap: 6 }}>
      <Text style={{ color: Rune.goldText, fontSize: 11, fontFamily: Body.bold, letterSpacing: 1.2, textTransform: 'uppercase' }}>The card&apos;s modifiers come from</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([1, 2] as const).map((n) => (
          <View key={n} style={{ flex: 1 }}>
            <RuneButton label={`Feature ${n}`} kind={own === n ? 'secondary' : 'ghost'} dense height={desktop ? 36 : 44} onPress={() => { playSfx('buttonTap'); setOwn(n); }} />
          </View>
        ))}
      </View>
      <Text style={{ color: Rune.muted, fontSize: 12, fontFamily: Body.medium, lineHeight: 17 }}>A mixed ancestry that crosses that feature out drops them, Multiple wielding included.</Text>
    </View>
  );

  const previewPick = (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {(['a', 'b'] as Side[]).map((s) => (
        <View key={s} style={{ flex: 1 }}>
          <RuneButton label={preview === s ? 'Back to editing' : `Show ${NAME[s]} crossed out`} kind="ghost" dense height={desktop ? 36 : 44} onPress={() => { playSfx('buttonTap'); setPreview(preview === s ? null : s); }} />
        </View>
      ))}
    </View>
  );

  const footer = (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}><RuneButton label="Cancel" kind="ghost" height={desktop ? 42 : 48} onPress={onClose} /></View>
      <View style={{ flex: 1 }}><RuneButton label="Save the lines" kind="primary" height={desktop ? 42 : 48} onPress={save} /></View>
    </View>
  );

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(6,8,13,0.94)' }}>
        {desktop ? (
          <View style={{ flex: 1, flexDirection: 'row', gap: 36, padding: 40, justifyContent: 'center' }}>
            <DeskCanvas width={cardW} height={cardH} lines={preview ? [] : lines} tint={TINT[side]} onDraw={add} onPick={setPicked} picked={picked}>
              {picture}
            </DeskCanvas>
            <ScrollView style={{ width: 380, flexGrow: 0 }} contentContainerStyle={{ gap: 18 }}>
              <Text style={{ color: Rune.ivory, fontSize: 26, fontFamily: Display.black, letterSpacing: 0.6, textTransform: 'uppercase' }}>Mark the features</Text>
              <Text style={{ color: Rune.muted, fontSize: 13.5, fontFamily: Body.medium, lineHeight: 20 }}>
                Pick a feature, then drag across each line of its text on the picture. In a mixed ancestry the app strikes through the lines of the feature a character does not keep. Click a line to pick it; Delete removes it.
              </Text>
              {tabs}
              {picked !== null && lines[picked] ? (
                <RuneButton label="Delete the picked line" kind="ghost" dense height={36} onPress={() => remove(picked)} />
              ) : null}
              {lines.length ? <RuneButton label={`Clear ${NAME[side]}`} kind="ghost" dense height={36} onPress={() => { playSfx('buttonTap'); setLines([]); setPicked(null); }} /> : null}
              {previewPick}
              {ownerPick}
              {footer}
            </ScrollView>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 44, gap: 14, alignItems: 'stretch' }}>
            <Text style={{ color: Rune.ivory, fontSize: 20, fontFamily: Display.black, letterSpacing: 0.6, textTransform: 'uppercase', textAlign: 'center' }}>Mark the features</Text>
            <Text style={{ color: Rune.muted, fontSize: 13, fontFamily: Body.medium, lineHeight: 19, textAlign: 'center' }}>Tap where each line of the feature&apos;s text is. Then move the picked line with the buttons below.</Text>
            {tabs}
            <View style={{ alignItems: 'center' }}>
              <Pressable
                ref={picRef}
                disabled={!!preview}
                onPress={(e) => {
                  // Measured against where the picture is on screen: the tap's own offset is relative to whatever
                  // was under the finger (on the web, the image inside), not to the picture.
                  const pageY = e.nativeEvent.pageY;
                  picRef.current?.measureInWindow((_x, top, _w, h) => {
                    const y = clamp01((pageY - top) / (h || cardH));
                    if (!Number.isFinite(y)) return;
                    // A tap on a line picks it; anywhere else adds one there.
                    const near = lines.findIndex((l) => Math.abs(l.y - y) * cardH < 14);
                    if (near >= 0) { playSfx('buttonTap'); setPicked(near); } else add({ y: round(y), ...SPAN });
                  });
                }}
                accessibilityRole="button" accessibilityLabel={`The card picture. Tap to add a line for ${NAME[side]}`}>
                {picture}
              </Pressable>
            </View>
            {picked !== null && lines[picked] && !preview ? (
              <PhoneNudge line={lines[picked]} onChange={(p) => change(picked, p)} onDelete={() => remove(picked)} />
            ) : (
              <Text style={{ color: Rune.muted, fontSize: 12.5, fontFamily: Body.medium, textAlign: 'center' }}>{lines.length ? 'Tap a line to move it or delete it.' : `No lines for ${NAME[side]} yet.`}</Text>
            )}
            {previewPick}
            {ownerPick}
            {footer}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

/** The phone's controls for the picked line: big buttons, small steps. */
function PhoneNudge({ line, onChange, onDelete }: { line: StrikeMark; onChange: (p: Partial<StrikeMark>) => void; onDelete: () => void }) {
  const STEP = 0.004;
  const btn = (label: string, a11y: string, f: () => void) => (
    <Pressable onPress={() => { playSfx('buttonTap'); f(); }} accessibilityRole="button" accessibilityLabel={a11y} style={{ flex: 1 }}>
      <ChamferBox chamfer={6} fill="rgba(20,24,31,0.9)" stroke="rgba(218,162,73,0.45)" strokeWidth={1.2} style={{ height: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: Rune.ivory, fontSize: 14, fontFamily: Body.bold }}>{label}</Text>
      </ChamferBox>
    </Pressable>
  );
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {btn('Up', 'Move the line up', () => onChange({ y: round(clamp01(line.y - STEP)) }))}
        {btn('Down', 'Move the line down', () => onChange({ y: round(clamp01(line.y + STEP)) }))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {btn('Start in', 'Move the start of the line right', () => onChange({ x0: round(Math.min(line.x1 - 0.05, line.x0 + 0.01)) }))}
        {btn('Start out', 'Move the start of the line left', () => onChange({ x0: round(clamp01(line.x0 - 0.01)) }))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {btn('End in', 'Move the end of the line left', () => onChange({ x1: round(Math.max(line.x0 + 0.05, line.x1 - 0.01)) }))}
        {btn('End out', 'Move the end of the line right', () => onChange({ x1: round(clamp01(line.x1 + 0.01)) }))}
      </View>
      <RuneButton label="Delete this line" kind="ghost" height={44} onPress={onDelete} />
    </View>
  );
}

/**
 * The desktop's drawing surface: press where a line starts and let go where it ends (it stays level, at the height you
 * pressed). A press that hardly moves picks the nearest line instead.
 */
function DeskCanvas({ width, height, lines, tint, onDraw, onPick, picked, children }: {
  width: number; height: number; lines: StrikeMark[]; tint: string; onDraw: (m: StrikeMark) => void; onPick: (i: number | null) => void; picked: number | null; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [draft, setDraft] = useState<{ y: number; x0: number; x1: number } | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) };
  };
  return (
    <div
      ref={ref}
      style={{ position: 'relative', width, height, cursor: 'crosshair', userSelect: 'none', touchAction: 'none' }}
      onPointerDown={(e) => {
        const p = at(e);
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDraft({ y: p.y, x0: p.x, x1: p.x });
      }}
      onPointerMove={(e) => {
        const p = at(e);
        setHoverY(p.y);
        if (draft) setDraft({ ...draft, x1: p.x });
      }}
      onPointerLeave={() => setHoverY(null)}
      onPointerUp={() => {
        if (!draft) return;
        const x0 = Math.min(draft.x0, draft.x1), x1 = Math.max(draft.x0, draft.x1);
        setDraft(null);
        if ((x1 - x0) * width < 8) {
          // A click: pick the line it is on, or nothing.
          const near = lines.findIndex((l) => Math.abs(l.y - draft.y) * height < 8 && draft.x0 >= l.x0 - 0.02 && draft.x0 <= l.x1 + 0.02);
          onPick(near >= 0 ? near : null);
          return;
        }
        onDraw({ y: round(draft.y), x0: round(x0), x1: round(x1) });
      }}>
      {children}
      {/* Where a line would go, while the pointer is over the picture. */}
      {hoverY !== null && !draft ? <div style={{ position: 'absolute', left: 0, right: 0, top: hoverY * height, height: 1, background: 'rgba(255,255,255,0.25)', pointerEvents: 'none' }} /> : null}
      {draft ? (
        <div style={{ position: 'absolute', left: Math.min(draft.x0, draft.x1) * width, top: draft.y * height - 2, width: Math.abs(draft.x1 - draft.x0) * width, height: 4, borderRadius: 2, background: tint, pointerEvents: 'none' }} />
      ) : null}
      {picked !== null && lines[picked] ? (
        <div style={{ position: 'absolute', right: -10, top: lines[picked].y * height - 8, width: 6, height: 16, background: tint, pointerEvents: 'none' }} />
      ) : null}
    </div>
  );
}
