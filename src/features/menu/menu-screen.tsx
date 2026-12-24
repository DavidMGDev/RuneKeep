import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Polygon, Polyline, Rect, Stop } from 'react-native-svg';

import { ArtImage } from '@/components/art-image';
import { AppScreen } from '@/components/app-screen';
import { FitLine } from '@/components/fit-line';
import { ChamferBox } from '@/components/chamfer-box';
import { LoadingScreen } from '@/components/loading-screen';
import { appVersion, UpdateBanner } from '@/components/update-banner';
import { Body, Display, Rune } from '@/constants/theme';
import { CATALOG } from '@/data/catalog';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { showToast } from '@/components/toast';
import { resetTours, shouldShow } from '@/lib/onboarding-store';
import { useLayout } from '@/hooks/use-layout';
import { DESKTOP_PAGE_PAD, useDesktopPage } from '@/hooks/use-desktop';
import { playSfx, preloadSfx , sfxDiagnostics } from '@/lib/sfx';
import { applyStoredMute, setUiMuted } from '@/lib/sfx-prefs';


const THUMB_W = 76;

/** The group's shared campaign book, a site of its own. It opens only on a device that has already used an invite link. */
const CAMPAIGN_BOOK_URL = 'https://godsrumble.pages.dev';
const openCampaignBook = () => {
  playSfx('buttonTap');
  Linking.openURL(CAMPAIGN_BOOK_URL).catch(() => showToast('Could not open the campaign book.'));
};

/**
 * One ambient row of LOD thumbs drifting sideways forever. Pure transform animation on a single
 * row container (no per-card work), thumbs only (~9KB each) — decorative cost ≈ one full card.
 */
function DriftRow({ y, cards, duration, reverse, opacity, thumbW = THUMB_W }: { y: number; cards: { thumb: number; id: string }[]; duration: number; reverse?: boolean; opacity: number; thumbW?: number }) {
  const { width: screenW } = useLayout();
  const thumbH = Math.round(thumbW * (263 / 188));
  const gap = thumbW === THUMB_W ? 14 : Math.round(thumbW * 0.18);
  const span = cards.length * (thumbW + gap);
  const x = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    x.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
  }, [x, duration, reduced]);
  // v0.24.0: BOTH directions now travel the same window, `-span` to `0`. The reverse row used to
  // start at `screenW - span` and travel to `+span`, which walks the strip clean off the right of
  // the screen: the gap on its left grew for the whole two-minute cycle and then snapped back. That
  // is the "middle row is short on the left" the owner saw, and it was never a seam, it was the row
  // leaving. Anchored at `left: 0`, the strip covers `[-span, copies*span - span]` at every offset.
  const style = useAnimatedStyle(() => {
    const t = reverse ? 1 - x.value : x.value;
    return { transform: [{ translateX: -t * span }] };
  });
  // Enough copies that the strip still reaches the right edge at the furthest offset. Two was fine
  // on a 412dp phone and is not on anything wider, which is the other half of the same bug.
  const copies = Math.max(2, Math.ceil(screenW / span) + 1);
  const strip = Array.from({ length: copies }, () => cards).flat();
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: y, height: thumbH, opacity }} pointerEvents="none">
      <Animated.View style={[{ flexDirection: 'row', gap, position: 'absolute', left: 0 }, style]}>
        {strip.map((c, i) => (
          <View key={`${c.id}-${i}`} style={{ width: thumbW, height: thumbH, transform: [{ rotate: i % 2 ? '2.5deg' : '-2deg' }] }}>
            <ArtImage source={c.thumb} fit="contain" />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

function MenuAction({ label, sub, glyph, onPress, delayIndex, locked, labelSize = 24 }: { label: string; sub: string; glyph: 'characters' | 'cards' | 'campaigns'; onPress: () => void; delayIndex: number; locked?: boolean; /** Three across on a desktop window: a size that fits "Characters" (fit-to-width does nothing on web). */ labelSize?: number }) {
  // Web (the verify pipeline) renders the settled state directly — the entrance is native-only.
  const enter = useSharedValue(Platform.OS === 'web' ? 1 : 0);
  const press = useSharedValue(1);
  const lift = useSharedValue(0);
  const [hover, setHover] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    enter.value = reduced ? 1 : withSpring(1, { damping: 18, stiffness: 90, mass: 0.9 });
  }, [enter, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: enter.value * (locked ? 0.42 : 1),
    transform: [{ translateY: (1 - enter.value) * (26 + delayIndex * 14) - lift.value * 4 }, { scale: press.value }],
  }));
  // DM Mode (PRD #2): the same chrome drained of gold into the desaturated Golden-Gear-Edit palette.
  const edge = hover ? Rune.goldBright : Rune.goldEdge;
  const bright = Rune.goldBright;
  const accent = Rune.red;
  const ivory = Rune.ivory;
  const muted = Rune.muted;
  return (
    <Animated.View style={style}>
      <Pressable
        onPress={onPress}
        // A pointer resting on the gate lifts it and lights its edge (desktop; touch never hovers).
        onHoverIn={() => { setHover(true); lift.value = reduced ? 1 : withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) }); }}
        onHoverOut={() => { setHover(false); lift.value = reduced ? 0 : withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }); }}
        onPressIn={() => {
          press.value = withSpring(0.97, { damping: 22, stiffness: 320, mass: 0.6 });
        }}
        onPressOut={() => {
          press.value = withSpring(1, { damping: 22, stiffness: 320, mass: 0.6 });
        }}
        accessibilityRole="button"
        accessibilityLabel={locked ? `${label}, locked` : label}>
        <ChamferBox chamfer={14} fill="rgba(14,17,22,0.92)" stroke={edge} strokeWidth={1.4} style={{ height: 108, justifyContent: 'center', paddingHorizontal: 22 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            <Svg width={44} height={44} viewBox="0 0 44 44">
              {glyph === 'characters' ? (
                <>
                  {/* helm: chamfered shield silhouette */}
                  <Polygon points="22,3 38,10 38,24 22,41 6,24 6,10" fill="none" stroke={edge} strokeWidth={2} strokeLinejoin="miter" />
                  <Polyline points="14,18 22,26 30,18" fill="none" stroke={accent} strokeWidth={2.6} strokeLinejoin="miter" />
                </>
              ) : glyph === 'campaigns' ? (
                <>
                  {/* a banner on its pole: the flag a campaign rides under */}
                  <Polyline points="9,41 9,4" fill="none" stroke={edge} strokeWidth={2} />
                  <Polygon points="9,6 36,6 30,14 36,22 9,22" fill="none" stroke={bright} strokeWidth={2} strokeLinejoin="miter" />
                  <Polyline points="15,14 24,14" fill="none" stroke={accent} strokeWidth={2.6} />
                </>
              ) : (
                <>
                  {/* fanned cards */}
                  <Polygon points="8,12 22,8 26,26 12,30" fill="none" stroke={edge} strokeWidth={2} strokeLinejoin="miter" />
                  <Polygon points="20,10 34,12 32,32 18,30" fill={Rune.ink} stroke={bright} strokeWidth={2} strokeLinejoin="miter" />
                </>
              )}
            </Svg>
            <View style={{ flex: 1, minWidth: 0 }}>
              <FitLine style={{ color: ivory, fontSize: labelSize, fontFamily: Display.black, letterSpacing: labelSize < 24 ? 1.2 : 2, textTransform: 'uppercase' }}>{label}</FitLine>
              <FitLine minScale={0.7} style={{ color: muted, fontSize: 12, fontFamily: Body.medium, letterSpacing: 0.4, marginTop: 3 }}>{locked ? 'Set a party active to unlock' : sub}</FitLine>
            </View>
            <Svg width={16} height={16} viewBox="0 0 16 16">
              <Polyline points="5,2 12,8 5,14" fill="none" stroke={edge} strokeWidth={2.2} strokeLinejoin="miter" />
            </Svg>
          </View>
        </ChamferBox>
      </Pressable>
    </Animated.View>
  );
}

/** The small "DM Mode" / "Player Mode" toggle below the actions (PRD #1). */
/**
 * CAMPAIGNS, in one press (v0.42.4, owner).
 *
 * This was the DM Mode toggle: a switch that changed which two destinations the menu offered, so
 * reaching a campaign was two presses through a control that named a mode rather than a place. The
 * owner's fix is the obvious one: name the place. It still turns DM mode on, because the menu's other
 * half depends on it, but that is now a side effect of going somewhere rather than the whole point of
 * the button.
 */
function CampaignsButton({ onPress }: { onPress: () => void }) {
  return <SmallButton label="Campaigns" hint="Campaigns, for running a game" onPress={onPress} />;
}

/** Leaves the app for the campaign book's own site. */
function CampaignBookButton() {
  return <SmallButton label="Campaign book" hint="Campaign book, opens in your browser" role="link" onPress={openCampaignBook} />;
}

function SmallButton({ label, hint, role = 'button', onPress }: { label: string; hint: string; role?: 'button' | 'link'; onPress: () => void }) {
  const press = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  return (
    <Animated.View style={[anim, { alignSelf: 'center' }]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => { press.value = withSpring(0.95, { damping: 22, stiffness: 320, mass: 0.6 }); }}
        onPressOut={() => { press.value = withSpring(1, { damping: 22, stiffness: 320, mass: 0.6 }); }}
        accessibilityRole={role}
        accessibilityLabel={hint}>
        <ChamferBox chamfer={8} fill="rgba(14,17,22,0.9)" stroke={Rune.goldEdge} strokeWidth={1.3} style={{ height: 38, justifyContent: 'center', paddingHorizontal: 20 }}>
          <Text style={{ color: Rune.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 2.4, textTransform: 'uppercase' }}>{label}</Text>
        </ChamferBox>
      </Pressable>
    </Animated.View>
  );
}

/**
 * The main-menu UI-sound mute (v0.19.1 item 6): a speaker glyph that gains a slash when muted.
 *
 * v0.27.1: HOLD it to see what the audio engine is doing. There is no console on the device people
 * play on, and a sound that fails to load is deliberately silent, so an app with broken audio looks
 * exactly like one with the volume down. Reporting "no sound" should not be the only way to find out.
 */
function MuteToggle({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  const press = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const edge = muted ? Rune.red : Rune.goldEdge;
  const glyph = muted ? Rune.red : Rune.goldText;
  return (
    <Animated.View style={anim}>
      <Pressable
        onPress={onToggle}
        onLongPress={() => showToast(sfxDiagnostics(), 'info')}
        onPressIn={() => { press.value = withSpring(0.95, { damping: 22, stiffness: 320, mass: 0.6 }); }}
        onPressOut={() => { press.value = withSpring(1, { damping: 22, stiffness: 320, mass: 0.6 }); }}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute UI sounds' : 'Mute UI sounds'}
        accessibilityState={{ selected: muted }}>
        {/* v0.27.1: when it is off, SAY so. A crossed-out speaker is the convention and it was still
            being misread as a styling quirk, which is a bad way to spend a week wondering why the app
            is silent. The word only appears in the state worth explaining. */}
        <ChamferBox chamfer={8} fill="rgba(14,17,22,0.9)" stroke={edge} strokeWidth={1.3} style={{ height: 38, minWidth: 44, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: muted ? 12 : 0 }}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Polygon points="4,9 8,9 13,4 13,20 8,15 4,15" fill="none" stroke={glyph} strokeWidth={1.8} strokeLinejoin="round" />
            {muted ? (
              <Polyline points="17,9 22,15" fill="none" stroke={glyph} strokeWidth={2} strokeLinecap="round" />
            ) : (
              <Polyline points="16,8 18,12 16,16" fill="none" stroke={glyph} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {muted ? <Polyline points="22,9 17,15" fill="none" stroke={glyph} strokeWidth={2} strokeLinecap="round" /> : null}
          </Svg>
          {muted ? (
            <Text numberOfLines={1} style={{ color: glyph, fontSize: 9.5, fontFamily: Body.bold, letterSpacing: 0.9, textTransform: 'uppercase' }}>Sound off</Text>
          ) : null}
        </ChamferBox>
      </Pressable>
    </Animated.View>
  );
}

/**
 * The main menu: the keep's gate. Title, two deliberate actions, and the card library itself
 * drifting dimly in the background (LOD thumbs only — the art is the spectacle, the chrome
 * stays out of the way).
 */
export function MenuScreen() {
  // v0.22.0: offered ONCE. `done` is set by finishing or skipping, and nothing re-raises it.
  const [tourChecked, setTourChecked] = useState(false);
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const { height: screenH } = useLayout();
  const desktop = useDesktopPage();
  const driftY = (f: number) => Math.round(screenH * f);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    setMuted(applyStoredMute()); // item 6: honour the persisted UI-sound mute before anything plays
    preloadSfx(); // warm the audio engine + decode latency-sensitive sounds (#255)
    // One frame of intentional loading: lets fonts/thumb decodes land so the menu never flashes
    // half-drawn. Kept short — this screen has no real async data yet.
    const t = setTimeout(() => {
      setReady(true);
      playSfx('appStartup'); // the forge is lit
    }, 350);
    return () => clearTimeout(t);
  }, []);
  // v0.22.0: offer the tour ONCE, after the menu has actually settled — a first-run user shouldn't
  // meet a modal before they have seen the app it describes. Finishing or skipping sets `done`, and
  // nothing raises it again; the "?" button is the only way back in.
  useEffect(() => {
    if (!ready || tourChecked) return;
    setTourChecked(true);
    if (shouldShow('welcome')) router.push('/onboarding?tour=welcome' as Href);
  }, [ready, tourChecked, router]);
  // v0.41.4: nothing on this menu is gated any more. A campaign owns its own sessions, so there is
  // no "enabled party" to check for and no locked card to explain.

  // item 6: the main-menu mute — silences every UI sound until re-enabled here. Tap plays only when
  // UN-muting (a muted app must make no sound on the tap that muted it).
  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setUiMuted(next);
      if (!next) playSfx('buttonTap');
      return next;
    });
  }, []);

  /** The update confirmation, hoisted so its scrim covers the screen border too (v0.33.0). */
  const [updateDialog, setUpdateDialog] = useState<React.ReactNode>(null);

  const rows = useMemo(() => {
    const domains = CATALOG.filter((c) => c.kind === 'domain');
    const pick = (offset: number) => Array.from({ length: 9 }, (_, i) => domains[(offset + i * 23) % domains.length]);
    return [pick(3), pick(60), pick(120)];
  }, []);

  if (!ready) return <LoadingScreen label="Stoking the forge" />;

  if (desktop) {
    return (
      <DesktopMenu
        rows={rows}
        muted={muted}
        onToggleMute={toggleMute}
        onCharacters={() => { playSfx('selectCharacter'); router.push('/characters'); }}
        onCards={() => { playSfx('enterCardViewer'); router.push('/library' as Href); }}
        onCampaigns={() => { playSfx('selectCharacter'); router.push('/parties' as Href); }}
        updateDialog={updateDialog}
        onUpdateDialog={setUpdateDialog}
      />
    );
  }

  return (
    <AppScreen overlay={updateDialog}>
      <View style={{ flex: 1 }}>
        {/* ambient deck, dim, behind everything — rows fill the gap BETWEEN the title and the
            actions (owner #102: never behind the title; the bottom row's spot is approved). */}
        <View style={StyleSheet.absoluteFill}>
          {/* v0.23.0: proportional, not absolute. These were tuned against an 892dp phone, so on a
              1280dp display all three bunched into the top 44% and left the bottom empty. */}
          <DriftRow y={driftY(0.26)} cards={rows[0]} duration={90000} opacity={0.2} />
          <DriftRow y={driftY(0.45)} cards={rows[1]} duration={120000} reverse opacity={0.15} />
          <DriftRow y={driftY(0.63)} cards={rows[2]} duration={105000} opacity={0.1} />
        </View>

        {/* title block */}
        <View style={{ alignItems: 'center', marginTop: 76 }}>
          <Text style={{ color: Rune.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 6, textTransform: 'uppercase' }}>Daggerheart companion</Text>
          <Text style={{ color: Rune.ivory, fontSize: 40, fontFamily: Display.black, letterSpacing: 2, textTransform: 'uppercase', marginTop: 8 }}>RuneKeep</Text>
          <Svg width={220} height={14} viewBox="0 0 220 14">
            <Polyline points="0,7 92,7 110,1 128,13 146,7 220,7" fill="none" stroke={Rune.goldEdge} strokeWidth={1.4} strokeLinejoin="miter" />
          </Svg>
        </View>

        {/**
          * ONE MENU (v0.42.5, owner).
          *
          * "No longer do i need it to be a toggle between campaign and play because the DM interface
          * for cards is the same interface as the player interface for cards. The only panel that is
          * for dms is the campaigns interface, which is accessed via that button, no longer is it a
          * switch for DM mode, no longer are there two versions of the main menu, only one."
          *
          * The two faces existed because the palette and the card library used to differ by mode.
          * Neither is true any more: v0.42.4 made the app one palette, and the library was always the
          * same screen. So what is left of "DM mode" is one destination, and a destination is a
          * button, not a mode.
          *
          * The subtitles are SHORT now, for the owner's other note: they were long enough that the
          * row auto-shrank them to fit, which made the one line of explanation the hardest thing on
          * the screen to read.
          */}
        <View style={{ flex: 1, justifyContent: 'flex-end', gap: 16, paddingBottom: 28 }}>
          <MenuAction label="Characters" sub="Your roster" glyph="characters" delayIndex={0} onPress={() => { playSfx('selectCharacter'); router.push('/characters'); }} />
          <MenuAction label="Cards" sub="Archive and homebrew" glyph="cards" delayIndex={1} onPress={() => { playSfx('enterCardViewer'); router.push('/library' as Href); }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            {/* The one DM destination there is. It no longer switches anything. */}
            <CampaignsButton onPress={() => { playSfx('selectCharacter'); router.push('/parties' as Href); }} />
            <CampaignBookButton />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <MuteToggle muted={muted} onToggle={toggleMute} />
            {/* v0.22.0: the tour is re-openable, not a one-shot you can never find again. */}
            <Pressable
              onPress={() => { playSfx('buttonTap'); resetTours(); showToast('Tips are back on. They will appear as you go.'); }}
              /* v0.34.3 (owner): which build am I actually running. Nothing else in the app says, and
                 the answer is the first thing any bug report needs. */
              onLongPress={() => { playSfx('buttonTap'); showToast(`RuneKeep ${appVersion() ?? 'unknown'} ${Platform.OS === 'web' ? 'in your browser' : 'for Android'}`); }}
              accessibilityRole="button"
              accessibilityLabel="Show tips again, hold for the version">
              <ChamferBox chamfer={8} fill="rgba(14,17,22,0.9)" stroke={Rune.goldEdge} strokeWidth={1.3} style={{ width: 44, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: Rune.goldText, fontSize: 15, fontFamily: Display.black }}>?</Text>
              </ChamferBox>
            </Pressable>
          </View>
          {/* v0.32.0: told about a newer build, on the one screen nobody is mid-anything on. Renders
              nothing at all when this version is current, which is nearly always. */}
          <UpdateBanner onDialog={setUpdateDialog} />
          {/* v0.30.0: the people who made it. Under the controls, quiet enough to stay out of the way. */}
          <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.medium, letterSpacing: 1.4, textTransform: 'uppercase', textAlign: 'center', marginTop: -4 }}>
            Created by Koy and David
          </Text>
        </View>
      </View>
    </AppScreen>
  );
}

/** The "?" control on the desktop menu: tips back on; hold for the build. Same as the phone's. */
function TipsButton() {
  return (
    <Pressable
      onPress={() => { playSfx('buttonTap'); resetTours(); showToast('Tips are back on. They will appear as you go.'); }}
      onLongPress={() => { playSfx('buttonTap'); showToast(`RuneKeep ${appVersion() ?? 'unknown'} ${Platform.OS === 'web' ? 'in your browser' : 'for Android'}`); }}
      accessibilityRole="button"
      accessibilityLabel="Show tips again, hold for the version">
      <ChamferBox chamfer={8} fill="rgba(14,17,22,0.9)" stroke={Rune.goldEdge} strokeWidth={1.3} style={{ width: 44, height: 38, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: Rune.goldText, fontSize: 15, fontFamily: Display.black }}>?</Text>
      </ChamferBox>
    </Pressable>
  );
}

/**
 * The menu on a desktop window (v0.45.0). The same gate, laid out for the width: the title on top, the card
 * library drifting through a wide band across the middle (bigger thumbs, both edges fading into the ink), and
 * the destinations side by side below it. Campaigns joined them once their page had a desktop layout.
 */
function DesktopMenu({ rows, muted, onToggleMute, onCharacters, onCards, onCampaigns, updateDialog, onUpdateDialog }: {
  rows: { thumb: number; id: string }[][];
  muted: boolean;
  onToggleMute: () => void;
  onCharacters: () => void;
  onCards: () => void;
  onCampaigns: () => void;
  updateDialog: React.ReactNode;
  onUpdateDialog: (node: React.ReactNode) => void;
}) {
  const { width: W, height: H } = useLayout();
  const bandH = Math.round(H * 0.3);
  const rowGap = Math.round(bandH * 0.06);
  const thumbH = (bandH - rowGap) / 2;
  const thumbW = Math.round((thumbH * 188) / 263);
  const fade = Math.round(Math.min(260, W * 0.18));
  const rowW = Math.min(1100, W - 2 * DESKTOP_PAGE_PAD);
  return (
    <View style={{ flex: 1 }}>
      {/* Scrolls when the window is too short for everything (an update banner at 1100x640), instead of clipping it. */}
    <ScrollView style={{ flex: 1, backgroundColor: Rune.ink }} contentContainerStyle={{ minHeight: H }} showsVerticalScrollIndicator={false}>
      <View style={{ height: (H - bandH) * 0.48, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: Math.round(H * 0.04) }}>
        <Text style={{ color: Rune.goldText, fontSize: 13, fontFamily: Body.bold, letterSpacing: 8, textTransform: 'uppercase' }}>Daggerheart companion</Text>
        <Text style={{ color: Rune.ivory, fontSize: Math.round(Math.min(84, H * 0.085)), fontFamily: Display.black, letterSpacing: 4, textTransform: 'uppercase', marginTop: 6 }}>RuneKeep</Text>
        <Svg width={300} height={16} viewBox="0 0 300 16">
          <Polyline points="0,8 126,8 150,1 174,15 198,8 300,8" fill="none" stroke={Rune.goldEdge} strokeWidth={1.4} strokeLinejoin="miter" />
        </Svg>
      </View>
      {/* the library, drifting: two rows going opposite ways, fading out at both window edges */}
      <View style={{ height: bandH }} pointerEvents="none">
        <DriftRow y={0} cards={[...rows[0], ...rows[2]]} duration={140000} opacity={0.42} thumbW={thumbW} />
        <DriftRow y={thumbH + rowGap} cards={rows[1]} duration={170000} reverse opacity={0.3} thumbW={thumbW} />
        <Svg width={W} height={bandH} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="rkFadeL" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={Rune.ink} stopOpacity={1} /><Stop offset="1" stopColor={Rune.ink} stopOpacity={0} /></LinearGradient>
            <LinearGradient id="rkFadeR" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={Rune.ink} stopOpacity={0} /><Stop offset="1" stopColor={Rune.ink} stopOpacity={1} /></LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={fade} height={bandH} fill="url(#rkFadeL)" />
          <Rect x={W - fade} y={0} width={fade} height={bandH} fill="url(#rkFadeR)" />
        </Svg>
      </View>
      <View style={{ flex: 1, alignItems: 'center', paddingTop: Math.round(H * 0.035), paddingBottom: 24, gap: 18 }}>
        {/* Three across, sharing the window inside the page's margins (1020px at the narrowest desktop window). */}
        <View style={{ flexDirection: 'row', gap: 24, width: rowW }}>
          <View style={{ flex: 1 }}><MenuAction label="Characters" sub="Your roster" glyph="characters" delayIndex={0} labelSize={20} onPress={onCharacters} /></View>
          <View style={{ flex: 1 }}><MenuAction label="Cards" sub="Archive and homebrew" glyph="cards" delayIndex={1} labelSize={20} onPress={onCards} /></View>
          <View style={{ flex: 1 }}><MenuAction label="Campaigns" sub="Run a game" glyph="campaigns" delayIndex={2} labelSize={20} onPress={onCampaigns} /></View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <CampaignBookButton />
          <MuteToggle muted={muted} onToggle={onToggleMute} />
          <TipsButton />
        </View>
        <View style={{ width: rowW }}><UpdateBanner onDialog={onUpdateDialog} /></View>
        <Text style={{ color: Rune.muted, fontSize: 10, fontFamily: Body.medium, letterSpacing: 1.6, textTransform: 'uppercase' }}>Created by Koy and David</Text>
      </View>
    </ScrollView>
    {updateDialog}
    </View>
  );
}
