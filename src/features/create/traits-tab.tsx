import { useDesktopPage } from '@/hooks/use-desktop';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ArtImage } from '@/components/art-image';
import { ChamferBox } from '@/components/chamfer-box';
import { RuneButton } from '@/components/rune-button';
import { showToast } from '@/components/toast';
import { Body, Display, Rune } from '@/constants/theme';
import { Art } from '@/features/character-sheet/art';
import { formatModifier, TRAIT_ORDER, type TraitKey } from '@/features/character-sheet/character';
import { playSfx } from '@/lib/sfx';
import { TRAIT_POOL } from './create-constants';

/**
 * Trait distribution (#107, rulebook step 3): the pool chips (+2, +1, +1, 0, 0, −1) arm on tap;
 * tapping a trait banner places the armed value (swapping any previous value back to the pool);
 * tapping an assigned banner with nothing armed clears it. The banners are the sheet's own.
 */
/** Fire the spellcast guidance as a toast on the moments it is actually useful. */
function useSpellcastWarnings(spellcastLabel: string | null, spellcastMisplaced: boolean, highestLabel: string | null) {
  const prevSpellcast = useRef<string | null>(null);
  const warned = useRef(false);
  useEffect(() => {
    if (!spellcastLabel) return;
    // The subclass changed under an already-placed +2.
    if (prevSpellcast.current && prevSpellcast.current !== spellcastLabel && spellcastMisplaced) {
      showToast(`Your Spellcast trait is now ${spellcastLabel}, not ${prevSpellcast.current}. Your +2 is still on ${highestLabel}.`);
      warned.current = true;
    }
    prevSpellcast.current = spellcastLabel;
  }, [spellcastLabel, spellcastMisplaced, highestLabel]);
  useEffect(() => {
    if (!spellcastLabel) return;
    if (spellcastMisplaced && !warned.current) {
      showToast(`Your +2 is on ${highestLabel}. Casters usually want it on ${spellcastLabel}.`);
      warned.current = true;
    }
    if (!spellcastMisplaced) warned.current = false;
  }, [spellcastMisplaced, spellcastLabel, highestLabel]);
}

export function TraitsTab({ traits, onTraits, spellcastTrait }: { traits: Partial<Record<TraitKey, number>>; onTraits: (t: Partial<Record<TraitKey, number>>) => void; spellcastTrait?: TraitKey | null }) {
  const desktop = useDesktopPage();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<TraitKey | null>(null);
  // v0.25.0: the armed chip is identified by its POSITION in the pool, not by its value. The pool
  // holds two +1s and two 0s, so keying on the value meant tapping the second +1 armed "the +1", and
  // `pool.indexOf(1)` then lit the FIRST one. It worked, but it lit up the wrong chip, which reads as
  // the tap not registering.
  const [armedIndex, setArmedIndex] = useState<number | null>(null);

  // v0.21.0 item 6: once a spellcasting subclass is chosen, mark its Spellcast trait and warn when the
  // best trait (+2, the pool's max) is placed elsewhere — an easy way to accidentally build a weaker caster.
  const spellcastLabel = spellcastTrait ? TRAIT_ORDER.find((t) => t.key === spellcastTrait)?.label : undefined;
  const highestKey = TRAIT_ORDER.find((t) => traits[t.key] === 2)?.key;
  const highestLabel = highestKey ? TRAIT_ORDER.find((t) => t.key === highestKey)?.label : undefined;
  const spellcastMisplaced = !!spellcastTrait && highestKey !== undefined && highestKey !== spellcastTrait;
  useSpellcastWarnings(spellcastLabel ?? null, spellcastMisplaced, highestLabel ?? null);

  const assignedValues = TRAIT_ORDER.map((t) => traits[t.key]).filter((v): v is number => v !== undefined);
  const pool: number[] = [...TRAIT_POOL];
  for (const v of assignedValues) {
    const i = pool.indexOf(v);
    if (i >= 0) pool.splice(i, 1);
  }
  const assignedCount = assignedValues.length;
  // The pool is rebuilt every render, so an index left over from a previous one can dangle.
  const armed = armedIndex != null && armedIndex < pool.length ? pool[armedIndex] : null;

  const placeOn = (key: TraitKey, value = armed) => {
    // #258r2: creation traits play ONLY the assignment chime (the numpad tap sound belongs to the
    // sheet's trait buttons, not here).
    const next = { ...traits };
    if (value !== null) {
      next[key] = value;
      setArmedIndex(null);
      playSfx('cardSelect'); // assigning the armed modifier
    } else if (next[key] !== undefined) {
      delete next[key];
      playSfx('cardDeselect'); // clearing an assignment
    } else {
      return;
    }
    onTraits(next);
  };

  // v0.10.2 (Feature 2): roll the whole spread — shuffle the fixed pool (+2,+1,+1,0,0,−1) onto the traits.
  const randomize = () => {
    const p = [...TRAIT_POOL];
    const next: Partial<Record<TraitKey, number>> = {};
    for (const t of TRAIT_ORDER) next[t.key] = p.splice(Math.floor(Math.random() * p.length), 1)[0];
    setArmedIndex(null);
    playSfx('cardSelect');
    onTraits(next);
  };

  if (desktop) {
    const endDrag = () => { setDragIndex(null); setDropTarget(null); };
    const gold = Rune.goldBright;
    return (
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 14px 24px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 860, minWidth: 0, margin: 'auto', display: 'grid', gap: 24, containerType: 'inline-size' }}>
          <div style={{ display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0, color: Rune.ivory, fontFamily: Display.black, fontSize: 28 }}>Assign traits</h2>
              <p style={{ margin: '6px 0 0', color: Rune.muted, fontFamily: Body.medium, fontSize: 14 }}>
                {armed !== null ? `Choose a trait for ${formatModifier(armed)}.` : 'Drag a modifier onto a banner, or select it and choose a trait.'}
              </p>
            </div>
            <RuneButton label="Random" kind="ghost" height={44} muteSfx onPress={randomize} accessibilityLabel="Random traits" />
          </div>
          <ChamferBox chamfer={12} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1} style={{ padding: 14, gap: 10 }}>
            <Text style={{ color: Rune.goldText, fontFamily: Body.bold, fontSize: 13 }} accessibilityLiveRegion="polite">{assignedCount} of 6 assigned</Text>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, minHeight: 46 }}>
              {pool.map((value, i) => (
                <button key={`${value}-${i}`} type="button" draggable data-rk-native-drag aria-label={`Modifier ${formatModifier(value)}`}
                  aria-pressed={armedIndex === i}
                  onClick={() => { setArmedIndex(armedIndex === i ? null : i); playSfx('buttonTap'); }}
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', String(i)); event.dataTransfer.effectAllowed = 'move'; setArmedIndex(null); setDragIndex(i); }}
                  onDragEnd={endDrag}
                  style={{ minWidth: 54, height: 46, cursor: 'grab', background: armedIndex === i ? Rune.red : Rune.ink, color: Rune.ivory, border: `1px solid ${gold}`, borderRadius: 4, fontFamily: Display.black, fontSize: 21, opacity: dragIndex === i ? 0.55 : 1 }}>
                  {formatModifier(value)}
                </button>
              ))}
              {pool.length === 0 && <Text style={{ color: Rune.muted, fontSize: 14 }}>Select a trait to return its modifier to the pool.</Text>}
            </div>
          </ChamferBox>
          <style>{`
            .rk-trait-targets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
            @container (min-width: 708px) { .rk-trait-targets { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
            @container (max-width: 330px) { .rk-trait-targets { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
          `}</style>
          <div className="rk-trait-targets">
            {TRAIT_ORDER.map((trait) => {
              const value = traits[trait.key];
              const over = dropTarget === trait.key;
              return (
                <button key={trait.key} type="button" aria-label={`${trait.label}, ${value === undefined ? 'unassigned' : formatModifier(value)}`}
                  onClick={() => placeOn(trait.key)}
                  onDragOver={(event) => { if (dragIndex !== null) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropTarget(trait.key); } }}
                  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null); }}
                  onDrop={(event) => { event.preventDefault(); const value = dragIndex === null ? undefined : pool[dragIndex]; endDrag(); if (value !== undefined) placeOn(trait.key, value); }}
                  style={{ position: 'relative', height: 156, cursor: 'pointer', border: `1px solid ${over ? gold : 'transparent'}`, background: over ? Rune.panel : 'transparent', color: Rune.ivory, padding: 0 }}>
                  <View pointerEvents="none" style={{ position: 'absolute', top: 16, bottom: 0, width: 98, left: '50%', marginLeft: -49, opacity: value === undefined && !over ? 0.65 : 1 }}>
                    <ArtImage source={Art.traitBanner} fit="fill" />
                  </View>
                  <div style={{ position: 'relative', display: 'grid', justifyItems: 'center', gap: 4, pointerEvents: 'none' }}>
                    <View style={{ width: 51, height: 51 }}><ArtImage source={trait.icon} fit="contain" /></View>
                    <span style={{ fontFamily: Body.bold, color: Rune.goldText, fontSize: 12 }}>{trait.label}</span>
                    <strong style={{ fontFamily: Display.black, fontSize: 29 }}>{value === undefined ? '\u00b7' : formatModifier(value)}</strong>
                    <span style={{ fontFamily: Body.bold, color: gold, fontSize: 10, minHeight: 12 }}>{trait.key === spellcastTrait ? 'Spellcast' : ''}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <View style={{ flex: 1, paddingTop: 8 }}>
      {/* the pool */}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, minHeight: 40, alignItems: 'center' }}>
        {pool.length ? (
          pool.map((v, i) => {
            const isArmed = armedIndex === i;
            return (
              <Pressable
                key={`${v}-${i}`}
                onPress={() => { playSfx(isArmed ? 'floatMenuClose' : 'buttonTap'); setArmedIndex(isArmed ? null : i); }}
                accessibilityRole="button"
                accessibilityState={{ selected: isArmed }}
                accessibilityLabel={`Modifier ${formatModifier(v)}${isArmed ? ', armed. Tap a trait to place it' : ''}`}>
                <ChamferBox
                  chamfer={8}
                  fill={isArmed ? Rune.red : 'rgba(14,17,22,0.95)'}
                  stroke={isArmed ? 'transparent' : 'rgba(218,162,73,0.55)'}
                  strokeWidth={1.3}
                  style={{ width: 44, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: isArmed ? Rune.ivory : Rune.goldText, fontSize: 16, fontFamily: Display.black }}>{formatModifier(v)}</Text>
                </ChamferBox>
              </Pressable>
            );
          })
        ) : (
          <Text style={{ color: Rune.goldBright, fontSize: 11, fontFamily: Body.bold, letterSpacing: 1.4, textTransform: 'uppercase' }}>All modifiers placed</Text>
        )}
      </View>
      <Text style={{ color: Rune.muted, fontSize: 10, fontFamily: Body.medium, textAlign: 'center', marginTop: 2 }}>
        {armed !== null ? `Tap a trait to place ${formatModifier(armed)}` : pool.length ? `Tap a modifier, then a trait. Tap a trait to clear it.` : `${assignedCount}/6 set`}
      </Text>
      <View style={{ alignItems: 'center', marginTop: 8, marginBottom: 14 }}>
        <RuneButton label="Random" kind="ghost" dense height={30} muteSfx onPress={randomize} accessibilityLabel="Random traits" />
      </View>
      {/* the banners — the sheet's own art */}
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center', columnGap: 14, rowGap: 6, maxWidth: 3 * 92 + 2 * 14, alignSelf: 'center' }}>
        {TRAIT_ORDER.map((t) => {
          const v = traits[t.key];
          return (
            <Pressable
              key={t.key}
              onPress={() => placeOn(t.key)}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}, ${v !== undefined ? formatModifier(v) : 'unassigned'}`}
              style={{ width: 92, height: 150 }}>
              <View style={{ position: 'absolute', left: 6, top: 16, width: 80, height: 128, opacity: v !== undefined ? 1 : 0.55 }}>
                <ArtImage source={Art.traitBanner} fit="fill" />
              </View>
              <View style={{ position: 'absolute', left: 22, top: 0, width: 48, height: 50 }}>
                <ArtImage source={t.icon} fit="contain" />
              </View>
              <Text style={{ position: 'absolute', top: 56, left: 0, right: 0, textAlign: 'center', color: Rune.goldText, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.8, textTransform: 'uppercase' }}>
                {t.label.slice(0, 3)}
              </Text>
              {/* item 6: mark the Spellcast trait right on its banner. */}
              {t.key === spellcastTrait ? (
                <Text numberOfLines={1} style={{ position: 'absolute', top: 108, left: 10, right: 10, textAlign: 'center', color: Rune.goldBright, fontSize: 7.5, fontFamily: Body.bold, letterSpacing: 0.4, textTransform: 'uppercase' }}>
                  ✦ Spellcast
                </Text>
              ) : null}
              <Text
                style={{
                  position: 'absolute',
                  top: 76,
                  left: 0,
                  right: 0,
                  textAlign: 'center',
                  color: v !== undefined ? (v < 0 ? '#E2705A' : Rune.ivory) : 'rgba(147,142,136,0.7)',
                  fontSize: v !== undefined ? 24 : 18,
                  fontFamily: Display.black,
                }}>
                {v !== undefined ? formatModifier(v) : '·'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
