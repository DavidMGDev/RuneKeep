/**
 * Card Library (v0.10.0) — the app-level home for homebrew content, reached from the main menu's
 * "Cards". Browse the system archive, or author/share/import EXPANSIONS: versioned bundles of cards
 * (ancestries, communities, domain cards, subclasses, classes, generic cards) that feed character
 * creation. Sharing/import use the shared `.rkp` file format; importing a newer version of an
 * expansion you already have updates it in place.
 */
import * as ImagePicker from 'expo-image-picker';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppScreen } from '@/components/app-screen';
import { ChamferBox } from '@/components/chamfer-box';
import { LoadingScreen } from '@/components/loading-screen';
import { PopupDialog } from '@/components/popup-dialog';
import { RuneButton } from '@/components/rune-button';
import { showToast } from '@/components/toast';
import { CardEditor, type CardDraft } from '@/components/card-editor';
import { StrikeMarker } from './strike-marker';
import { endLeave, leaveThroughSpares, useBackGuard } from '@/hooks/use-back-guard';
import { ColorPalette } from '@/components/color-palette';
import { Overlay } from '@/components/overlay-host';
import { Body, Display, DmRune, Gap, Rune } from '@/constants/theme';
import { ALL_DOMAINS, CLASSES } from '@/constants/identity';
import { playSfx } from '@/lib/sfx';
import {
  type ArmorSpec,
  CONTENT_TYPE_LABEL,
  type Expansion,
  type LibraryCard,
  type LibraryContentType,
  type PlaqueSpec,
  type TypeSpec,
  type WeaponSpec,
  expansionSummary,
  incompleteSubclasses,
  isEnabledForCreation,
  isExpansionEnabled,
  SUBCLASS_TIER_LABEL,
  subclassFamilyName,
} from '@/lib/library';
import { formMarkdown } from '@/lib/card-form';
import { ownImage } from '@/lib/owned-image';
import { CATALOG, cardById } from '@/data/catalog';
import { ArtImage } from '@/components/art-image';
import { useDesktopPage } from '@/hooks/use-desktop';
import { ALL_LOOT } from '@/data/loot-data';
import { expansionCardCount, isOfficialExpansion, seedOfficialExpansions } from '@/lib/expansions';
import { deleteExpansion, exportRkp, importExpansionRkp, listExpansions, saveExpansion } from '@/lib/library-store';
import { embedCardImageForNfc, embedExpansionImages } from '@/lib/image-embed';
import { nfcModulesPresent } from '@/lib/nfc';
import type { RkpContent } from '@/lib/rkp';
import { type CardAdvance, type CardFunction, type FunctionState, meaningfulFunctions } from '@/lib/card-functions';
import { prunedFunctions } from '@/lib/card-blocks';
import { attachmentsFor, classTitlesIn, subclassNamesFor } from '@/lib/class-links';
import { paginate, sectionOf } from '@/lib/expansion-sort';
import { cardsOfType, contentTypes } from '@/lib/content-types';
import { plaqueIsSet } from '@/lib/card-plaque';
import { DEFAULT_FROM, DEFAULT_TO, inkReads, plaqueInk } from '@/lib/plaque-ink';
import { nearestColorName } from '@/lib/color';
import { dependencyNote, extraDependencies, moveCards, type MoveMode } from '@/lib/card-move';
import { getDmMode, setDmMode } from '@/lib/dm-mode';
import { type CustomClassSpec, domainProblems, EMPTY_CLASS_SPEC } from '@/lib/custom-class';
import { domainLabel } from '@/lib/domain-label';
import { advancedFunctions } from '@/lib/card-advances';
import { classTitles } from '@/lib/custom-class-pages';
import { BUILTIN_CLASS_LABELS, dressedForClass } from '@/lib/class-identity';
import { finishTour, shouldShow } from '@/lib/onboarding-store';
import { functionVars } from '@/lib/function-vars';
import { afterShare, nextShareVersion } from '@/lib/pack-version';
import { canSharePack, shareReport } from '@/lib/share-report';
import { ShareReportDialog, WarningTriangle } from './share-report-dialog';
import { itemTitleFor } from '@/lib/item-title';
import { GearBrowser } from '@/features/character-sheet/sheet/gear-browser';
import { CATEGORY_ICON_KEYS, CategoryIconSvg } from '@/features/character-sheet/sheet/category-icons';
import { CounterField, SelectRow, SwitchRow, TextField } from '@/components/form-controls';
import { LibraryForgedCard } from '@/features/create/components/library-forged-card';
import { ChipPreview } from '@/features/create/components/forged-card';
import { getPlaqueTheme, plaqueThemeOf } from '@/features/create/components/card-divider';
import { ExpansionGallery } from './expansion-gallery-view';
import { below, DeskGallery, LIB_LIST_W, LibraryList, type MenuAt, MetaFields, PageMenu } from './desktop-library';
import type { MenuSpec, TableRow } from '@/features/character-sheet/table/context-menu';
import { MENU_ICON } from '@/features/character-sheet/table/menu-icons';
import { FunctionEditor } from './function-editor';
import { CardFunctionsForm, ClassSpecForm } from './class-spec-form';
import { NfcSendModal } from '@/features/share/nfc-modal';
import { DimScreen } from '@/lib/screen-dim';

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
/** Content types the New-card chooser offers (Feature 5/6), in display order. */
/** The six traits a subclass may cast with, in the sheet's own order (v0.42.0). */
const SPELLCAST_TRAITS: { key: string; label: string }[] = [
  { key: 'agility', label: 'Agility' }, { key: 'strength', label: 'Strength' }, { key: 'finesse', label: 'Finesse' },
  { key: 'instinct', label: 'Instinct' }, { key: 'presence', label: 'Presence' }, { key: 'knowledge', label: 'Knowledge' },
];

/**
 * The chooser's sections (v0.42.1, owner).
 *
 * Ordered by what an author is usually doing: building a class needs several of the first group in
 * one sitting, so those lead. Every type in `CHOOSABLE_TYPES` appears in exactly one group.
 */
/**
 * What an author can make, grouped (v0.42.3, owner).
 *
 * The class group leads and now offers the FEATURE CARD in place of the plain Card, because a feature
 * card is what a class's abilities are and the group's own sentence says so: advanced tracking and
 * level advancements are done there, not on some other card that happens to carry a counter.
 *
 * "Anything else" is gone. It was a group of one, named after the absence of a reason to pick it, and
 * a plain Card belongs with the rest of the content rather than in a shrug at the bottom.
 */
const TYPE_GROUPS: { label: string; hint: string; types: LibraryContentType[] }[] = [
  {
    label: 'A class, and what belongs to it',
    hint: 'Make the class card first, then point its subclasses and features at it. A Feature card is where a class gives the player something to track: a counter, a switch, a line to write on, and the level advancements that change them.',
    types: ['class', 'subclass', 'feature'],
  },
  { label: 'Domains', hint: 'A domain of your own, and the cards that fill it. A playable domain needs at least eleven: one at each level, two at level 1, and as many more as you like.', types: ['customDomain', 'domain'] },
  { label: 'Who a character is', hint: 'Options offered at character creation.', types: ['ancestry', 'community'] },
  { label: 'What they carry', hint: 'Gear, anything that lands in the inventory, and a plain card for whatever the rest of this list does not cover.', types: ['weapon', 'armor', 'inventory', 'generic'] },
  /**
   * A KIND OF CARD OF YOUR OWN (v0.43.0, owner).
   *
   * Last, because it is the rarest thing to make and the one with the widest reach: everything above
   * slots into a question the game already asks, and this one invents the question.
   */
  { label: 'A kind of card the game does not have', hint: 'A Type declares a new kind of card: the Orders of a knightly society, the bloodlines of a house, the vows of an order. Give it a chip, then write its cards. It can add a step of its own to character creation.', types: ['type'] },
];
const WEAPON_TRAITS = ['Agility', 'Strength', 'Finesse', 'Instinct', 'Presence', 'Knowledge'];
const WEAPON_RANGES = ['Melee', 'Very Close', 'Close', 'Far', 'Very Far'];
const DEFAULT_WEAPON: WeaponSpec = { trait: 'Agility', range: 'Melee', damage: 'd6', damageType: 'phy', burden: 'One-Handed', kind: 'physical', slot: 'primary', tier: 1 };
const DEFAULT_ARMOR: ArmorSpec = { baseScore: 3, thresholds: '7/15', tier: 1 };

/** Type the content-config block writes (the non-visual parts of a LibraryCard). */
interface CardConfig {
  contentType: LibraryContentType;
  domain?: string;
  level?: number;
  className?: string;
  /** subclass content (v0.10.5): the family name shared by its 3 tier cards + which tier this one is. */
  subclass?: string;
  tier?: 1 | 2 | 3;
  /** subclass content (v0.42.0): the trait it casts with, or nothing for a martial subclass. */
  spellcastTrait?: string;
  /** class content (v0.42.0): everything a homebrew class needs to be played. */
  classSpec?: CustomClassSpec;
  /** v0.42.1: the subclass family within `className` this card belongs to. */
  linkSubclass?: string;
  /** v0.42.1: a generic card marked as one of its class's abilities. */
  classRole?: 'feature';
  /** v0.42.1: the level advancements this card's elements offer. */
  advances?: CardAdvance[];
  /** any card (v0.42.0): the counters, text fields and cycling buttons it carries. */
  functions?: CardFunction[];
  /** any card (v0.42.0): a category of its own for this card, instead of the arsenal. */
  functionCategory?: { key: string; label: string; icon?: string };
  ancestryEffectTrait?: 1 | 2;
  /** v0.50.8: where a whole-picture ancestry's two features are, for a mixed ancestry's cross-out. */
  strikes?: LibraryCard['strikes'];
  weapon?: WeaponSpec;
  armor?: ArmorSpec;
  /** generic 'Card': an optional custom plaque label typed by the user (Feature 6). */
  typeLabel?: string;
  /** v0.43.0: the chip this card wears, or (on a template) hands to its whole set. */
  plaque?: PlaqueSpec;
  /** v0.43.0: a `type` card's declaration — whether it adds a creation step, and what it asks. */
  typeSpec?: TypeSpec;
  /** v0.43.0: the invented kind this card belongs to, by type-card id. */
  customType?: string;
}

/** What a saved card says about itself, as the editor's config (the phone builds the same object inline). */
const configOf = (c: LibraryCard): CardConfig => ({ advances: c.advances, contentType: c.contentType, domain: c.domain, level: c.level, className: c.className, linkSubclass: c.linkSubclass, classRole: c.classRole, subclass: c.subclass, spellcastTrait: c.spellcastTrait, classSpec: c.classSpec, functions: c.functions, functionCategory: c.functionCategory, tier: c.tier, ancestryEffectTrait: c.ancestryEffectTrait, strikes: c.strikes, weapon: c.weapon, armor: c.armor, typeLabel: c.typeLabel, plaque: c.plaque, typeSpec: c.typeSpec, customType: c.customType });

/** Fresh config for a newly-chosen content type (Feature 5). */
function defaultConfigFor(t: LibraryContentType): CardConfig {
  // v0.42.3: a domain card is an Ability unless its author says otherwise, which is what most of the
  // published ones are, and a class card is a NEW class unless its author says otherwise.
  if (t === 'domain') return { contentType: t, domain: '', level: 1, typeLabel: 'Ability' };
  if (t === 'class') return { contentType: t, classSpec: { ...EMPTY_CLASS_SPEC } };
  if (t === 'ancestry') return { contentType: t, ancestryEffectTrait: 1 };
  if (t === 'subclass') return { contentType: t, tier: 1 };
  if (t === 'weapon') return { contentType: t, weapon: { ...DEFAULT_WEAPON } };
  if (t === 'armor') return { contentType: t, armor: { ...DEFAULT_ARMOR } };
  // v0.43.0: a new type asks its question at creation unless its author turns that off, because a
  // type nobody is asked about is a type that only exists in the archive.
  if (t === 'type') return { contentType: t, typeSpec: { step: true, pick: 1 } };
  return { contentType: t };
}

/** Whether this content type is a TEMPLATE: a declaration of a set rather than a card. See
 *  `lib/card-plaque`. A class PAGE is not one; it is a face of the class it belongs to. */
const isTemplateConfig = (c: CardConfig): boolean =>
  c.contentType === 'type' || c.contentType === 'customDomain' || (c.contentType === 'class' && c.classSpec?.role !== 'page');

function LibInput({ label, value, onChangeText, placeholder, keyboardType, maxLength }: { label: string; value: string; onChangeText: (s: string) => void; placeholder?: string; keyboardType?: 'default' | 'number-pad'; maxLength?: number }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: Rune.bronze, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>{label}</Text>
      <ChamferBox chamfer={6} fill="rgba(14,17,22,0.9)" stroke="rgba(218,162,73,0.45)" strokeWidth={1.1} style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 11 }}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Rune.muted}
          selectionColor={Rune.goldBright}
          keyboardType={keyboardType}
          maxLength={maxLength}
          style={{ color: Rune.sheet, fontSize: 14, fontFamily: Body.semibold, padding: 0 }}
          accessibilityLabel={label}
        />
      </ChamferBox>
    </View>
  );
}

/** v0.12.0: an enable/disable toggle shown on the RIGHT of each expansion row, so expansions can be
 *  turned on/off from the hub without opening them (the in-detail button is gone). */
function ExpansionToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={12}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={on ? 'Enabled for creation. Tap to disable' : 'Disabled. Tap to enable'}
      style={{ width: 46, height: 26, borderRadius: 13, padding: 3, justifyContent: 'center', backgroundColor: on ? Rune.goldEdge : 'rgba(70,72,78,0.6)', borderWidth: 1, borderColor: on ? Rune.goldBright : 'rgba(147,142,136,0.5)' }}>
      <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: on ? Rune.ivory : '#B7BBC3', alignSelf: on ? 'flex-end' : 'flex-start' }} />
    </Pressable>
  );
}

/** A single expansion row on the hub — name + version/count/author, with the enable toggle on the right.
 *  Shared by the "Official Expansions" and "My expansions" sections (identical layout). */
function ExpansionRow({ e, on, cardCount, onOpen, onToggle, onHold }: { e: Expansion; on: boolean; cardCount: number; onOpen: () => void; onToggle: () => void; onHold?: () => void }) {
  return (
    // v0.42.3: HOLD opens the row's menu, which is where Delete lives. The same gesture, the same
    // place and the same escalation a DM campaign uses, because an expansion is more work than one.
    <Pressable onPress={onOpen} onLongPress={onHold} delayLongPress={340} accessibilityRole="button" accessibilityLabel={`Open ${e.name}`}>
      {({ pressed }) => (
        <ChamferBox chamfer={10} fill={pressed ? 'rgba(20,24,31,0.95)' : 'rgba(14,17,22,0.86)'} stroke="rgba(218,162,73,0.4)" strokeWidth={1.1} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, paddingVertical: 12 }}>
          <View style={{ flex: 1, opacity: on ? 1 : 0.5 }}>
            <Text numberOfLines={1} style={{ color: Rune.ivory, fontSize: 16, fontFamily: Display.black, letterSpacing: 0.5, textTransform: 'uppercase' }}>{e.name}</Text>
            <Text style={{ color: Rune.goldText, fontSize: 11, fontFamily: Body.medium, letterSpacing: 0.3, marginTop: 3 }}>v{e.version} · {cardCount} card{cardCount === 1 ? '' : 's'}{e.author ? ` · ${e.author}` : ''}</Text>
          </View>
          {/* v0.12.0: toggle enable/disable right here, no need to open the expansion. */}
          <ExpansionToggle on={on} onToggle={onToggle} />
        </ChamferBox>
      )}
    </Pressable>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <View style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 5, backgroundColor: on ? Rune.red : 'rgba(20,24,31,0.7)', borderWidth: 1, borderColor: on ? 'transparent' : 'rgba(218,162,73,0.4)' }}>
        <Text style={{ color: on ? Rune.ivory : Rune.sheet, fontSize: 12.5, fontFamily: Body.bold }}>{label}</Text>
      </View>
    </Pressable>
  );
}

// v0.13.0: all 15 class keys (base + Void) so Void subclasses/classes can be authored.
/**
 * v0.42.7 (owner): the published classes, CAPITALISED.
 *
 * "Make all base game or expansion classes to be capitalized on their first letter, because currently
 * they are lowercase looks ugly." They were the internal keys, which are lower-case because that is
 * what they are matched on. `classKeyOf` lower-cases both sides of every comparison, so offering the
 * label costs nothing and reads like a name.
 */
const BUILTIN_CLASSES = CLASSES.map((c) => c.label);
const smallLabel = { color: Rune.bronze, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' as const };
const chipRow = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6 };

/**
 * The three types the published DOMAIN CARDS carry (v0.42.3, owner).
 *
 * "It is important for Domain Card creation to customize what the card type is... since they are
 * based on images that already have those card types painted on them."
 *
 * Each has a plaque of its own keyed to exactly these words, so a homebrew Spell reads as a Spell.
 */
const DOMAIN_CARD_TYPES = ['Ability', 'Spell', 'Grimoire'] as const;

/**
 * THE CHIP, edited (v0.43.0, owner).
 *
 * "What I would want to do is have the ability to make a gradient, not something fully detailed, just
 * a good system to preview the chip."
 *
 * Two stops and a text colour. There is no separate swatch preview here on purpose: the card at the
 * top of the editor is already drawing the real chip, live, from this very spec, and a second smaller
 * preview beside the controls would be one more thing that can disagree with the card.
 */
function ChipEditor({ plaque, note, fallback, onChange }: {
  plaque: PlaqueSpec | undefined;
  /** One line saying who else wears this chip. */
  note: string;
  /**
   * The chip this card wears when the author sets nothing (v0.43.2).
   *
   * Passed in rather than assumed, because the editor was telling a lie: the swatches showed a
   * neutral grey as "Default" while the card itself was drawn in whatever `getPlaqueTheme` gives that
   * kind of card, which for an invented type is the parchment-and-red generic. What a control says
   * the default is has to be the default.
   */
  fallback: { from: string; to: string; ink: string };
  onChange: (p: PlaqueSpec | undefined) => void;
}) {
  const [picking, setPicking] = useState<'from' | 'to' | 'text' | null>(null);
  const p = plaque ?? {};
  const set = (patch: Partial<PlaqueSpec>) => onChange({ ...p, ...patch });
  const inkIsAuto = !p.text;
  const bandFrom = p.from ?? fallback.from;
  const bandTo = p.to ?? fallback.to;
  /**
   * What the word will actually be drawn in.
   *
   * With a band of their own it is derived from that band; with no band at all it is whatever the
   * card's own kind already uses, so this row matches the preview above it in every case.
   */
  const ink = p.text ? plaqueInk(p) : p.from || p.to ? plaqueInk({ from: bandFrom, to: bandTo }) : fallback.ink;
  const unreadable = !inkIsAuto && !inkReads(ink, bandFrom, bandTo);
  /** One colour, as a swatch big enough to judge. */
  const Swatch = ({ label, value, fallback, onPress }: { label: string; value?: string; fallback: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`${label}. ${value ? nearestColorName(value) : 'Not set'}`}>
      <ChamferBox chamfer={7} fill="rgba(20,24,31,0.75)" stroke="rgba(218,162,73,0.4)" strokeWidth={1} style={{ padding: 8, gap: 6, alignItems: 'center' }}>
        <View style={{ width: '100%', height: 30, borderRadius: 4, backgroundColor: value ?? fallback, opacity: value ? 1 : 0.45, borderWidth: 1, borderColor: 'rgba(0,0,0,0.45)' }} />
        <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.bold }}>{label}</Text>
        <Text numberOfLines={1} style={{ color: Rune.muted, fontSize: 9, fontFamily: Body.regular }}>{value ? nearestColorName(value) : `Default, ${nearestColorName(fallback)}`}</Text>
      </ChamferBox>
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <Text style={smallLabel}>The chip</Text>
      <Text style={{ color: Rune.muted, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 15 }}>{note}</Text>

      {/* THE BAND: two stops, side by side and large enough to actually judge against each other. */}
      <Text style={smallLabel}>The band</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Swatch label="Left" value={p.from} fallback={fallback.from} onPress={() => { playSfx('buttonTap'); setPicking('from'); }} />
        <Swatch label="Right" value={p.to} fallback={fallback.to} onPress={() => { playSfx('buttonTap'); setPicking('to'); }} />
      </View>

      {/**
        * THE WORD, automatic until it is not (v0.43.1, owner).
        *
        * "If the user hasn't configured a word color, just keep it automatic... unless they define one
        * specifically, which overrides whatever automatic work the UI is doing."
        *
        * So this row always shows the colour the word is REALLY being drawn in, and says whether that
        * was chosen or worked out. Setting one is a tap on the row; giving it back is the small link
        * beside it, which resets the word and leaves the band exactly as it is. See `lib/plaque-ink`.
        */}
      <Text style={smallLabel}>The word</Text>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Pressable onPress={() => { playSfx('buttonTap'); setPicking('text'); }} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Word colour, ${inkIsAuto ? 'automatic' : nearestColorName(ink)}. Tap to choose one`}>
          <ChamferBox chamfer={7} fill={`${bandFrom}`} stroke="rgba(218,162,73,0.4)" strokeWidth={1} style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: ink, fontSize: 11, fontFamily: Body.bold, letterSpacing: 1.4, textTransform: 'uppercase' }}>
              {inkIsAuto ? 'Automatic' : nearestColorName(ink)}
            </Text>
          </ChamferBox>
        </Pressable>
        {!inkIsAuto ? (
          <Pressable onPress={() => { playSfx('buttonTap'); set({ text: undefined }); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Let the word colour itself again">
            <ChamferBox chamfer={6} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.4)" strokeWidth={1} style={{ height: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
              <Text style={{ color: Rune.goldText, fontSize: 10, fontFamily: Body.bold, textTransform: 'uppercase', letterSpacing: 0.6 }}>Auto</Text>
            </ChamferBox>
          </Pressable>
        ) : null}
      </View>
      <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>
        {inkIsAuto
          ? 'The word colours itself from the band, and changes when you change the band.'
          : 'You chose this one, so it stays whatever the band does.'}
      </Text>
      {unreadable ? (
        <Text style={{ color: Rune.red, fontSize: 10, fontFamily: Body.bold, lineHeight: 14 }}>
          This word is close to the band it sits on and will be hard to read. Auto picks one that is not.
        </Text>
      ) : null}

      {/* Small, and last: it undoes everything above, so it should never be the biggest thing here. */}
      <Pressable onPress={() => { playSfx('buttonTap'); onChange(undefined); }} hitSlop={6} accessibilityRole="button" accessibilityLabel="Back to the default chip" style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
        <Text style={{ color: Rune.muted, fontSize: 10.5, fontFamily: Body.bold, textDecorationLine: 'underline' }}>Back to the default chip</Text>
      </Pressable>

      {/* The palette covers the screen, so it is published at the editor's root rather than drawn
          inside this scrolling column. See `components/overlay-host`. */}
      {picking ? (
        <Overlay>
          <ColorPalette
            title={picking === 'text' ? 'The word on the chip' : picking === 'from' ? 'The chip, on the left' : 'The chip, on the right'}
            current={p[picking] ?? (picking === 'text' ? ink : picking === 'from' ? bandFrom : bandTo)}
            allowRandom
            onPick={(c) => { set({ [picking]: c }); setPicking(null); }}
            onClose={() => setPicking(null)}
          />
        </Overlay>
      ) : null}
    </View>
  );
}

/** The per-type mechanical/config fields shown inside the card editor (its `extraField`). The content
 *  type is chosen up front (Feature 5), so this no longer offers a type switcher. */
function ContentConfig({ config, onChange, card, siblings, onPickItems, onOpenCard, onWriteItem, picture, desktop }: {
  config: CardConfig;
  onChange: (c: CardConfig) => void;
  /** The card being edited, for the class report. */
  card: LibraryCard;
  /** Every OTHER card in this expansion, so links point at real things (v0.42.1). */
  siblings: LibraryCard[];
  /** v0.42.3: open the card browser to pick starting items for one of a class's three lists. */
  onPickItems: (which: 'fixed' | 'choiceA' | 'choiceB') => void;
  /** v0.42.6: open another card of this pack, for the class's report of its own pages. */
  onOpenCard: (id: string) => void;
  /** v0.42.7: make a plain named item for one of the class's three lists. */
  onWriteItem: (which: 'fixed' | 'choiceA' | 'choiceB') => void;
  /** v0.50.8: the whole-card picture being edited now, if the card is one. */
  picture?: () => string | null;
  desktop?: boolean;
}) {
  const set = (patch: Partial<CardConfig>) => onChange({ ...config, ...patch });
  const [marking, setMarking] = useState<string | null>(null);
  /**
   * What this card may attach to (v0.42.1, owner).
   *
   * Custom classes in this expansion, plus every built-in class, because "I can create a subclass for
   * an existing class" is the owner's own case. A subclass or a tracker names one of these, and the
   * class card simply reports what points at it. See `lib/class-links`.
   */
  const classChoices = [...classTitlesIn(siblings), ...BUILTIN_CLASSES];
  const subclassChoices = config.className ? subclassNamesFor(siblings, config.className) : [];
  const customDomains = siblings.filter((c) => c.contentType === 'customDomain' && c.title.trim()).map((c) => c.title.trim());
  const domainChoices = [...customDomains, ...ALL_DOMAINS];
  /**
   * What a class may hand out at level one (v0.42.1, owner).
   *
   * The expansion's own gear FIRST, because that is what the author just made, then the base game's
   * loot and consumables: "the base game loot and consumables should be selectable". A printed class
   * starts you with a torch and a rope as often as with something of its own, and an author who had
   * to re-make a Minor Health Potion to hand one out would make a slightly different one.
   */
  /**
   * Every category this pack has already named, deduplicated by key (v0.42.7).
   *
   * Read off the cards rather than stored anywhere: a category exists because a card is in it, so the
   * list cannot drift from the truth and deleting the last card in one takes it with it.
   */
  const packCategories = (() => {
    const out = new Map<string, { key: string; label: string; icon?: string }>();
    for (const c of siblings) {
      const fc = c.functionCategory;
      if (fc?.label.trim() && !out.has(fc.key)) out.set(fc.key, fc);
    }
    return [...out.values()];
  })();
  const itemOptions = [
    ...siblings
      .filter((c) => c.contentType === 'inventory' || c.contentType === 'weapon' || c.contentType === 'armor')
      .map((c) => ({ id: c.id, title: c.title })),
    ...ALL_LOOT.map((l) => ({ id: l.id, title: l.name })),
  ];
  /** Live state for the author's "Try it" controls. Thrown away when the editor closes, by design:
   *  it is a test, not the player's data. */
  const [fnStates, setFnStates] = useState<Record<string, FunctionState>>({});
  const setW = (patch: Partial<WeaponSpec>) => onChange({ ...config, weapon: { ...(config.weapon ?? DEFAULT_WEAPON), ...patch } });
  const setA = (patch: Partial<ArmorSpec>) => onChange({ ...config, armor: { ...(config.armor ?? DEFAULT_ARMOR), ...patch } });
  const t = config.contentType;
  const w = config.weapon ?? DEFAULT_WEAPON;
  const a = config.armor ?? DEFAULT_ARMOR;
  const template = isTemplateConfig(config);
  const chipNote =
    t === 'type'
      ? 'Every card of this type wears this chip, unless that card sets one of its own.'
      : t === 'customDomain'
        ? 'Every card of this domain wears this chip, unless that card sets one of its own.'
        : t === 'class'
          ? 'This class hands this chip to its info cards, its features and its subclasses.'
          : 'This card only. Leave it alone and it wears its class, domain or type\u2019s chip.';
  /** The theme this card's chip falls back to, which is what the bundled palette gives its kind. */
  const fallbackTheme = getPlaqueTheme(card.title.trim() || CONTENT_TYPE_LABEL[t]);
  const chipFallback = {
    from: fallbackTheme.gradientStops?.[0]?.color ?? fallbackTheme.solidColor ?? DEFAULT_FROM,
    to: fallbackTheme.gradientStops?.[1]?.color ?? fallbackTheme.solidColor ?? DEFAULT_TO,
    ink: fallbackTheme.textColor,
  };
  const chip = <ChipEditor plaque={config.plaque} note={chipNote} fallback={chipFallback} onChange={(plaque) => set({ plaque })} />;
  /** Opens already on for a card that has one, so a chip set last time is not hidden behind a switch. */
  const [showChip, setShowChip] = useState(plaqueIsSet(config.plaque));
  return (
    <View style={{ gap: 8 }}>
      {/**
        * ON A TEMPLATE THE CHIP COMES FIRST (v0.43.1, owner).
        *
        * "Make sure that on these three cards, the chip is the first thing you configure. I want that
        * on the top so that it's very obviously the thing to be configured, and the user is not lost
        * as to why this card is sort of different."
        *
        * It is also nearly the only thing to configure on one, so burying it under the class numbers
        * put the whole point of the screen below the fold.
        */}
      {template ? (
        <>
          {chip}
          <View style={{ height: 1, backgroundColor: 'rgba(218,162,73,0.25)', marginVertical: 4 }} />
        </>
      ) : null}
      <Text style={smallLabel}>{CONTENT_TYPE_LABEL[t]} details</Text>
      {t === 'domain' ? (
        <>
          {/* v0.42.1 (owner): CHOSEN, never typed, and the domains this expansion defines lead the
              list. A typed domain matched nothing, so the card belonged to no domain at all. */}
          <Text style={smallLabel}>Which domain</Text>
          <View style={chipRow}>{domainChoices.map((d) => <Chip key={d} label={domainLabel(d)} on={config.domain === d} onPress={() => set({ domain: d })} />)}</View>
          {customDomains.length === 0 ? (
            <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular }}>Make a Domain card in this expansion to offer one of your own.</Text>
          ) : null}
          {/* v0.42.3 (owner): a counter. A level is 1 to 10 and a keyboard can produce 47. */}
          <CounterField label="Level" value={config.level ?? 1} min={1} max={10} onChange={(level) => set({ level })} />
          {/* v0.42.3 (owner): the printed TYPE. The real domain cards carry one of three, painted
              into their art, so a homebrew card that cannot pick one never looks like the real thing.
              Each has a plaque of its own in `KIND_THEMES`, keyed to these labels. */}
          <SelectRow
            label="What kind of card it is"
            hint="The word printed on the plaque, the same three the published domain cards use."
            value={(config.typeLabel as (typeof DOMAIN_CARD_TYPES)[number]) ?? 'Ability'}
            options={DOMAIN_CARD_TYPES.map((x) => ({ value: x, label: x }))}
            onChange={(typeLabel) => set({ typeLabel })}
          />
        </>
      ) : null}
      {/* v0.42.1 (owner): a CUSTOM DOMAIN. It owes eleven cards, and says so until it has them. */}
      {t === 'customDomain' ? (
        <View style={{ gap: 6 }}>
          {/* v0.42.3 (owner): "clear up the domain section description because it sounds like the
              user cannot make more than 11 domain cards". Eleven is the FLOOR: what a domain needs to
              be playable at every level. Above that, as many as you like. */}
          <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>
            A domain of your own. Write its cards as Domain cards in this expansion and set each one&apos;s domain to this.
            A playable domain needs at least one card at every level from 1 to 10, and two at level 1, so eleven at a minimum.
            Write as many more as you like: several cards can share a level, and the published domains do exactly that.
          </Text>
          {/**
            * THE RED BLOCK (v0.42.5, owner: "I still dont see the red warning block I asked for at
            * the end of creating a new custom domain, where it must say how many domain cards are
            * missing for this domain to be valid").
            *
            * v0.42.1 printed the first problem as one gold line, which reads as a hint rather than as
            * a blocker, and a hint is not what an author needs when the pack cannot be shared. It is
            * the same red panel the class form uses, saying the count and the levels, and it turns
            * green the moment the domain is playable.
            */}
          {card.title.trim() ? (
            (() => {
              const probs = domainProblems(card.title, siblings);
              const cards = siblings.filter((c) => c.contentType === 'domain' && (c.domain ?? '').trim().toLowerCase() === card.title.trim().toLowerCase());
              return probs.length ? (
                <ChamferBox chamfer={8} fill="rgba(120,30,28,0.22)" stroke={Rune.red} strokeWidth={1.2} style={{ padding: 10, gap: 4 }}>
                  <Text style={{ color: Rune.ivory, fontSize: 11, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                    This domain is not playable yet
                  </Text>
                  {probs.map((pr) => (
                    <Text key={pr} style={{ color: Rune.sheet, fontSize: 11.5, fontFamily: Body.regular, lineHeight: 16 }}>{'• '}{pr}</Text>
                  ))}
                  <Text style={{ color: Rune.muted, fontSize: 10, fontFamily: Body.regular, lineHeight: 14 }}>
                    Write the missing ones as Domain cards in this pack and set each one&apos;s domain to {card.title.trim()}.
                    The pack cannot be shared until they are there.
                  </Text>
                </ChamferBox>
              ) : (
                <ChamferBox chamfer={8} fill="rgba(30,80,45,0.2)" stroke="rgba(120,190,140,0.6)" strokeWidth={1.2} style={{ padding: 10 }}>
                  <Text style={{ color: Rune.sheet, fontSize: 11.5, fontFamily: Body.bold }}>
                    Every level is covered. {cards.length} card{cards.length === 1 ? '' : 's'}, and this domain is playable.
                  </Text>
                </ChamferBox>
              );
            })()
          ) : null}
        </View>
      ) : null}
      {/**
        * A CONTENT TYPE (v0.43.0, owner).
        *
        * Everything a type declares, in the order it matters: whether the game asks about it, what it
        * asks, and how many answers it takes. The chip is below, with the other templates' chips.
        */}
      {t === 'type' ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>
            A kind of card the game does not have. Name it above, give it a chip below, then write its cards in this
            pack and set each one&apos;s type to this. They appear wherever cards appear: the archive, this pack&apos;s
            gallery, Add Gear, and the card menu on a player&apos;s sheet.
          </Text>
          <SwitchRow
            label="Ask for this in character creation"
            hint="A step of its own, beside Transformations, where every custom step goes."
            on={config.typeSpec?.step !== false}
            onToggle={() => set({ typeSpec: { pick: 1, ...(config.typeSpec ?? {}), step: config.typeSpec?.step === false } })}
          />
          {config.typeSpec?.step !== false ? (
            <>
              <TextField label="What the step is called" value={config.typeSpec?.stepLabel ?? ''} placeholder={card.title.trim() || 'The type\u2019s name'} maxLength={24} onChangeText={(stepLabel) => set({ typeSpec: { pick: 1, step: true, ...(config.typeSpec ?? {}), stepLabel } })} />
              <TextField label="What the step says" value={config.typeSpec?.stepHint ?? ''} placeholder="One line telling the player what they are choosing." maxLength={120} onChangeText={(stepHint) => set({ typeSpec: { pick: 1, step: true, ...(config.typeSpec ?? {}), stepHint } })} />
              {/* v0.43.0 (owner): "I can say, hey, I need you to pick two or three cards." */}
              <CounterField label="How many cards it asks for" value={config.typeSpec?.pick ?? 1} min={1} max={10} onChange={(pick) => set({ typeSpec: { step: true, ...(config.typeSpec ?? {}), pick } })} />
            </>
          ) : null}
          {/**
            * THE COUNT, said out loud.
            *
            * A step with no cards behind it cannot be answered, so it is not offered at all (see
            * `lib/content-types`). Saying so here is the difference between an author noticing and an
            * author wondering why their step never appears.
            */}
          {(() => {
            const mine = cardsOfType(siblings, card.id).length;
            return mine === 0 ? (
              <ChamferBox chamfer={8} fill="rgba(120,30,28,0.22)" stroke={Rune.red} strokeWidth={1.2} style={{ padding: 10, gap: 4 }}>
                <Text style={{ color: Rune.ivory, fontSize: 11, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>No cards of this type yet</Text>
                <Text style={{ color: Rune.sheet, fontSize: 11.5, fontFamily: Body.regular, lineHeight: 16 }}>
                  Save this, then use Add card: this type is offered there by name. Until it has cards it stays out of
                  character creation, because a step with no answers cannot be finished.
                </Text>
              </ChamferBox>
            ) : (
              <ChamferBox chamfer={8} fill="rgba(30,80,45,0.2)" stroke="rgba(120,190,140,0.6)" strokeWidth={1.2} style={{ padding: 10 }}>
                <Text style={{ color: Rune.sheet, fontSize: 11.5, fontFamily: Body.bold }}>
                  {mine} card{mine === 1 ? '' : 's'} of this type in this pack.
                </Text>
              </ChamferBox>
            );
          })()}
        </View>
      ) : null}
      {/**
        * WHICH INVENTED KIND THIS CARD IS (v0.43.0).
        *
        * Chosen in the Add card chooser, and changeable here, because the alternative to changing it
        * is deleting the card and writing it again.
        */}
      {t !== 'type' && !isTemplateConfig(config) && contentTypes(siblings).length ? (
        <View style={{ gap: 5 }}>
          <Text style={smallLabel}>A card of one of this pack&apos;s types (optional)</Text>
          <View style={chipRow}>
            <Chip label="Nothing" on={!config.customType} onPress={() => set({ customType: undefined })} />
            {contentTypes(siblings).map((ct) => (
              <Chip key={ct.id} label={ct.title.trim()} on={config.customType === ct.id} onPress={() => set({ customType: ct.id })} />
            ))}
          </View>
        </View>
      ) : null}
      {/* v0.42.1 (owner): ANY card may name the class it belongs to, so a feature card, a tracker or
          a subclass all attach the same way and the class card reports them. */}
      {t !== 'class' && t !== 'customDomain' && t !== 'type' ? (
        <View style={{ gap: 5 }}>
          <Text style={smallLabel}>Belongs to a class (optional)</Text>
          <View style={chipRow}>
            <Chip label="Nothing" on={!config.className} onPress={() => set({ className: undefined, linkSubclass: undefined })} />
            {classChoices.map((c) => <Chip key={c} label={c} on={config.className === c} onPress={() => set({ className: c, linkSubclass: undefined })} />)}
          </View>
          {config.className && subclassChoices.length ? (
            <>
              <Text style={smallLabel}>…and to one of its subclasses (optional)</Text>
              <View style={chipRow}>
                <Chip label="The whole class" on={!config.linkSubclass} onPress={() => set({ linkSubclass: undefined })} />
                {subclassChoices.map((sc) => <Chip key={sc} label={sc} on={config.linkSubclass === sc} onPress={() => set({ linkSubclass: sc })} />)}
              </View>
            </>
          ) : null}
          {t === 'generic' && config.className ? (
            <View style={chipRow}>
              <Chip label="This is one of the class's features" on={config.classRole === 'feature'} onPress={() => set({ classRole: config.classRole === 'feature' ? undefined : 'feature' })} />
            </View>
          ) : null}
        </View>
      ) : null}
      {/* v0.42.0 (owner): a CLASS is authored in full now. The card's own title names it, so there is
          no parent to point at; the subclasses point back at this. */}
      {t === 'class' ? (
        <ClassSpecForm
          spec={config.classSpec}
          card={{ ...card, className: config.className }}
          attachments={attachmentsFor(siblings, card.title)}
          classChoices={classChoices}
          // v0.50.13 (owner): a class may grant a domain this expansion defines, not only a printed one.
          domainChoices={domainChoices}
          // v0.42.4 (owner): resolved against EVERY source a picked card can come from, not just the
          // expansion's own gear. See `lib/item-title`.
          itemTitle={(id) => itemTitleFor(id, siblings)}
          onPickItems={onPickItems}
          onWriteItem={onWriteItem}
          onOpenCard={onOpenCard}
          onClassName={(className) => set({ className })}
          onChange={(classSpec) => set({ classSpec })}
        />
      ) : null}
      {t === 'subclass' ? (
        <View style={{ gap: 4 }}>
          <TextField label="Subclass name (its family)" value={config.subclass ?? ''} placeholder="e.g. Stalwart" onChangeText={(subclass) => set({ subclass })} />
          <SelectRow
            label="Progression tier"
            value={config.tier === 3 ? 'mastery' : config.tier === 2 ? 'spec' : 'foundation'}
            options={[{ value: 'foundation', label: 'Foundation' }, { value: 'spec', label: 'Specialization' }, { value: 'mastery', label: 'Mastery' }]}
            onChange={(v) => set({ tier: v === 'mastery' ? 3 : v === 'spec' ? 2 : 1 })}
          />
          {/* v0.42.0 (owner): the spellcast trait, exactly as an official subclass carries one. */}
          <Text style={smallLabel}>Spellcast trait (optional)</Text>
          <View style={chipRow}>
            {SPELLCAST_TRAITS.map((x) => <Chip key={x.key} label={x.label} on={config.spellcastTrait === x.key} onPress={() => set({ spellcastTrait: config.spellcastTrait === x.key ? undefined : x.key })} />)}
          </View>
          <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>Leave it off for a martial subclass. Set it and the sheet uses that trait for Spellcast, exactly as an official caster does.</Text>
          <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>Make ALL THREE, a Foundation, a Specialization, and a Mastery. Cards link into one subclass when they share a class and a name: leave the field above blank and just give all three cards the SAME title (capitals don&apos;t matter), or fill it in to link cards with different titles. Foundation is chosen in creation; the other two are added automatically when you upgrade the subclass on level-up.</Text>
        </View>
      ) : null}
      {/* v0.13.2 (#359): the old "Passive on feature line" chip is gone. Which feature is crossed out in a
          mix is decided by SELECTION ORDER (like Void ancestries), and the passive rides Feature 1 by
          convention — no author choice needed. The section editor still organizes Feature 1 / 2 by position. */}
      {/**
        * WHERE A FEATURE CARD LANDS (v0.42.3).
        *
        * The elements themselves are configured in the SECTION LIST now, not here: an element is a
        * block of the card, so it is authored where the card's blocks are. What is left in this panel
        * is the one thing that is about the card rather than about an element.
        */}
      <View style={{ gap: 9, borderTopWidth: 1, borderTopColor: 'rgba(218,162,73,0.25)', paddingTop: 10 }}>
        {t === 'feature' ? (
          <View style={{ gap: 5 }}>
            <Text style={smallLabel}>Where this card lands</Text>
            <View style={chipRow}>
              <Chip label="The arsenal" on={!config.functionCategory} onPress={() => set({ functionCategory: undefined })} />
              {/**
                * REUSING A CATEGORY (v0.42.7, owner).
                *
                * "Allow the user creating a feature card to create their own category sure, but make
                * sure that they can reuse and reselect that same custom category for all other feature
                * cards, so that the category only gets created once."
                *
                * Every category any card in this pack has already defined is offered by name. Picking
                * one copies its KEY as well as its label, which is the whole point: two cards in the
                * same category are two cards that share a key, and a second card that merely typed the
                * same word would have made a second category with the same name.
                */}
              {packCategories.map((c) => (
                <Chip
                  key={c.key}
                  label={c.label}
                  on={config.functionCategory?.key === c.key}
                  onPress={() => set({ functionCategory: { ...c } })}
                />
              ))}
              <Chip label="+ New category" on={!!config.functionCategory && !packCategories.some((c) => c.key === config.functionCategory?.key)} onPress={() => set({ functionCategory: { key: `fc-${Date.now().toString(36)}`, label: '' } })} />
            </View>
            {config.functionCategory ? (
              <View style={{ gap: 5 }}>
                <TextField label="Category name" value={config.functionCategory.label} placeholder="e.g. Rites" onChangeText={(label) => set({ functionCategory: { ...config.functionCategory!, label } })} />
                <Text style={smallLabel}>Icon</Text>
                <View style={chipRow}>
                  {CATEGORY_ICON_KEYS.slice(0, 14).map((k) => (
                    <Pressable key={k} onPress={() => set({ functionCategory: { ...config.functionCategory!, icon: k } })} accessibilityRole="button" accessibilityLabel={k}>
                      <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 5, backgroundColor: config.functionCategory?.icon === k ? Rune.red : 'rgba(20,24,31,0.7)', borderWidth: 1, borderColor: 'rgba(218,162,73,0.4)' }}>
                        <CategoryIconSvg iconKey={k} size={20} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      {t === 'weapon' ? (
        <View style={{ gap: 6 }}>
          <Text style={smallLabel}>Trait</Text><View style={chipRow}>{WEAPON_TRAITS.map((x) => <Chip key={x} label={x} on={w.trait === x} onPress={() => setW({ trait: x })} />)}</View>
          <Text style={smallLabel}>Range</Text><View style={chipRow}>{WEAPON_RANGES.map((x) => <Chip key={x} label={x} on={w.range === x} onPress={() => setW({ range: x })} />)}</View>
          <TextField label="Damage" hint="A die and an optional bonus, the way the printed weapons write it." value={w.damage} placeholder="d8+2" onChangeText={(damage) => setW({ damage })} />
          <View style={chipRow}>
            <Chip label="Physical" on={w.damageType === 'phy'} onPress={() => setW({ damageType: 'phy', kind: 'physical' })} />
            <Chip label="Magic" on={w.damageType === 'mag'} onPress={() => setW({ damageType: 'mag', kind: 'magic' })} />
          </View>
          <View style={chipRow}>
            <Chip label="One-Handed" on={w.burden === 'One-Handed'} onPress={() => setW({ burden: 'One-Handed' })} />
            <Chip label="Two-Handed" on={w.burden === 'Two-Handed'} onPress={() => setW({ burden: 'Two-Handed' })} />
          </View>
          <View style={chipRow}>
            <Chip label="Primary" on={w.slot === 'primary'} onPress={() => setW({ slot: 'primary' })} />
            <Chip label="Secondary" on={w.slot === 'secondary'} onPress={() => setW({ slot: 'secondary' })} />
          </View>
          <Text style={smallLabel}>Tier</Text><View style={chipRow}>{[1, 2, 3, 4].map((n) => <Chip key={n} label={`T${n}`} on={w.tier === n} onPress={() => setW({ tier: n as 1 | 2 | 3 | 4 })} />)}</View>
        </View>
      ) : null}
      {t === 'ancestry' ? (
        // v0.50.8 (owner): which feature the card's modifiers ride (a mixed ancestry drops them with it), and, on a
        // whole-picture card, where each feature is so a mix can strike the right one through.
        <View style={{ gap: 6 }}>
          <Text style={smallLabel}>Its modifiers come from</Text>
          <View style={chipRow}>
            <Chip label="Feature 1" on={(config.ancestryEffectTrait ?? 1) === 1} onPress={() => set({ ancestryEffectTrait: 1 })} />
            <Chip label="Feature 2" on={config.ancestryEffectTrait === 2} onPress={() => set({ ancestryEffectTrait: 2 })} />
          </View>
          <RuneButton
            label={config.strikes ? `Mark the features (${config.strikes.a.length} and ${config.strikes.b.length} lines)` : 'Mark the features on the picture'}
            kind="ghost"
            dense
            height={desktop ? 36 : 44}
            onPress={() => {
              const uri = picture?.() ?? null;
              if (!uri) { showToast('Use a whole card image first. A card written out as text is crossed out by itself.', 'info'); return; }
              playSfx('buttonTap');
              setMarking(uri);
            }}
          />
          {marking ? (
            <StrikeMarker
              image={marking}
              initial={config.strikes}
              owner={config.ancestryEffectTrait ?? 1}
              desktop={!!desktop}
              onSave={(strikes, owner) => { set({ strikes, ancestryEffectTrait: owner }); setMarking(null); }}
              onClose={() => setMarking(null)}
            />
          ) : null}
        </View>
      ) : null}
      {t === 'armor' ? (
        <View style={{ gap: 6 }}>
          <CounterField label="Base armor score" value={a.baseScore} min={0} max={20} onChange={(baseScore) => setA({ baseScore })} />
          <TextField label="Thresholds" hint="Major and severe, separated by a slash." value={a.thresholds} placeholder="7/15" onChangeText={(thresholds) => setA({ thresholds })} />
          <Text style={smallLabel}>Tier</Text><View style={chipRow}>{[1, 2, 3, 4].map((n) => <Chip key={n} label={`T${n}`} on={a.tier === n} onPress={() => setA({ tier: n as 1 | 2 | 3 | 4 })} />)}</View>
        </View>
      ) : null}
      {t === 'generic' || t === 'feature' ? (
        <TextField label="Type label (optional)" hint="The word printed on the plaque. Left blank it says what kind of card this is." value={config.typeLabel ?? ''} placeholder="e.g. Consumable, Relic" onChangeText={(typeLabel) => set({ typeLabel })} />
      ) : null}
      {/**
        * THE CHIP (v0.43.0, owner).
        *
        * On a TEMPLATE it is the set's chip and it is handed down; on an ordinary card it is that one
        * card disagreeing with its set. Both are the same three controls, so there is one place to
        * look for them. See `lib/card-plaque`.
        */}
      {/**
        * ON AN ORDINARY CARD THE CHIP IS OPT-IN (v0.43.2, owner).
        *
        * "On any regular card type, the configuration of the chip should be first in a checkbox.
        * Until I hit that checkbox to customize the chip, I should not get the option to customize
        * the chip, because the customization for the chip is very distracting and looks like it's too
        * important."
        *
        * Exactly so: on a domain card or an item the chip is a detail, and three colour controls sat
        * below the fields that actually matter shouting for attention. It opens already on for a card
        * that HAS a custom chip, so nobody has to hunt for the one they set last time.
        *
        * Weapons and armor draw their own stat-block cards, whose plaque is part of that layout
        * rather than a word an author chose, so they are not offered it at all. A TEMPLATE showed it
        * at the top, where it belongs, because there it is the whole point of the screen.
        */}
      {template || t === 'weapon' || t === 'armor' ? null : (
        <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(218,162,73,0.25)', paddingTop: 10, gap: 8 }}>
          <SwitchRow
            label="Give this card its own chip"
            hint="Left off, it wears the chip of its class, its domain or its type."
            on={showChip}
            onToggle={() => {
              const next = !showChip;
              setShowChip(next);
              // Turning it off puts the card back on its set's chip rather than leaving a hidden one
              // applied, which would be a setting nobody can see and nobody can undo.
              if (!next) set({ plaque: undefined });
            }}
          />
          {showChip ? chip : null}
        </View>
      )}
    </View>
  );
}

/**
 * New-card type chooser (Feature 5): pick the content type BEFORE authoring.
 *
 * v0.43.0: it SCROLLS, and it leads with the kinds this pack invented. The list grew a group and can
 * now grow one entry per type the author has made ("the expansion card creator should also have an
 * added option to create a new type of card depending on whatever they made"), so a fixed box was
 * going to bleed off the bottom of a phone the moment anybody used the feature.
 */
function TypeChooser({ types, onPick, onClose }: { types: LibraryCard[]; onPick: (t: LibraryContentType, customType?: string) => void; onClose: () => void }) {
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
      {/* v0.13.0: non-dismissing backdrop — closing is deliberate (the Cancel button), never a stray tap. */}
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
      <DimScreen opacity={0.9} />
      <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 330, maxHeight: '86%', paddingHorizontal: 16, paddingVertical: 16, gap: 12 }}>
        <Text style={{ color: Rune.goldText, fontSize: 18, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>What are you making?</Text>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 4 }}>
        {/**
          * THE PACK'S OWN KINDS, first.
          *
          * A type exists so its cards can be written, so the moment one exists this is what the
          * author is most likely here to do.
          */}
        {types.length ? (
          <View style={{ gap: 6 }}>
            <Text style={smallLabel}>This pack&apos;s own kinds</Text>
            <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>Cards of a type you invented. They wear its chip and answer its step.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {types.map((ct) => (
                <Pressable key={ct.id} onPress={() => { playSfx('buttonTap'); onPick('generic', ct.id); }} accessibilityRole="button" accessibilityLabel={ct.title.trim()}>
                  <View style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 6, backgroundColor: 'rgba(200,27,24,0.16)', borderWidth: 1, borderColor: Rune.red }}>
                    <Text style={{ color: Rune.sheet, fontSize: 13.5, fontFamily: Body.bold }}>{ct.title.trim()}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {/**
          * Grouped, not a heap (v0.42.1, owner).
          *
          * A class is authored as several cards that arrive together, so the things you make in one
          * sitting should sit together: the class and the cards that belong to it, then the content
          * anyone can drop into a game, then the gear. Nine flat chips gave no hint of that.
          */}
        {TYPE_GROUPS.map((g) => (
          <View key={g.label} style={{ gap: 6 }}>
            <Text style={smallLabel}>{g.label}</Text>
            <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular, lineHeight: 13 }}>{g.hint}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {g.types.map((t) => (
                <Pressable key={t} onPress={() => { playSfx('buttonTap'); onPick(t); }} accessibilityRole="button" accessibilityLabel={CONTENT_TYPE_LABEL[t]}>
                  <View style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 6, backgroundColor: 'rgba(20,24,31,0.8)', borderWidth: 1, borderColor: 'rgba(218,162,73,0.45)' }}>
                    <Text style={{ color: Rune.sheet, fontSize: 13.5, fontFamily: Body.bold }}>{CONTENT_TYPE_LABEL[t]}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
        </ScrollView>
        <RuneButton label="Cancel" kind="ghost" height={40} onPress={onClose} />
      </ChamferBox>
    </View>
  );
}

/**
 * Sending a card to another expansion (v0.42.1, owner).
 *
 * The dependency line is the point: a subclass that leaves its class behind is a broken card in one
 * expansion and a hole in the other, so the cluster travels together and the author is told what is
 * coming with it before they commit. See `lib/card-move`.
 */
function MoveCardModal({ cards, source, targets, onPick, onClose }: {
  cards: LibraryCard[];
  source: LibraryCard[];
  targets: Expansion[];
  onPick: (dest: Expansion, mode: MoveMode) => void;
  onClose: () => void;
}) {
  const [dest, setDest] = useState<Expansion | null>(targets[0] ?? null);
  const extra = extraDependencies(cards.map((c) => c.id), source);
  const what = cards.length === 1 ? `"${cards[0].title || 'Untitled'}"` : `${cards.length} cards`;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
      <DimScreen opacity={0.9} />
      <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 330, paddingHorizontal: 16, paddingVertical: 16, gap: 10 }}>
        <Text style={{ color: Rune.goldText, fontSize: 17, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>Send {what} where?</Text>
        {targets.length === 0 ? (
          <Text style={{ color: Rune.muted, fontSize: 12, fontFamily: Body.regular, lineHeight: 17 }}>There is nowhere to send it. Make another expansion first.</Text>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {targets.map((e) => <Chip key={e.id} label={e.name} on={dest?.id === e.id} onPress={() => setDest(e)} />)}
          </View>
        )}
        {extra.length ? (
          <Text style={{ color: Rune.goldText, fontSize: 11, fontFamily: Body.medium, lineHeight: 15 }}>{dependencyNote(extra)}</Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <RuneButton label="Copy" kind="ghost" dense height={38} style={{ flex: 1 }} onPress={() => dest && onPick(dest, 'copy')} />
          <RuneButton label="Move" kind="primary" dense height={38} style={{ flex: 1 }} onPress={() => dest && onPick(dest, 'move')} />
        </View>
        <RuneButton label="Cancel" kind="ghost" height={38} onPress={onClose} />
      </ChamferBox>
    </View>
  );
}

/** Create / edit expansion metadata (name, author, description, version). */
function MetaForm({ initial, onSave, onCancel }: { initial?: Expansion; onSave: (m: { name: string; author: string; description: string; version: number }) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [author, setAuthor] = useState(initial?.author ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  /**
    * The version is NOT edited (v0.42.1, owner: "manual versioning of expansions is dropped").
    *
    * It is bumped on every save instead, because that is what it is for: an installed copy updates in
    * place when a higher number arrives, and an author who forgets to raise it by hand ships an update
    * nobody receives. It is still shown, so a DM can tell a player which one they are on.
    */
  /**
   * v0.42.5 (owner): the version is stamped ON SHARE, not on save.
   *
   * With auto-save on every card edit, bumping here meant a version per keystroke and a number that
   * said nothing. It moves when what would arrive on somebody's device is different, which is what a
   * version is for. See `lib/pack-version`.
   */
  const version = initial?.version ?? 1;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
      {/* v0.13.0: non-dismissing backdrop — a stray tap between fields must never destroy typed input.
          The form closes ONLY via its Cancel/Save buttons. */}
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
      <DimScreen opacity={0.9} />
      <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 330, paddingHorizontal: 16, paddingVertical: 16, gap: 10 }}>
        <Text style={{ color: Rune.goldText, fontSize: 18, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>{initial ? 'Edit expansion' : 'New expansion'}</Text>
        <LibInput label="Name" value={name} onChangeText={setName} placeholder="My homebrew" maxLength={32} />
        <LibInput label="Author" value={author} onChangeText={setAuthor} placeholder="You" />
        <LibInput label="Description" value={description} onChangeText={setDescription} placeholder="What's inside" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ color: Rune.bronze, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>Version</Text>
          <Text style={{ color: Rune.sheet, fontSize: 16, fontFamily: Body.bold }}>{version}</Text>
        </View>
        <Text style={{ color: Rune.muted, fontSize: 9.5, fontFamily: Body.regular }}>Raised for you every time you save, so anyone who already has this pack updates in place. Read it out when a player asks which version they are on.</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          <RuneButton label="Cancel" kind="ghost" height={40} style={{ flex: 1 }} onPress={onCancel} />
          <RuneButton label="Save" kind="primary" height={40} style={{ flex: 1 }} disabled={!name.trim()} onPress={() => onSave({ name: name.trim(), author: author.trim(), description: description.trim(), version })} />
        </View>
      </ChamferBox>
    </View>
  );
}

const cardSummary = (c: LibraryCard) => {
  const parts = [CONTENT_TYPE_LABEL[c.contentType]];
  if (c.contentType === 'domain' && c.domain) parts.push(`${domainLabel(c.domain)} L${c.level ?? 1}`);
  if ((c.contentType === 'subclass' || c.contentType === 'class') && c.className) parts.push(c.className);
  // v0.14.0: show the tier AND the family a subclass card is linked into, so an author can see the
  // grouping in the list instead of finding out at level-up whether it worked.
  if (c.contentType === 'subclass') parts.push(SUBCLASS_TIER_LABEL[c.tier ?? 1], `“${subclassFamilyName(c)}”`);
  return parts.join(' · ');
};

/** v0.14.0: the advisory line for an expansion whose subclasses are missing tiers — never blocking. */
function incompleteSubclassWarning(cards: LibraryCard[]): string | null {
  const bad = incompleteSubclasses(cards);
  if (!bad.length) return null;
  const lines = bad.map((f) => `• ${f.name}, missing ${f.missing.join(' and ')}`).join('\n');
  return `A subclass needs all three cards. Foundation, Specialization and Mastery, to level up properly. These are incomplete:\n\n${lines}\n\nYou can still use this pack; the missing tiers just won't be granted on level-up.`;
}

/** The pack last open in the desktop library, for this page session. */
let lastDeskPack: string | null = null;

export function LibraryScreen() {
  const router = useRouter();
  const desktop = useDesktopPage();
  const [expansions, setExpansions] = useState<Expansion[] | null>(null);
  // Desktop: the pack you had open is open again when you come back (from campaign settings, the archive).
  const [selectedId, setSelectedIdState] = useState<string | null>(() => lastDeskPack); // only ever set on desktop
  const setSelectedId = useCallback((id: string | null) => { if (desktop) lastDeskPack = id; setSelectedIdState(id); }, [desktop]);
  const [editingCard, setEditingCard] = useState<{ index: number | 'new'; config: CardConfig; draft?: CardDraft } | null>(null);
  /** v0.35.2: an ancestry just saved as one whole picture, waiting to be told what that costs. */
  const [fullImageAncestry, setFullImageAncestry] = useState<string | null>(null);
  const [choosingType, setChoosingType] = useState(false);
  /** v0.42.1: which page of the (sorted) card list is showing. */
  const [cardPage, setCardPage] = useState(0);
  /**
   * v0.42.1: the cards being sent to another expansion. v0.42.3 made it a LIST, because the gallery
   * can select several and moving them one at a time was never the point of dependency tracking.
   */
  const [movingCards, setMovingCards] = useState<LibraryCard[]>([]);
  /** v0.42.3: the cards a delete is being confirmed for. */
  const [confirmDeleteCards, setConfirmDeleteCards] = useState<LibraryCard[]>([]);
  /** v0.42.5: which tier the card preview is showing, for the advancement preview (item 7). */
  const [previewTier, setPreviewTier] = useState<number | null>(null);
  /** v0.42.5: the cards whose share report is on screen. */
  const [reportFor, setReportFor] = useState<LibraryCard[] | null>(null);
  /** v0.42.4: the class-card question, asked before the editor opens. */
  const [askingClassRole, setAskingClassRole] = useState(false);
  /** v0.42.6: and then, for a page, which class it belongs to. Asked before the editor, not inside it. */
  const [askingParentClass, setAskingParentClass] = useState(false);
  /**
   * v0.42.7 (owner): a plain named item, made on the spot.
   *
   * It becomes a real inventory card in the pack, so it travels, can be edited later and shows up in
   * the browser next time. What it skips is the ceremony: a name, and it is done. The id is handed to
   * the editor through a ref, because the editor block is where a class's lists live and it is
   * rebuilt on every keystroke.
   */
  const pendingWritten = useRef<{ which: 'fixed' | 'choiceA' | 'choiceB'; id: string } | null>(null);
  /** v0.42.7: which list a written-on-the-spot starting item is going into. */
  const [writingItem, setWritingItem] = useState<'fixed' | 'choiceA' | 'choiceB' | null>(null);
  const [writtenTitle, setWrittenTitle] = useState('');
  /** v0.42.7: a feature or a subclass being asked which class it belongs to, before the editor. */
  const [askingClassFor, setAskingClassFor] = useState<'feature' | 'subclass' | null>(null);
  /** Bumped when the class-card explanation is dismissed, so this screen re-reads that it is done. */
  const [, setTourNonce] = useState(0);
  /** v0.42.3: which of a class's three starting-item lists the card browser is filling. */
  const [pickingItems, setPickingItems] = useState<'fixed' | 'choiceA' | 'choiceB' | null>(null);
  /** v0.42.3: which element row is open in the editor, and the live state of the preview's controls. */
  const [editingFn, setEditingFn] = useState<string | null>(null);
  const [fnStates, setFnStates] = useState<Record<string, FunctionState>>({});
/**
   * THE DM PALETTE, AND NOT THE DM MODE (v0.42.3, owner).
   *
   * v0.42.1 read the persisted DM flag here and offered to turn it on. The DM playtesters disliked
   * both halves: they wanted the colours the library already suits, and they did not want opening an
   * expansion to re-label their main menu, still less to be asked about it in a pop-up on the way in.
   *
   * So it is a constant. This screen is grey because authoring content looks better grey, and it
   * changes nothing anywhere else in the app.
   */
  const dm = true;
  const [metaForm, setMetaForm] = useState<'new' | 'edit' | null>(null);
  /**
   * DELETING AN EXPANSION (v0.42.3, owner: "deleting an expansion must be a very hard thing to pull
   * off just like entire campaigns in the DM UI are hard to delete").
   *
   * Exactly the campaign flow, because it is exactly the same kind of loss: hold the row, choose
   * Delete from its menu, confirm what goes, then confirm again against a dialog that shouts. It was
   * one button at the bottom of the editor next to Add card, which is a mis-tap away from months of
   * work, and it is not there any more.
   */
  const [holdingExp, setHoldingExp] = useState<Expansion | null>(null);
  const [confirmDeleteExp, setConfirmDeleteExp] = useState<{ exp: Expansion; step: 1 | 2 } | null>(null);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState<number | null>(null);
  const [message, setMessage] = useState<{ title: string; body: string } | null>(null);
  const [nfcSend, setNfcSend] = useState<{ content: RkpContent; label: string } | null>(null);
  /** Desktop (v0.50.5): the menu open now (Add card, a card's, a pack's), the cards picked in the grid, and the editor's guarded close. */
  const [deskMenu, setDeskMenu] = useState<{ at: MenuAt; spec: MenuSpec } | null>(null);
  const [deskSel, setDeskSel] = useState<Set<string>>(() => new Set());
  const editorBack = useRef<(() => void) | null>(null);
  /** The card in the editor as it stands, unsaved (null when nothing has changed): the marker reads its picture. */
  const liveDraft = useRef<CardDraft | null>(null);
  const addRef = useRef<View>(null);
  // v0.14.0: an incomplete subclass (missing Foundation / Specialization / Mastery) can still be saved
  // and enabled — but the player is told, both when they switch a pack on and when they open it.
  const warnIncomplete = (e: Expansion) => {
    const body = incompleteSubclassWarning(e.cards);
    if (body) setMessage({ title: 'Incomplete subclass', body });
  };
  const openExpansion = (e: Expansion) => {
    setSelectedId(e.id);
    warnIncomplete(e);
  };
  const toggleExpansion = (e: Expansion, turningOn: boolean) => {
    playSfx('buttonTap');
    void persist({ ...e, enabled: turningOn });
    if (turningOn) warnIncomplete(e);
  };
  // v0.13.2 (#359): NFC RECEIVING moved to the character sheet (a DM taps a card to a player on their
  // sheet). The library only SENDS single cards + shares expansions via Import/Export  one a friend shared with you.
  const nfcOn = nfcModulesPresent();

  const reload = useCallback(() => {
    let live = true;
    // v0.12.2: seed the bundled official expansions (e.g. The Void) BEFORE listing so they appear in
    // the hub. Idempotent + best-effort — swallow errors so a web/storage hiccup never blanks the list.
    seedOfficialExpansions()
      .catch(() => {})
      .then(() => listExpansions())
      .then((all) => { if (live) setExpansions(all); });
    return () => { live = false; };
  }, []);
  useFocusEffect(reload);

  const selected = expansions?.find((e) => e.id === selectedId) ?? null;
  /**
   * The palette this screen paints in: grey while in DM mode, gold otherwise.
   *
   * Mapped by ROLE rather than aliased, because the two palettes do not share key names: the DM one
   * has no gold in it at all, which is the point of it.
   */
  const P = dm
    ? { goldText: DmRune.accent, goldEdge: DmRune.line, bronze: DmRune.accentDim, ivory: DmRune.ivory, muted: DmRune.muted }
    : { goldText: Rune.goldText, goldEdge: Rune.goldEdge, bronze: Rune.bronze, ivory: Rune.ivory, muted: Rune.muted };

  const persist = useCallback(async (exp: Expansion) => {
    await saveExpansion(exp);
    setExpansions((all) => [...(all ?? []).filter((e) => e.id !== exp.id), exp].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  /**
   * A pack from a folder of pictures (v0.34.8, owner).
   *
   * Each selected image becomes its own card, rendered edge to edge, which is what the Daggerheart
   * card creator's exports already are. They arrive untitled and generic deliberately: this is the
   * bulk step, and the editing pass afterwards is where each one is given a name and told what it is.
   * `canSharePack` is the gate that stops a pack leaving before then.
   */
  const addCardsFromImages = useCallback(async (exp: Expansion) => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 1 });
      if (res.canceled || !res.assets.length) return;
      const owned = await Promise.all(res.assets.map((a) => ownImage(a.uri)));
      const cards: LibraryCard[] = owned.map((uri) => ({ id: newId('lc'), contentType: 'generic', title: '', text: '', imageUri: uri, fullImage: true }));
      playSfx('customCardCreate');
      await persist({ ...exp, cards: [...exp.cards, ...cards] });
      showToast(cards.length === 1 ? 'Added 1 image card. Name it before sharing.' : `Added ${cards.length} image cards. Name them before sharing.`, 'success');
    } catch {
      showToast('Those pictures could not be added.', 'error');
    }
  }, [persist]);

  const onImport = useCallback(async () => {
    try {
      const res = await importExpansionRkp();
      if (!res) return;
      reload();
      const verb = res.decision === 'add' ? 'imported' : res.decision === 'update' ? 'updated to the new version' : res.decision === 'skip' ? 'skipped (you have a newer version)' : 'already up to date';
      setMessage({ title: res.expansion.name, body: `Expansion ${verb}.` });
    } catch (e) {
      setMessage({ title: 'Import failed', body: e instanceof Error ? e.message : 'Could not read that file.' });
    }
  }, [reload]);

  /**
   * BACK CLOSES WHAT IS OPEN, and only then leaves (v0.43.1, owner).
   *
   * "I don't want pressing back to just nuke me back to the main menu. That should never happen,
   * ever, unless I am actually trying to do that."
   *
   * It did, from anywhere in this screen, because nothing here handled Back at all: the router simply
   * popped the route. So a pop-up mid-flow, or a whole expansion you had open, went with it.
   *
   * Topmost first, exactly as the sheet does it: the dialog you can see, then the expansion, then the
   * screen. Disabled while the CARD EDITOR is up, because the editor arms its own guard and asks its
   * own question about the draft in it; two guards would push two history entries and answer one
   * press twice. See `hooks/use-back-guard`.
   */
  useBackGuard(
    useCallback(() => {
      if (confirmDeleteExp) { setConfirmDeleteExp(null); return; }
      if (confirmDeleteCards.length) { setConfirmDeleteCards([]); return; }
      if (movingCards.length) { setMovingCards([]); return; }
      if (reportFor) { setReportFor(null); return; }
      if (nfcSend) { setNfcSend(null); return; }
      if (message) { setMessage(null); return; }
      if (holdingExp) { setHoldingExp(null); return; }
      if (writingItem) { setWritingItem(null); return; }
      if (askingClassFor) { setAskingClassFor(null); return; }
      if (askingParentClass) { setAskingParentClass(false); return; }
      if (askingClassRole) { setAskingClassRole(false); return; }
      if (choosingType) { setChoosingType(false); return; }
      if (metaForm) { setMetaForm(null); return; }
      if (selectedId) { setSelectedId(null); return; } // back to the hub, not out of the library
      leaveThroughSpares(() => { if (router.canGoBack()) router.back(); else { router.replace('/'); endLeave(); } });
    }, [confirmDeleteExp, confirmDeleteCards, movingCards, reportFor, nfcSend, message, holdingExp, writingItem, askingClassFor, askingParentClass, askingClassRole, choosingType, metaForm, selectedId, setSelectedId, router]),
    { enabled: !editingCard },
  );

  // Desktop (v0.50.5): Escape closes what is open in the pane, top first. A sidebar layer, the page and a menu
  // claim the key before this hears it (they mark it handled).
  useEffect(() => {
    if (!desktop || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (editingCard) { editorBack.current?.(); e.preventDefault(); return; }
      if (metaForm) { setMetaForm(null); e.preventDefault(); return; }
      if (reportFor) { setReportFor(null); e.preventDefault(); return; }
      if (deskSel.size) { setDeskSel(new Set()); e.preventDefault(); }
    };
    // A text field stops its keys going any further (react-native-web), so a field in the pane is heard on the way
    // down instead. A field anywhere else (a sidebar layer) keeps its own Escape.
    const inField = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName) && document.getElementById('lib-pane')?.contains(t)) onKey(e);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('keydown', inField, true);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('keydown', inField, true); };
  }, [desktop, editingCard, metaForm, reportFor, deskSel]);

  if (!expansions) return <LoadingScreen label="Opening the library" />;

  /**
   * THE DESKTOP PAGE (v0.50.5, owner: "the same treatment that the campaign UI had", "less pop-ups more proper menus,
   * no functionality lost").
   *
   * The campaigns page's shape: the packs down the left, the one being worked on beside them. The phone's chain of
   * pop-ups (what are you making, which kind of class card, of which class) is ONE menu with its classes in
   * submenus; a card's hold menu is its right click; the pack's details are edited where they are read; the share
   * report opens under the pack's header. Questions that guard what cannot be got back (deleting) still ask.
   */
  function deskPage() {
    const all = expansions ?? [];
    const official = all.filter((e) => e.official === true);
    const custom = all.filter((e) => !e.official);
    const cur = selected;
    const curOfficial = !!cur && (cur.official || isOfficialExpansion(cur.id));
    const isOn = (e: Expansion) => (e.official ? isEnabledForCreation(e) : isExpansionEnabled(e));
    const countOf = (e: Expansion) => (e.official ? expansionCardCount(e) : expansionSummary(e).cardCount);
    const menu = (at: MenuAt | null, spec: MenuSpec) => { if (!at) return; playSfx('buttonTap'); setDeskMenu({ at, spec }); };
    const pick = (e: Expansion) => {
      if (editingCard && editorBack.current) { editorBack.current(); return; } // a draft is in the pane: it asks first
      playSfx('buttonTap');
      setMetaForm(null);
      setReportFor(null);
      setDeskSel(new Set());
      openExpansion(e);
    };
    const start = (config: CardConfig) => { setDeskSel(new Set()); setReportFor(null); setMetaForm(null); setEditingCard({ index: 'new', config }); };
    const edit = (c: LibraryCard) => { if (!cur) return; setReportFor(null); setEditingCard({ index: cur.cards.findIndex((x) => x.id === c.id), config: configOf(c) }); };
    /** Cards to another pack, moved or copied: the destination is saved first, so a crash leaves a duplicate, never a hole. */
    const send = (cards: LibraryCard[], dest: Expansion, mode: MoveMode) => {
      if (!cur) return;
      const r = moveCards(cur.cards, dest.cards, cards.map((c) => c.id), mode);
      setDeskSel(new Set());
      void persist({ ...dest, cards: r.to })
        .then(() => (mode === 'move' ? persist({ ...cur, cards: r.from }) : undefined))
        .then(() => showToast(`${r.moved.length === 1 ? '1 card' : `${r.moved.length} cards`} ${mode === 'move' ? 'moved' : 'copied'} to ${dest.name}.`, 'success'))
        .catch(() => showToast('Could not send that card.', 'error'));
    };
    const targets = cur ? custom.filter((e) => e.id !== cur.id) : [];
    const sendRows = (cards: LibraryCard[]): TableRow[] => {
      const note = cur ? extraDependencies(cards.map((c) => c.id), cur.cards) : [];
      const say = targets.length ? (note.length ? dependencyNote(note) : undefined) : 'There is nowhere to send it. Make another expansion first.';
      return [
        { label: 'Move to', icon: MENU_ICON.moveDeck, gap: true, say, rows: targets.map((e) => ({ label: e.name, icon: MENU_ICON.decks, onPress: () => send(cards, e, 'move') })) },
        { label: 'Copy to', icon: MENU_ICON.duplicate, say, rows: targets.map((e) => ({ label: e.name, icon: MENU_ICON.decks, onPress: () => send(cards, e, 'copy') })) },
      ];
    };
    const shareCards = (cs: LibraryCard[]) => {
      setDeskSel(new Set());
      // One card goes as a card (it can travel by NFC); several go as a pack of their own.
      if (cs.length === 1) { void embedCardImageForNfc(cs[0]).then((card) => setNfcSend({ content: { kind: 'card', payload: card }, label: card.title || 'card' })); return; }
      packTools?.share(cs);
    };
    const cardMenu = (c: LibraryCard): MenuSpec => ({
      title: c.title || 'Untitled card', icon: MENU_ICON.cards, detail: CONTENT_TYPE_LABEL[c.contentType],
      rows: [
        { label: 'Edit', icon: MENU_ICON.edit, quick: true, onPress: () => edit(c) },
        { label: 'Share', icon: MENU_ICON.share, quick: true, onPress: () => shareCards([c]) },
        { label: deskSel.has(c.id) ? 'Deselect' : 'Select', icon: deskSel.has(c.id) ? MENU_ICON.unmark : MENU_ICON.mark, quick: true, onPress: () => { const n = new Set(deskSel); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); setDeskSel(n); } },
        ...sendRows([c]),
        { label: 'Delete card', icon: MENU_ICON.bin, danger: true, gap: true, onPress: () => { if (cur) void persist({ ...cur, cards: cur.cards.filter((x) => x.id !== c.id) }); },
          confirm: { title: 'Delete card?', body: `"${c.title || 'Untitled'}" will be removed from this expansion.`, verb: 'Delete' } },
      ],
    });
    // Add card: the phone's type chooser and its three class questions, as one menu.
    const addMenu = (): MenuSpec => {
      const mine = cur ? classTitles(cur.cards) : [];
      const ofClass = (make: (t: string) => CardConfig, label: (t: string) => string): TableRow[] => [
        ...mine.map((t): TableRow => ({ label: label(t), icon: MENU_ICON.cards, onPress: () => start(make(t)) })),
        ...BUILTIN_CLASS_LABELS.filter((t) => !mine.includes(t)).map((t, i): TableRow => ({ label: label(t), icon: MENU_ICON.cards, gap: i === 0 && mine.length > 0, onPress: () => start(make(t)) })),
      ];
      const kinds = cur ? contentTypes(cur.cards) : [];
      const rows: TableRow[] = kinds.map((ct) => ({ label: ct.title.trim(), icon: MENU_ICON.cards, onPress: () => start({ ...defaultConfigFor('generic'), customType: ct.id }) }));
      TYPE_GROUPS.forEach((g, gi) => g.types.forEach((t, i) => {
        const gap = i === 0 && (gi > 0 || rows.length > 0);
        if (t === 'class') {
          rows.push({ label: 'Class', icon: MENU_ICON.newDeck, gap, say: 'A new class is its name, chip, numbers, domains and starting items; no player holds it. An info card is a page players read, for a class of yours or one from the base game.',
            rows: [
              { label: 'A new class', icon: MENU_ICON.newDeck, onPress: () => start({ contentType: 'class', classSpec: { ...EMPTY_CLASS_SPEC, role: 'base' } }) },
              ...ofClass((c) => ({ contentType: 'class', className: c, classSpec: { ...EMPTY_CLASS_SPEC, role: 'page' } }), (c) => `An info card for ${c}`).map((r, j) => (j === 0 ? { ...r, gap: true } : r)),
            ] });
        } else if (t === 'subclass') {
          rows.push({ label: 'Subclass', icon: MENU_ICON.cards, gap, say: 'A subclass of which class? It copies that class\u2019s look.', rows: ofClass((c) => ({ ...defaultConfigFor('subclass'), className: c }), (c) => `Of ${c}`) });
        } else if (t === 'feature') {
          rows.push({ label: 'Feature', icon: MENU_ICON.counter, gap, say: 'A card of its own in the player\u2019s arsenal, and the only kind that carries counters, dice, switches and text fields.',
            rows: [
              { label: 'No class, a card on its own', icon: MENU_ICON.cards, onPress: () => start(defaultConfigFor('feature')) },
              ...ofClass((c) => ({ ...defaultConfigFor('feature'), className: c }), (c) => `Of ${c}`).map((r, j) => (j === 0 ? { ...r, gap: true } : r)),
            ] });
        } else {
          rows.push({ label: CONTENT_TYPE_LABEL[t], icon: t === 'type' ? MENU_ICON.newDeck : MENU_ICON.cards, gap, onPress: () => start(defaultConfigFor(t)) });
        }
      }));
      return { title: 'Add a card', icon: MENU_ICON.plus, rows };
    };
    const packMenu = (e: Expansion): MenuSpec => ({
      title: e.name, icon: MENU_ICON.decks,
      rows: [
        { label: 'Open', icon: MENU_ICON.open, onPress: () => pick(e) },
        { label: 'Delete expansion', icon: MENU_ICON.bin, danger: true, gap: true, onPress: () => setConfirmDeleteExp({ exp: e, step: 1 }) },
      ],
    });
    const report = packTools?.report;

    let pane: React.ReactNode;
    if (metaForm === 'new') {
      pane = (
        <ScrollView contentContainerStyle={{ paddingLeft: 34, paddingTop: 22, paddingBottom: 30, gap: 18 }}>
          <Text style={{ color: DmRune.ivory, fontSize: 30, fontFamily: Display.black, letterSpacing: 1.2, textTransform: 'uppercase' }}>New expansion</Text>
          <MetaFields onCancel={() => setMetaForm(null)} onSave={(m) => {
            const exp: Expansion = { id: newId('exp'), createdAt: new Date().toISOString(), cards: [], ...m };
            void persist(exp).then(() => setSelectedId(exp.id));
            setMetaForm(null);
          }} />
        </ScrollView>
      );
    } else if (editorEl && cur) {
      const ex = typeof editingCard?.index === 'number' ? cur.cards[editingCard.index] : undefined;
      pane = (
        <View style={{ flex: 1, paddingLeft: 34, paddingTop: 16, gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <RuneButton dm label={`Back to ${cur.name}`} kind="ghost" dense height={36} onPress={() => (editorBack.current ? editorBack.current() : setEditingCard(null))} />
            <Text numberOfLines={1} style={{ flex: 1, color: DmRune.ivory, fontSize: 22, fontFamily: Display.black, letterSpacing: 0.8, textTransform: 'uppercase' }}>
              {ex ? ex.title || 'Untitled card' : editingCard!.config.classSpec?.role === 'page' ? `New info card for ${editingCard!.config.className}` : `New ${CONTENT_TYPE_LABEL[editingCard!.config.contentType].toLowerCase()}`}
            </Text>
          </View>
          {editorEl}
        </View>
      );
    } else if (cur && curOfficial) {
      const on = isEnabledForCreation(cur);
      pane = (
        <ScrollView contentContainerStyle={{ paddingLeft: 34, paddingTop: 22, paddingBottom: 30, gap: 14 }}>
          <Text style={{ color: DmRune.ivory, fontSize: 34, fontFamily: Display.black, letterSpacing: 1.2, textTransform: 'uppercase' }}>{cur.name}</Text>
          <Text style={{ color: P.goldText, fontSize: 13, fontFamily: Body.bold, letterSpacing: 0.6 }}>by {cur.author || 'unknown'} · {expansionCardCount(cur)} card{expansionCardCount(cur) === 1 ? '' : 's'} · official, read only</Text>
          {cur.description ? <Text style={{ color: P.muted, fontSize: 15, fontFamily: Body.regular, lineHeight: 22, maxWidth: 720 }}>{cur.description}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6 }}>
            <ExpansionToggle on={on} onToggle={() => toggleExpansion(cur, !on)} />
            <Text style={{ color: P.ivory, fontSize: 15, fontFamily: Body.bold }}>{on ? 'On for character creation' : 'Off for character creation'}</Text>
          </View>
          <RuneButton dm label="Browse its cards in the archive" kind="ghost" height={40} style={{ alignSelf: 'flex-start', marginTop: 8 }} onPress={() => { playSfx('enterCardViewer'); leaveThroughSpares(() => router.push('/gallery')); }} />
        </ScrollView>
      );
    } else if (cur) {
      const s = expansionSummary(cur);
      pane = (
        <ScrollView contentContainerStyle={{ paddingLeft: 34, paddingTop: 22, paddingBottom: 30, gap: 22 }} showsVerticalScrollIndicator>
          {metaForm === 'edit' ? (
            <MetaFields initial={cur} onCancel={() => setMetaForm(null)} onSave={(m) => { void persist({ ...cur, ...m }); setMetaForm(null); }} />
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={{ color: DmRune.ivory, fontSize: 34, fontFamily: Display.black, letterSpacing: 1.2, textTransform: 'uppercase', overflowWrap: 'anywhere' } as object}>{cur.name}</Text>
              <Text style={{ color: P.goldText, fontSize: 13, fontFamily: Body.bold, letterSpacing: 0.6 }}>by {cur.author || 'unknown'} · v{nextShareVersion(cur)} · {s.cardCount} card{s.cardCount === 1 ? '' : 's'}</Text>
              {cur.description ? <Text style={{ color: P.muted, fontSize: 15, fontFamily: Body.regular, lineHeight: 22, maxWidth: 760 }}>{cur.description}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                <View ref={addRef}><RuneButton dm label="Add card" kind="primary" height={42} style={{ minWidth: 160 }} onPress={() => menu(below(addRef.current), addMenu())} /></View>
                <RuneButton dm label="Add cards from images" kind="secondary" height={42} onPress={() => void addCardsFromImages(cur)} />
                <RuneButton dm label="Campaign settings" kind="secondary" height={42} onPress={() => { playSfx('buttonTap'); router.push(`/create?campaign=${cur.id}` as Href); }} />
                <View>
                  <RuneButton dm label={reportFor ? 'Hide the share report' : 'Share pack'} kind="secondary" height={42} onPress={() => { playSfx('buttonTap'); setReportFor(reportFor ? null : cur.cards); }} />
                  {report && !report.ok ? <View pointerEvents="none" style={{ position: 'absolute', top: -5, right: -5 }}><WarningTriangle size={16} /></View> : null}
                </View>
                <RuneButton dm label="Edit details" kind="secondary" height={42} onPress={() => { playSfx('buttonTap'); setReportFor(null); setMetaForm('edit'); }} />
                <RuneButton dm label="Delete" kind="ghost" height={42} onPress={() => setConfirmDeleteExp({ exp: cur, step: 1 })} />
              </View>
            </View>
          )}
          {reportFor ? (
            <ShareReportDialog
              inline
              report={shareReport({ cards: reportFor })}
              packName={cur.name}
              onGoToCard={(cardId) => { const c = cur.cards.find((x) => x.id === cardId); setReportFor(null); if (c) edit(c); }}
              onShare={() => { const cards = reportFor; setReportFor(null); packTools?.doShare(cards); }}
              onClose={() => setReportFor(null)}
            />
          ) : null}
          <DeskGallery
            cards={cur.cards}
            selected={deskSel}
            onSelect={setDeskSel}
            onEdit={edit}
            onMenu={(c, at) => menu(at, cardMenu(c))}
            onShare={shareCards}
            onMove={(cs, at) => menu(at, { title: cs.length === 1 ? cs[0].title || 'Untitled card' : `${cs.length} cards`, icon: MENU_ICON.moveDeck, rows: sendRows(cs).map((r) => ({ ...r, gap: false })) })}
            onDelete={(cs) => setConfirmDeleteCards(cs)}
          />
        </ScrollView>
      );
    } else {
      pane = (
        <ScrollView contentContainerStyle={{ paddingLeft: 34, paddingTop: 4, gap: 18 }}>
          <ArchiveBanner onOpen={() => { playSfx('enterCardViewer'); leaveThroughSpares(() => router.push('/gallery')); }} />
          <Text style={{ color: P.muted, fontSize: 15, fontFamily: Body.medium, lineHeight: 22, maxWidth: 680 }}>
            Pick an expansion on the left to write its cards, or make a new one. Switching one off keeps it out of character creation without deleting anything.
          </Text>
        </ScrollView>
      );
    }

    return (
      <AppScreen
        dm={dm}
        title="Card library"
        sideAnchor={LIB_LIST_W + 1}
        onBack={() => leaveThroughSpares(() => { if (router.canGoBack()) router.back(); else { router.replace('/'); endLeave(); } })}
        // v0.50.8: no header actions. The list already has Import and New expansion.
        >
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: LIB_LIST_W, paddingRight: 18, borderRightWidth: 1, borderRightColor: 'rgba(218,162,73,0.22)' }}>
            <LibraryList
              official={official}
              custom={custom}
              selectedId={metaForm === 'new' ? null : cur?.id ?? null}
              creating={metaForm === 'new'}
              isOn={isOn}
              countOf={countOf}
              toggle={(e) => <ExpansionToggle on={isOn(e)} onToggle={() => toggleExpansion(e, !isOn(e))} />}
              onSelect={pick}
              onMenu={(e, at) => menu(at, packMenu(e))}
              onArchive={() => { playSfx('enterCardViewer'); leaveThroughSpares(() => router.push('/gallery')); }}
              onNew={() => { setSelectedId(null); setEditingCard(null); setMetaForm('new'); }}
              onImport={onImport}
            />
          </View>
          <View nativeID="lib-pane" style={{ flex: 1, minWidth: 0 }}>{pane}</View>
        </View>

        {deskMenu ? <PageMenu at={deskMenu.at} menu={deskMenu.spec} onClose={() => setDeskMenu(null)} /> : null}
        {confirmDeleteCards.length && cur ? (
          <PopupDialog
            title={confirmDeleteCards.length === 1 ? 'Delete card?' : `Delete ${confirmDeleteCards.length} cards?`}
            body={confirmDeleteCards.length === 1
              ? `"${confirmDeleteCards[0].title || 'Untitled'}" will be removed from this expansion.`
              : 'They will be removed from this expansion. Anything that pointed at them keeps its own text.'}
            confirmLabel="Delete"
            destructive
            onConfirm={() => {
              const gone = new Set(confirmDeleteCards.map((c) => c.id));
              void persist({ ...cur, cards: cur.cards.filter((c) => !gone.has(c.id)) });
              setConfirmDeleteCards([]);
              setDeskSel(new Set());
            }}
            onCancel={() => setConfirmDeleteCards([])} />
        ) : null}
        {nfcSend ? <NfcSendModal content={nfcSend.content} label={nfcSend.label} onClose={() => setNfcSend(null)} /> : null}
        {message ? <PopupDialog title={message.title} body={message.body} confirmLabel="OK" onConfirm={() => setMessage(null)} onCancel={() => setMessage(null)} /> : null}
        {confirmDeleteExp?.step === 1 ? (
          <PopupDialog
            dm
            destructive
            title={`Delete ${confirmDeleteExp.exp.name}?`}
            body={`All ${confirmDeleteExp.exp.cards.length} of its cards go with it. Characters already built with them keep their copies, and any file you have exported is untouched.`}
            confirmLabel="Delete"
            onConfirm={() => setConfirmDeleteExp({ exp: confirmDeleteExp.exp, step: 2 })}
            onCancel={() => setConfirmDeleteExp(null)}
          />
        ) : confirmDeleteExp?.step === 2 ? (
          <PopupDialog
            dm
            destructive
            title="THIS CANNOT BE UNDONE"
            body={`DELETE ${confirmDeleteExp.exp.name.toUpperCase()} AND ALL ${confirmDeleteExp.exp.cards.length} OF ITS CARDS?`}
            confirmLabel="DELETE IT"
            cancelLabel="KEEP IT"
            onConfirm={() => {
              const id = confirmDeleteExp.exp.id;
              setConfirmDeleteExp(null);
              setSelectedId(null);
              setEditingCard(null);
              if (isOfficialExpansion(id)) return; // a bundled pack is never deleted, only switched off
              void deleteExpansion(id).then(reload).then(() => showToast(`${confirmDeleteExp.exp.name} deleted`, 'success'));
            }}
            onCancel={() => setConfirmDeleteExp(null)}
          />
        ) : null}
      </AppScreen>
    );
  }

  // ---- card editor overlay (author/edit a card inside the selected expansion) ----
  // Desktop (v0.50.5): the same editor, drawn in the pane beside the list instead of over the screen.
  let editorEl: React.ReactElement | null = null;
  if (editingCard && selected) {
    const existing = typeof editingCard.index === 'number' ? selected.cards[editingCard.index] : undefined;
    const cfg = editingCard.config;
    const initial: CardDraft | undefined = existing
      ? {
          title: existing.title,
          text: existing.text,
          imageUri: existing.imageUri,
          color: existing.color ?? null,
          effects: existing.effects ?? [],
          typeLabel: existing.typeLabel,
          fullImage: existing.fullImage,
          // migrate legacy single-body cards into one section so editing keeps their text
          sections: existing.sections ?? (existing.text ? [{ body: existing.text }] : undefined),
        }
      : undefined;
    const isAncestry = cfg.contentType === 'ancestry';
    /**
     * A FEATURE CARD is the only card with elements (v0.42.3, owner), so it is the only card whose
     * editor offers "+ Add function", and the only one that may not be replaced by a whole picture:
     * a picture cannot be pressed, and the elements are the entire reason the card exists.
     */
    const isFeature = cfg.contentType === 'feature' || (cfg.functions ?? []).length > 0;
    /** v0.42.6: open another card of this pack by id, from a report that names it. */
    const openCardById = (cardId: string) => {
      const i = selected.cards.findIndex((x) => x.id === cardId);
      const c = selected.cards[i];
      if (!c) return;
      setEditingCard({ index: i, config: { advances: c.advances, contentType: c.contentType, domain: c.domain, level: c.level, className: c.className, linkSubclass: c.linkSubclass, classRole: c.classRole, subclass: c.subclass, spellcastTrait: c.spellcastTrait, classSpec: c.classSpec, functions: c.functions, functionCategory: c.functionCategory, tier: c.tier, ancestryEffectTrait: c.ancestryEffectTrait, strikes: c.strikes, weapon: c.weapon, armor: c.armor, typeLabel: c.typeLabel, plaque: c.plaque, typeSpec: c.typeSpec, customType: c.customType } });
    };
    /**
     * A written item, once it has been saved, lands in the list that asked for it.
     *
     * The save is async and rebuilds this block, so the id is picked up here rather than passed: by
     * the time this runs the card is really in the pack, which is what makes the list's name resolve.
     */
    if (pendingWritten.current) {
      const p = pendingWritten.current;
      pendingWritten.current = null;
      setTimeout(() => addStartingItem(p.which, p.id), 0);
    }
    /** Which ids one of the three starting-item lists is holding. */
    const itemIdsFor = (spec: CustomClassSpec | undefined, which: 'fixed' | 'choiceA' | 'choiceB'): string[] =>
      (which === 'fixed' ? spec?.fixedItemIds : which === 'choiceA' ? spec?.choiceAItemIds : spec?.choiceBItemIds) ?? [];
    /** Put a picked card into one of them, without letting the same card in twice. */
    const addStartingItem = (which: 'fixed' | 'choiceA' | 'choiceB', id: string) =>
      setEditingCard((st) => {
        if (!st) return st;
        const spec = st.config.classSpec ?? EMPTY_CLASS_SPEC;
        const key = which === 'fixed' ? 'fixedItemIds' : which === 'choiceA' ? 'choiceAItemIds' : 'choiceBItemIds';
        const cur = itemIdsFor(spec, which);
        if (cur.includes(id)) return st;
        return { ...st, config: { ...st.config, classSpec: { ...spec, [key]: [...cur, id] } } };
      });
    /**
     * The card as it will be saved, so the preview above is the card and not an impression of it.
     *
     * v0.42.5: and optionally as it would be AFTER an advancement, which is item 7. The takes are
     * synthetic, one per advancement offered at the chosen tier, folded through the same
     * `advancedFunctions` the sheet uses, so what the author is shown is what a player at that tier
     * would actually hold.
     */
    const previewFns = (): CardFunction[] | undefined => {
      if (previewTier == null || !cfg.functions?.length) return cfg.functions;
      const id = existing?.id ?? 'preview';
      const takes = (cfg.advances ?? [])
        .filter((a) => !a.tiers.length || a.tiers.includes(previewTier))
        .map((a) => ({ key: `${id}|${a.id}`, tier: previewTier }));
      return advancedFunctions({ id, title: '', functions: cfg.functions, advances: cfg.advances }, takes);
    };
    /**
     * v0.42.7 (owner): the preview ALREADY wears its class.
     *
     * "The goal is to have a cohesive class styling that only has to be done once, and by the time i
     * go into the card creator i already see the same style of its assigned class."
     *
     * A page takes the class's title as well, which is item 10: a page is the class card, and it was
     * showing an empty title and demanding one. See `lib/class-identity`.
     */
    const dressed = (c: LibraryCard): LibraryCard => dressedForClass(c, selected.cards);
    const previewCard = (d: CardDraft): LibraryCard => dressed({
      id: existing?.id ?? 'preview',
      contentType: cfg.contentType,
      title: d.title,
      text: d.text,
      imageUri: d.imageUri,
      color: d.color,
      typeLabel: cfg.typeLabel ?? d.typeLabel,
      sections: d.sections,
      functions: previewFns(),
      domain: cfg.domain,
      level: cfg.level,
      className: cfg.className,
      /**
       * v0.43.0 (owner): the SPEC, which is what makes a page a page.
       *
       * "If I create a new class, and then I create another page of that class, the preview doesn't
       * inherit the styling, which is wrong." It was: `inheritsClassLook` asks whether the card is a
       * class page, and it asks by reading `classSpec.role`, which this object did not carry. So
       * `dressed` saw a plain class card, declined to dress it, and the preview opened in the default
       * paint on the one card that was supposed to arrive already wearing its class.
       */
      classSpec: cfg.classSpec,
      subclass: cfg.subclass,
      tier: cfg.tier,
      weapon: cfg.weapon,
      armor: cfg.armor,
      // v0.43.0: the chip, and the kind this card belongs to, so both preview live.
      plaque: cfg.plaque,
      typeSpec: cfg.typeSpec,
      customType: cfg.customType,
      fullImage: d.fullImage,
    });
    editorEl = (
      <CardEditor
        key={existing?.id ?? `new-${cfg.contentType}`}
        inline={desktop}
        backRef={editorBack}
        draftRef={liveDraft}
        // v0.50.5 (owner): a class's banner is set on the class card itself.
        banner={cfg.contentType === 'class' && cfg.classSpec?.role !== 'page'}
        kindLabel={cfg.typeLabel || CONTENT_TYPE_LABEL[cfg.contentType]}
        previewSubtitle={cfg.contentType === 'subclass' ? SUBCLASS_TIER_LABEL[cfg.tier ?? 1] : undefined}
        initial={initial}
        sectioned
        sectionsConfig={isAncestry ? { ancestryFeatures: true } : undefined}
        noFullImage={isFeature}
        /**
         * THE EXPANSION'S OWN ELEMENTS, as variables (v0.42.5, owner).
         *
         * "I created a counter function card that has a name, it was called Counter Variable. I went
         * to create another card, which i wanted a modifier for, and I wanted the formula of that
         * modifier to be based on the number of that counter, but Counter Variable does not show up
         * as a variable for card modifiers."
         *
         * `functionVars` was only ever asked of a CHARACTER's cards, so while authoring there was no
         * character and the list was empty. Here the pack itself is the source: every card in it, plus
         * the one being edited, so an element can be referenced the moment it exists. No player state,
         * so the values shown are the author's own defaults, which is the only truthful answer before
         * anybody has played the card.
         */
        functionVars={functionVars(
          [...selected.cards.filter((c) => c.id !== existing?.id), ...(cfg.functions?.length ? [{ id: existing?.id ?? 'preview', title: existing?.title?.trim() || 'This card', functions: cfg.functions, advances: cfg.advances }] : [])],
          undefined,
          [],
        )}
        /**
         * THE PREVIEW (v0.42.3, owner): the real `LibraryForgedCard`, which is the component the
         * character sheet draws, with this card's own elements and live state. Not a mock-up of the
         * card and not a swatch in a panel: what is approved here is what ships.
         */
        /**
         * A TEMPLATE PREVIEWS AS ITS CHIP (v0.43.1, owner).
         *
         * "I don't actually want to see a card. The preview should just be the chip and the golden
         * outline that goes as a decoration in the cards so that I can see how it looks."
         *
         * Drawn at the size the card draws it, from the very spec the controls below are editing, so
         * what is approved here is what the set will wear. Everything else still previews as the real
         * card, because everything else IS one.
         */
        templateMode={isTemplateConfig(cfg)}
        renderPreview={(d) =>
          isTemplateConfig(cfg) ? (
            <ChipPreview
              label={d.title.trim() || CONTENT_TYPE_LABEL[cfg.contentType]}
              theme={plaqueThemeOf(cfg.plaque) ?? getPlaqueTheme(d.title.trim() || CONTENT_TYPE_LABEL[cfg.contentType])}
            />
          ) : (
            <LibraryForgedCard
              card={previewCard(d)}
              // v0.43.0: the pack, so an inherited chip resolves in the preview as it will on the card.
              pack={selected.cards}
              functionStates={fnStates}
              onFunction={(fid, next) => setFnStates((st) => ({ ...st, [fid]: next }))}
            />
          )
        }
        sectionFunctions={
          isFeature
            ? {
                list: cfg.functions ?? [],
                editingId: editingFn,
                onEdit: setEditingFn,
                onChange: (functions) => setEditingCard((st) => (st ? { ...st, config: { ...st.config, functions } } : st)),
                renderEditor: (fn) => (
                  <FunctionEditor
                    fn={fn}
                    advance={(cfg.advances ?? []).find((a) => a.functionId === fn.id)}
                    previewTier={previewTier}
                    onPreviewTier={setPreviewTier}
                    onChange={(next) => setEditingCard((st) => (st ? { ...st, config: { ...st.config, functions: (st.config.functions ?? []).map((x) => (x.id === fn.id ? next : x)) } } : st))}
                    onAdvance={(a) =>
                      setEditingCard((st) =>
                        st
                          ? { ...st, config: { ...st.config, advances: [...(st.config.advances ?? []).filter((x) => x.functionId !== fn.id), ...(a ? [a] : [])] } }
                          : st,
                      )
                    }
                  />
                ),
              }
            : undefined
        }
        /**
         * A TEMPLATE IS NOT A CARD (v0.43.0, owner).
         *
         * "I need you to make it very clear that this is not a customizable area. This is just a card
         * template; it's not an individual card that's being created, it's a system that's being
         * started."
         *
         * So the body controls go, and this takes their place. What is left in the editor is the
         * identity: the name, the art, the colour and the chip, which is exactly what a template owns
         * and hands to everything that joins it.
         */
        templateNotice={
          isTemplateConfig(cfg) ? (
            <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke={Rune.goldEdge} strokeWidth={1.2} style={{ padding: 11, gap: 4 }}>
              <Text style={{ color: Rune.goldText, fontSize: 11, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                {cfg.contentType === 'class' ? 'You are starting a class' : cfg.contentType === 'customDomain' ? 'You are starting a domain' : 'You are starting a kind of card'}
              </Text>
              {/* What to do NEXT, which is the only thing an author needs from this box. */}
              <Text style={{ color: Rune.sheet, fontSize: 11.5, fontFamily: Body.regular, lineHeight: 16 }}>
                {cfg.contentType === 'class'
                  ? 'Give it a name, a chip and a banner. Then add Class info cards for the pages players read: they wear the banner, and the first one you write decides their colour.'
                  : cfg.contentType === 'customDomain'
                    ? 'Give it a name and a chip. Then write Domain cards in this pack and set each one\u2019s domain to this.'
                    : 'Give it a name and a chip. Then use Add card, where this type is offered by name, to write its cards.'}
              </Text>
              <Text style={{ color: Rune.muted, fontSize: 10, fontFamily: Body.regular, lineHeight: 14 }}>
                Nobody ever holds this one.
              </Text>
            </ChamferBox>
          ) : undefined
        }
        // v0.30.0: the details block, rewritten as the form below is filled in.
        generatedBody={formMarkdown(cfg)}
        extraField={
          <ContentConfig
            config={cfg}
            card={existing ?? { id: 'new', contentType: cfg.contentType, title: '', text: '', imageUri: null }}
            siblings={selected.cards.filter((c) => c.id !== existing?.id)}
            onPickItems={setPickingItems}
            onOpenCard={openCardById}
            onWriteItem={setWritingItem}
            desktop={desktop}
            picture={() => { const d = liveDraft.current; return d ? (d.fullImage ? d.imageUri : null) : existing?.fullImage ? existing.imageUri ?? null : null; }}
            onChange={(config) => setEditingCard((s) => (s ? { ...s, config } : s))}
          />
        }
        overlay={
          /**
           * THE CARD BROWSER, picking a class's starting items (v0.42.3, owner).
           *
           * The same component the sheet's Add Gear opens, in a select mode: adding a card here puts
           * its id in one of the class's three lists instead of on a character. It already draws real
           * cards, already has the category tabs, and already surfaces this expansion's own records,
           * which is exactly why it is reused rather than rebuilt as another chip cloud.
           */
          pickingItems ? (
            <GearBrowser
              itemsOnly
              acquiredIds={new Set(itemIdsFor(cfg.classSpec, pickingItems))}
              // v0.42.7 (owner): "must include all homebrew weapons, armor or loot or consumables".
              // Every enabled pack, not just this one, plus this one whether or not it is enabled yet.
              enabledExpansionIds={[...new Set([selected.id, ...(expansions ?? []).filter(isExpansionEnabled).map((e) => e.id)])]}
              onAdd={(id) => { addStartingItem(pickingItems, id); setPickingItems(null); }}
              onAddCustom={(lc) => { addStartingItem(pickingItems, lc.id); setPickingItems(null); }}
              onClose={() => setPickingItems(null)}
            />
          ) : writingItem ? (
            // The one-field maker for "50 feet of rope" (v0.42.7). It opens from inside the editor, so it is drawn over it
            // (Koy, Nov 2026: on the library screen it opened behind the editor, and "Write one" seemed to do nothing).
          <PopupDialog
            title="Name the item"
            body="It becomes a real card in this pack, with no picture and no rules text. You can open it later and give it either."
            confirmLabel="Add it"
            cancelLabel="Cancel"
            onConfirm={() => {
              const title = writtenTitle.trim();
              const which = writingItem;
              setWritingItem(null);
              setWrittenTitle('');
              if (!title) return;
              const item: LibraryCard = { id: newId('lc'), contentType: 'inventory', title, text: '', imageUri: null };
              pendingWritten.current = { which, id: item.id };
              void persist({ ...selected, cards: [...selected.cards, item] });
            }}
            onCancel={() => { setWritingItem(null); setWrittenTitle(''); }}>
            <View style={{ marginTop: 12 }}>
              <TextField label="What it is" value={writtenTitle} placeholder="e.g. 50 feet of rope" maxLength={60} onChangeText={setWrittenTitle} />
            </View>
          </PopupDialog>
          ) : undefined
        }
        onCancel={() => setEditingCard(null)}
        onSave={(d) => {
          const cards = [...selected.cards];
          const base: LibraryCard = {
            id: existing?.id ?? newId('lc'),
            contentType: cfg.contentType,
            title: d.title,
            text: d.text,
            imageUri: d.imageUri,
            color: d.color,
            effects: d.effects,
            typeLabel: cfg.contentType === 'generic' ? cfg.typeLabel : d.typeLabel,
            /**
             * v0.43.0: the chip, the declaration, and the kind this card joins.
             *
             * An empty chip spec is stored as nothing, so "back to the default chip" really is the
             * default rather than a spec that happens to say nothing.
             */
            plaque: plaqueIsSet(cfg.plaque) ? cfg.plaque : undefined,
            typeSpec: cfg.contentType === 'type' ? { step: cfg.typeSpec?.step !== false, stepLabel: cfg.typeSpec?.stepLabel, stepHint: cfg.typeSpec?.stepHint, pick: cfg.typeSpec?.pick ?? 1 } : undefined,
            customType: cfg.contentType === 'type' ? undefined : cfg.customType,
            sections: d.sections,
            domain: cfg.contentType === 'domain' ? cfg.domain : undefined,
            level: cfg.contentType === 'domain' ? cfg.level ?? 1 : undefined,
            /**
             * v0.43.0: a class PAGE keeps the class it belongs to.
             *
             * This dropped `className` for every card of type `class`, pages included, so a page was
             * saved with nothing pointing at its class: it failed its own validator ("say which class
             * this page belongs to"), fell out of `assembleClass`, and could not inherit the look the
             * author had just chosen for it. Only a BASE class card has no parent, because it IS one.
             */
            className: cfg.contentType === 'class' && cfg.classSpec?.role !== 'page' ? undefined : cfg.className,
            linkSubclass: cfg.contentType === 'class' ? undefined : cfg.linkSubclass,
            classRole: cfg.classRole,
            classSpec: cfg.contentType === 'class' ? cfg.classSpec : undefined,
            // v0.42.3: elements ride a FEATURE card. A card that has them from before this release
            // keeps them (it is still `isFeature` above, and its type can be changed); nothing else
            // can gain them, which is what makes the other forms stay short.
            functions: meaningfulFunctions(cfg.functions).length ? prunedFunctions(d.sections, meaningfulFunctions(cfg.functions)) : undefined,
            functionCategory: cfg.functionCategory?.label.trim() ? cfg.functionCategory : undefined,
            // v0.42.1: an advancement whose element has gone is dropped with it, never left dangling.
            advances: (cfg.advances ?? []).filter((a) => meaningfulFunctions(cfg.functions).some((f) => f.id === a.functionId)).length
              ? (cfg.advances ?? []).filter((a) => meaningfulFunctions(cfg.functions).some((f) => f.id === a.functionId))
              : undefined,
            subclass: cfg.contentType === 'subclass' ? cfg.subclass : undefined,
            spellcastTrait: cfg.contentType === 'subclass' ? cfg.spellcastTrait : undefined,
            tier: cfg.contentType === 'subclass' ? cfg.tier ?? 1 : undefined,
            ancestryEffectTrait: cfg.contentType === 'ancestry' ? cfg.ancestryEffectTrait : undefined,
            // A picture's strike lines mean nothing once the card is written out as text again.
            strikes: cfg.contentType === 'ancestry' && d.fullImage ? cfg.strikes : undefined,
            weapon: cfg.contentType === 'weapon' ? cfg.weapon : undefined,
            armor: cfg.contentType === 'armor' ? cfg.armor : undefined,
            fullImage: d.fullImage, // v0.34.8: the card IS the picture
          };
          if (typeof editingCard.index === 'number') cards[editingCard.index] = base;
          else cards.push(base);
          void persist({ ...selected, cards });
          setEditingCard(null);
        }}
      />
    );
    if (!desktop) return editorEl;
  }

  // ---- official expansion detail (read-only) ----
  // v0.12.2: bundled expansions (The Void) are read-only — name/author/description + card count + the
  // global enable toggle only. No edit/share/add/delete, no editable card list. Their cards live in the
  // catalog (the record's own `cards` is empty), so the count comes from there.
  if (!desktop && selected && (selected.official || isOfficialExpansion(selected.id))) {
    const cardCount = expansionCardCount(selected);
    const on = isEnabledForCreation(selected);
    return (
      <AppScreen dm={dm} desktopMaxWidth={880} title={selected.name} onBack={() => setSelectedId(null)}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <ChamferBox chamfer={10} fill="rgba(14,17,22,0.9)" stroke="rgba(218,162,73,0.4)" strokeWidth={1.2} style={{ padding: 12, gap: 8 }}>
            <Text style={{ color: P.goldText, fontSize: 11, fontFamily: Body.bold, letterSpacing: 0.6 }}>by {selected.author || 'unknown'} · {cardCount} card{cardCount === 1 ? '' : 's'}</Text>
            {selected.description ? <Text style={{ color: P.muted, fontSize: 12.5, fontFamily: Body.regular, lineHeight: 18 }}>{selected.description}</Text> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: P.ivory, fontSize: 13, fontFamily: Body.bold }}>{on ? 'Enabled for creation' : 'Disabled'}</Text>
                <Text style={{ color: P.muted, fontSize: 10.5, fontFamily: Body.regular, marginTop: 2 }}>Official expansion, read only</Text>
              </View>
              <ExpansionToggle on={on} onToggle={() => toggleExpansion(selected, !on)} />
            </View>
          </ChamferBox>
        </ScrollView>
      </AppScreen>
    );
  }

  // ---- expansion detail ----
  let packTools: { report: ReturnType<typeof shareReport>; share: (cards: LibraryCard[]) => void; doShare: (cards: LibraryCard[]) => void } | null = null;
  if (selected && !(selected.official || isOfficialExpansion(selected.id))) {
    const s = expansionSummary(selected);
    /** What is stopping this pack from being shared. One answer, used by the badge and the dialog. */
    const report = shareReport(selected);
    /**
     * The header, re-laid out (v0.42.3, owner: "this entire interface is pretty ass").
     *
     * What it was: three identical ghost buttons over a wall of rows, one of them labelled "Campaign",
     * which said nothing and then walked you through two pop-ups. What it is:
     *
     *  - the pack's own line (author, version, count), then its description, as one quiet block
     *  - ONE row of actions, in the order you would use them: edit the pack, set its campaign rules,
     *    send it. Labels that say what they do. Campaign settings opens in one tap.
     *  - the destructive action is NOT here. It lives on the hold menu, like a DM campaign's does.
     *
     * The gallery gets everything below, because the cards are what the screen is about, and the two
     * creation buttons close it off at the bottom where the primary action belongs.
     */
    /**
     * SHARING, gated once (v0.42.5, owner).
     *
     * v0.42.4 checked, said "Could not share that expansion" in a toast, and on native wrote the file
     * anyway: the check and the act were separate pieces of code and only one of them ran. There is
     * one gate now, `canSharePack`, and the only path to `doShare` is through a dialog that exists
     * solely when the report is clean.
     *
     * The VERSION is stamped here rather than on save (owner): a version is what an installed copy
     * compares itself against, so it moves when what would arrive is different, and not when somebody
     * typed a letter. See `lib/pack-version`.
     */
    const doShare = (cards: LibraryCard[]) => {
      playSfx('buttonTap');
      const whole = cards === selected.cards;
      const stamped = whole ? afterShare(selected) : { ...selected, cards, version: nextShareVersion({ ...selected, cards }) };
      // v0.34.8: the pictures travel INSIDE the file. A card's imageUri is a path into this phone, so
      // a pack shared without this arrived with every image blank.
      void embedExpansionImages(stamped)
        .then((packed) => exportRkp({ kind: 'expansion', payload: packed }, stamped.name))
        .then(() => {
          // Recorded only after the file actually left, so a failed write does not claim a version.
          if (whole) void persist(stamped);
          showToast(`${stamped.name} v${stamped.version} shared.`, 'success');
        })
        .catch(() => showToast('Could not write that file. Nothing was shared.', 'error'));
    };
    /** A selection of cards travels as a pack of its own, and is held to the same standard. */
    const share = (cards: LibraryCard[]) => {
      const pack = cards === selected.cards ? selected : { ...selected, cards };
      if (!canSharePack(pack)) { setReportFor(cards); return; }
      doShare(cards);
    };
    packTools = { report, share, doShare };
    if (!desktop) return (
      <AppScreen dm={dm} desktopMaxWidth={880} title={selected.name} onBack={() => setSelectedId(null)}>
        <View style={{ flex: 1, gap: Gap.group }}>
          <View style={{ gap: Gap.intra }}>
            <View style={{ gap: Gap.hair }}>
              <Text style={{ color: P.goldText, fontSize: 10.5, fontFamily: Body.bold, letterSpacing: 0.8, textTransform: 'uppercase' }}>
                by {selected.author || 'unknown'} · v{nextShareVersion(selected)} · {s.cardCount} card{s.cardCount === 1 ? '' : 's'}
              </Text>
              {selected.description ? (
                <Text style={{ color: P.muted, fontSize: 12, fontFamily: Body.regular, lineHeight: 17 }}>{selected.description}</Text>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <RuneButton dm={dm} label="Edit details" kind="ghost" dense height={36} style={{ flex: 1 }} onPress={() => setMetaForm('edit')} />
              {/* v0.42.3 (owner): the real name, and one tap. */}
              {/* v0.42.3 (owner): campaign settings ARE the character creator. The DM walks the same
                  carousels a player walks and turns cards off from inside them. One tap to get there,
                  and no pop-up on the way. See `create-screen`'s campaign mode. */}
              <RuneButton dm={dm} label="Campaign settings" kind="ghost" dense height={36} style={{ flex: 1.4 }} onPress={() => { playSfx('buttonTap'); router.push(`/create?campaign=${selected.id}` as Href); }} />
              {/* v0.34.8 (owner): saving a half-finished pack is fine, sending one is not. */}
              {/**
                * v0.42.5 (owner): "Add a yellow warning symbol in the corner of the Share Pack button
                * for the expansion pack if it has red-warnings active, this way the user knows to tap
                * it to see what problems have risen."
                *
                * The button always opens the report now, whether the pack is ready or not: the two
                * questions it answers, "why can I not share this" and "is this ready", are the same
                * question asked at different times.
                */}
              <View style={{ flex: 1 }}>
                <RuneButton dm={dm} label="Share pack" kind="ghost" dense height={36} onPress={() => { playSfx('buttonTap'); setReportFor(selected.cards); }} />
                {report.ok ? null : (
                  <View pointerEvents="none" style={{ position: 'absolute', top: -5, right: -5 }}>
                    <WarningTriangle size={16} />
                  </View>
                )}
              </View>
            </View>
          </View>

          {/* v0.42.3 (owner): the cards, drawn as cards. See `expansion-gallery-view`. */}
          {/**
            * EVERY CARD IS VISIBLE (v0.42.7, owner).
            *
            * "Some cards are missing from the gallery but present in the data because share pack does
            * not let me share because of the existence of the invisible cards."
            *
            * v0.42.6 hid class PAGES here, on the reasoning that a class and its pages are one card.
            * That is true of creation and of Add Gear, where a class is a thing you pick; it is false
            * of the pack's own gallery, which is the only place an author can reach a card to fix or
            * delete it. Hiding one there meant the share report could name a card that was nowhere on
            * screen, and the pack could not be shared or repaired.
            *
            * So: the gallery shows everything the pack contains, always. Assembly stays where it
            * belongs, in the two places a class is CHOSEN.
            */}
          <ExpansionGallery
            cards={selected.cards}
            dm={dm}
            actions={{
              onEdit: (c) =>
                setEditingCard({
                  index: selected.cards.findIndex((x) => x.id === c.id),
                  config: { advances: c.advances, contentType: c.contentType, domain: c.domain, level: c.level, className: c.className, linkSubclass: c.linkSubclass, classRole: c.classRole, subclass: c.subclass, spellcastTrait: c.spellcastTrait, classSpec: c.classSpec, functions: c.functions, functionCategory: c.functionCategory, tier: c.tier, ancestryEffectTrait: c.ancestryEffectTrait, strikes: c.strikes, weapon: c.weapon, armor: c.armor, typeLabel: c.typeLabel, plaque: c.plaque, typeSpec: c.typeSpec, customType: c.customType },
                }),
              onShare: (cs) => {
                // One card goes as a card (it can travel by NFC); several go as a pack of their own.
                if (cs.length === 1) { void embedCardImageForNfc(cs[0]).then((card) => setNfcSend({ content: { kind: 'card', payload: card }, label: card.title || 'card' })); return; }
                share(cs);
              },
              onMove: (cs) => setMovingCards(cs),
              onDelete: (cs) => setConfirmDeleteCards(cs),
            }}
          />

          <View style={{ gap: 8, paddingBottom: 4 }}>
            {/* v0.34.8 (owner): a whole folder of finished card faces becomes a whole pack in one go. */}
            <RuneButton dm={dm} label="Add cards from images" kind="ghost" dense height={36} onPress={() => void addCardsFromImages(selected)} />
            <RuneButton dm={dm} label="Add card" kind="primary" height={46} onPress={() => setChoosingType(true)} />
          </View>
        </View>

        {metaForm === 'edit' ? (
          <MetaForm initial={selected} onCancel={() => setMetaForm(null)} onSave={(m) => { void persist({ ...selected, ...m }); setMetaForm(null); }} />
        ) : null}
        {choosingType ? (
          <TypeChooser
            types={contentTypes(selected.cards)}
            onPick={(t, customType) => {
              setChoosingType(false);
              // v0.43.0: a card of one of this pack's own kinds. It is an ordinary card that names a
              // type, so there is nothing else to ask: straight into the editor.
              if (customType) { setEditingCard({ index: 'new', config: { ...defaultConfigFor(t), customType } }); return; }
              // v0.42.4 (owner): a CLASS card is asked what kind it is before the editor opens, because
              // the answer decides every field in it. Everything else goes straight in.
              if (t === 'class') { setAskingClassRole(true); return; }
              /**
               * v0.42.7 (owner): a FEATURE and a SUBCLASS are asked their class first, too.
               *
               * "When making a feature card give the user a pop-up where they choose what class that
               * feature belongs to", and the same for a subclass, "and thus copies the style of the
               * class it is going to be a subclass for". The answer decides how the card LOOKS, so
               * being asked after writing it would mean watching it change underneath you.
               */
              if (t === 'feature' || t === 'subclass') { setAskingClassFor(t); return; }
              setEditingCard({ index: 'new', config: defaultConfigFor(t) });
            }}
            onClose={() => setChoosingType(false)}
          />
        ) : null}
        {confirmDeleteCards.length ? (
          <PopupDialog
            title={confirmDeleteCards.length === 1 ? 'Delete card?' : `Delete ${confirmDeleteCards.length} cards?`}
            body={confirmDeleteCards.length === 1
              ? `"${confirmDeleteCards[0].title || 'Untitled'}" will be removed from this expansion.`
              : 'They will be removed from this expansion. Anything that pointed at them keeps its own text.'}
            confirmLabel="Delete"
            destructive
            onConfirm={() => {
              const gone = new Set(confirmDeleteCards.map((c) => c.id));
              void persist({ ...selected, cards: selected.cards.filter((c) => !gone.has(c.id)) });
              setConfirmDeleteCards([]);
            }}
            onCancel={() => setConfirmDeleteCards([])} />
        ) : null}

        {movingCards.length ? (
          <MoveCardModal
            cards={movingCards}
            source={selected.cards}
            targets={(expansions ?? []).filter((e) => e.id !== selected.id && !isOfficialExpansion(e.id))}
            onClose={() => setMovingCards([])}
            onPick={(dest, mode) => {
              const r = moveCards(selected.cards, dest.cards, movingCards.map((c) => c.id), mode);
              setMovingCards([]);
              // Two saves, source first, so a crash between them leaves the cards duplicated rather
              // than lost. Duplicates the author can delete; a hole they cannot get back.
              void persist({ ...dest, cards: r.to })
                .then(() => (mode === 'move' ? persist({ ...selected, cards: r.from }) : undefined))
                .then(() => showToast(`${r.moved.length === 1 ? '1 card' : `${r.moved.length} cards`} ${mode === 'move' ? 'moved' : 'copied'} to ${dest.name}.`, 'success'))
                .catch(() => showToast('Could not send that card.', 'error'));
            }}
          />
        ) : null}
        {/**
          * WHAT KIND OF CLASS CARD (v0.42.4, owner).
          *
          * "Make it into a decently sized pop-up that makes sure that the user knows if they wish to
          * add a page to a class or if they wish to make a new class. From here, make the UI flow
          * work and if the user wishes to change this they must cancel the card and add a new one."
          *
          * Asked here, before the editor, because the answer decides which form the author gets and
          * finding out after writing the card is the thing this replaces. It is not offered again
          * inside: the two cards have nothing in common but a title.
          */}
        {askingClassRole ? (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
            <DimScreen opacity={0.9} />
            {/**
              * v0.42.7 (owner): it must FIT.
              *
              * "The onboarding for the class cards is making the pop-up bleed outside the screen."
              * Three paragraphs of explanation, two option blocks and a button came to more than a
              * phone is tall. The box is now bounded and its middle scrolls, which is the only shape
              * that cannot bleed whatever is put in it, and the explanation itself is cut to the three
              * sentences that actually answer the question being asked.
              */}
            <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 332, maxHeight: '86%', paddingHorizontal: 14, paddingVertical: 14, gap: Gap.intra }}>
              <Text style={{ color: Rune.goldText, fontSize: 16, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>What kind of class card?</Text>

              {/**
                * THE THREE KINDS OF CARD A CLASS IS MADE OF (v0.42.6, owner).
                *
                * "Try to have good (non-animated) onboarding for the first time a DM opens the class
                * card creation pop-up... it must clear up the dynamic of class cards, class card pages
                * and feature cards."
                *
                * Shown the FIRST time only, and brought back by the `?` on the main menu like every
                * other tour. It is here rather than in a tour of its own because this is the moment the
                * question is actually being asked, and an explanation somewhere else is an explanation
                * nobody reads.
                */}
              <ScrollView showsVerticalScrollIndicator contentContainerStyle={{ gap: Gap.intra, paddingBottom: 2 }}>
                {shouldShow('classcards') ? (
                  <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.35)" strokeWidth={1.1} style={{ padding: 10, gap: 5 }}>
                    <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14.5 }}>
                      <Text style={{ fontFamily: Body.bold }}>Class card</Text>: starts the class. A name and a chip, plus its numbers, domains and starting items. Nobody ever holds one.
                    </Text>
                    <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14.5 }}>
                      <Text style={{ fontFamily: Body.bold }}>Class info card</Text>: a page a player actually reads. Write as many as the class needs; they wear the class card&apos;s banner, and the FIRST one decides their colour.
                    </Text>
                    <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14.5 }}>
                      <Text style={{ fontFamily: Body.bold }}>Feature card</Text>: optional, a card of its own in the player&apos;s arsenal. The only kind that carries counters, dice and switches.
                    </Text>
                    <RuneButton dm={dm} label="Got it" kind="ghost" dense height={30} onPress={() => { playSfx('buttonTap'); finishTour('classcards'); setTourNonce((n) => n + 1); }} />
                  </ChamferBox>
                ) : null}

                <Pressable
                  onPress={() => { playSfx('buttonTap'); setAskingClassRole(false); setEditingCard({ index: 'new', config: { contentType: 'class', classSpec: { ...EMPTY_CLASS_SPEC, role: 'base' } } }); }}
                  accessibilityRole="button"
                  accessibilityLabel="A new class">
                  <ChamferBox chamfer={8} fill="rgba(20,24,31,0.85)" stroke={Rune.goldEdge} strokeWidth={1.2} style={{ padding: 11, gap: 4 }}>
                    <Text style={{ color: Rune.ivory, fontSize: 14.5, fontFamily: Body.bold }}>A new class</Text>
                    <Text style={{ color: Rune.muted, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14 }}>
                      A name, a chip, the numbers, the two domains and the starting items. Everything else points back at it, and no player ever holds it.
                    </Text>
                  </ChamferBox>
                </Pressable>

                <Pressable
                  onPress={() => { playSfx('buttonTap'); setAskingClassRole(false); setAskingParentClass(true); }}
                  accessibilityRole="button"
                  accessibilityLabel="A class info card">
                  <ChamferBox chamfer={8} fill="rgba(20,24,31,0.85)" stroke={Rune.goldEdge} strokeWidth={1.2} style={{ padding: 11, gap: 4 }}>
                    <Text style={{ color: Rune.ivory, fontSize: 14.5, fontFamily: Body.bold }}>A class info card</Text>
                    <Text style={{ color: Rune.muted, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14 }}>
                      A page players read, for a class that already exists, yours or one from the base game. It takes that class&apos;s name, chip and banner, and the first one you write sets the colour for all of them.
                    </Text>
                  </ChamferBox>
                </Pressable>
              </ScrollView>

              <RuneButton dm={dm} label="Cancel" kind="ghost" height={38} onPress={() => setAskingClassRole(false)} />
            </ChamferBox>
          </View>
        ) : null}
        {reportFor ? (
          <ShareReportDialog
            report={shareReport({ cards: reportFor })}
            packName={selected.name}
            onGoToCard={(cardId) => {
              const i = selected.cards.findIndex((x) => x.id === cardId);
              const c = selected.cards[i];
              setReportFor(null);
              if (!c) return;
              setEditingCard({ index: i, config: { advances: c.advances, contentType: c.contentType, domain: c.domain, level: c.level, className: c.className, linkSubclass: c.linkSubclass, classRole: c.classRole, subclass: c.subclass, spellcastTrait: c.spellcastTrait, classSpec: c.classSpec, functions: c.functions, functionCategory: c.functionCategory, tier: c.tier, ancestryEffectTrait: c.ancestryEffectTrait, strikes: c.strikes, weapon: c.weapon, armor: c.armor, typeLabel: c.typeLabel, plaque: c.plaque, typeSpec: c.typeSpec, customType: c.customType } });
            }}
            onShare={() => { const cards = reportFor; setReportFor(null); doShare(cards); }}
            onClose={() => setReportFor(null)}
          />
        ) : null}
        {/**
          * WHICH CLASS IS THIS A PAGE OF (v0.42.6, owner)?
          *
          * "Instead of asking what class it corresponds to INSIDE the card dialogue, I want a pop-up
          * BEFORE the card creation dialogue after the user selected that it is a class card page, so
          * a pop-up after the class card pop-up, which asks what class it belongs to, to inherit its
          * title, styling and everything."
          *
          * It has to be first because everything about the card follows from it: a page takes its
          * class's name, its colour and its art, and an author who answered it four fields in had
          * already been asked for things the class was going to supply.
          */}
        {/* The class picker, shared by a page, a feature and a subclass. What differs is only what it
            says it is for, and what the chosen class then does to the card. */}
        {askingClassFor ? (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
            <DimScreen opacity={0.9} />
            <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 332, maxHeight: '86%', paddingHorizontal: 14, paddingVertical: 14, gap: Gap.intra }}>
              <Text style={{ color: Rune.goldText, fontSize: 16, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {askingClassFor === 'feature' ? 'Whose feature is this?' : 'A subclass of which class?'}
              </Text>
              <ScrollView showsVerticalScrollIndicator contentContainerStyle={{ gap: Gap.tightRow, paddingBottom: 2 }}>
                {askingClassFor === 'feature' && shouldShow('featurecards') ? (
                  <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.35)" strokeWidth={1.1} style={{ padding: 10, gap: 5 }}>
                    <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14.5 }}>
                      A feature card is a card of its own in the player&apos;s arsenal. It never appears among the class&apos;s pages.
                    </Text>
                    <Text style={{ color: Rune.sheet, fontSize: 10.5, fontFamily: Body.regular, lineHeight: 14.5 }}>
                      It is the only kind that carries counters, dice, switches and text fields, and the only kind whose numbers can be
                      rolled with or used in a modifier. Reach for one when an ability needs something the player presses.
                    </Text>
                    <RuneButton dm={dm} label="Got it" kind="ghost" dense height={30} onPress={() => { playSfx('buttonTap'); finishTour('featurecards'); setTourNonce((n) => n + 1); }} />
                  </ChamferBox>
                ) : null}
                {/* Belonging to no class at all is allowed: a feature can be a loose card. */}
                {askingClassFor === 'feature' ? (
                  <Pressable onPress={() => { playSfx('buttonTap'); const t = askingClassFor; setAskingClassFor(null); setEditingCard({ index: 'new', config: defaultConfigFor(t) }); }} accessibilityRole="button" accessibilityLabel="No class">
                    <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.4)" strokeWidth={1.1} style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 12 }}>
                      <Text style={{ color: Rune.sheet, fontSize: 13, fontFamily: Body.semibold }}>No class, a card on its own</Text>
                    </ChamferBox>
                  </Pressable>
                ) : null}
                {classTitles(selected.cards).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => { playSfx('buttonTap'); const k = askingClassFor; setAskingClassFor(null); setEditingCard({ index: 'new', config: { ...defaultConfigFor(k), className: t } }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Of ${t}`}>
                    <ChamferBox chamfer={8} fill="rgba(20,24,31,0.85)" stroke={Rune.goldEdge} strokeWidth={1.1} style={{ minHeight: 42, justifyContent: 'center', paddingHorizontal: 12 }}>
                      <Text style={{ color: Rune.ivory, fontSize: 14, fontFamily: Body.bold }}>{t}</Text>
                    </ChamferBox>
                  </Pressable>
                ))}
                <Text style={{ color: Rune.bronze, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 6 }}>Base game classes</Text>
                {BUILTIN_CLASS_LABELS.map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => { playSfx('buttonTap'); const k = askingClassFor; setAskingClassFor(null); setEditingCard({ index: 'new', config: { ...defaultConfigFor(k), className: t } }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Of ${t}`}>
                    <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.4)" strokeWidth={1.1} style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 12 }}>
                      <Text style={{ color: Rune.sheet, fontSize: 13, fontFamily: Body.semibold }}>{t}</Text>
                    </ChamferBox>
                  </Pressable>
                ))}
              </ScrollView>
              <RuneButton dm={dm} label="Cancel" kind="ghost" height={38} onPress={() => setAskingClassFor(null)} />
            </ChamferBox>
          </View>
        ) : null}
        {askingParentClass ? (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 9000, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(6,8,13,0.9)' }} />
            <DimScreen opacity={0.9} />
            <ChamferBox chamfer={14} fill={Rune.panel} stroke={Rune.goldEdge} strokeWidth={1.6} style={{ width: 336, maxHeight: 560, paddingHorizontal: 16, paddingVertical: 16, gap: Gap.group }}>
              <View style={{ gap: Gap.hair }}>
                <Text style={{ color: Rune.goldText, fontSize: 17, fontFamily: Display.black, textTransform: 'uppercase', letterSpacing: 0.5 }}>Info card for which class?</Text>
                <Text style={{ color: Rune.muted, fontSize: 11, fontFamily: Body.regular, lineHeight: 15 }}>
                  The page takes that class&apos;s name, colour and art, and joins its card as the next page. Only its text is its own.
                </Text>
              </View>
              <ScrollView showsVerticalScrollIndicator contentContainerStyle={{ gap: Gap.tightRow, paddingBottom: 2 }}>
                {classTitles(selected.cards).length === 0 ? (
                  <Text style={{ color: Rune.muted, fontSize: 11.5, fontFamily: Body.italic, lineHeight: 16 }}>
                    There is no class in this pack yet. Make one first, then come back and add pages to it.
                  </Text>
                ) : null}
                {classTitles(selected.cards).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => { playSfx('buttonTap'); setAskingParentClass(false); setEditingCard({ index: 'new', config: { contentType: 'class', className: t, classSpec: { ...EMPTY_CLASS_SPEC, role: 'page' } } }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`A page of ${t}`}>
                    <ChamferBox chamfer={8} fill="rgba(20,24,31,0.85)" stroke={Rune.goldEdge} strokeWidth={1.1} style={{ minHeight: 42, justifyContent: 'center', paddingHorizontal: 12 }}>
                      <Text style={{ color: Rune.ivory, fontSize: 14, fontFamily: Body.bold }}>{t}</Text>
                    </ChamferBox>
                  </Pressable>
                ))}
                {/* A page for a PUBLISHED class, which is how somebody adds their own to a Bard. */}
                <Text style={{ color: Rune.bronze, fontSize: 10, fontFamily: Body.bold, letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 6 }}>Base game classes</Text>
                {BUILTIN_CLASS_LABELS.map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => { playSfx('buttonTap'); setAskingParentClass(false); setEditingCard({ index: 'new', config: { contentType: 'class', className: t, classSpec: { ...EMPTY_CLASS_SPEC, role: 'page' } } }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`A page of ${t}`}>
                    <ChamferBox chamfer={8} fill="rgba(20,24,31,0.7)" stroke="rgba(218,162,73,0.4)" strokeWidth={1.1} style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 12 }}>
                      <Text style={{ color: Rune.sheet, fontSize: 13, fontFamily: Body.semibold }}>{t}</Text>
                    </ChamferBox>
                  </Pressable>
                ))}
              </ScrollView>
              <RuneButton dm={dm} label="Cancel" kind="ghost" height={40} onPress={() => setAskingParentClass(false)} />
            </ChamferBox>
          </View>
        ) : null}
        {nfcSend ? <NfcSendModal content={nfcSend.content} label={nfcSend.label} onClose={() => setNfcSend(null)} /> : null}
        {message ? <PopupDialog title={message.title} body={message.body} confirmLabel="OK" onConfirm={() => setMessage(null)} onCancel={() => setMessage(null)} /> : null}
        {/* v0.35.2 (owner): a whole-picture ancestry cannot be half struck through. Saying so at the
            moment it is saved is the only time the author can still choose the other shape. */}
        {fullImageAncestry ? (
          <PopupDialog
            title="One picture, no cross-outs"
            body={`${fullImageAncestry} is a whole card image, so RuneKeep cannot see where its two features are. In a mixed ancestry the app strikes through the half a character does not keep, and it will not be able to do that here: the player will have to remember which feature is theirs. Writing the two features out as text instead lets the app cross the right one out for them.`}
            confirmLabel="OK"
            cancelLabel="OK"
            onConfirm={() => setFullImageAncestry(null)}
            onCancel={() => setFullImageAncestry(null)}
          />
        ) : null}
      </AppScreen>
    );
  }

  // ---- hub ----
  // v0.12.2: bundled official expansions (The Void) list FIRST in their own read-only section; the
  // player's authored/received expansions follow under "My expansions".
  const officialExps = expansions.filter((e) => e.official === true);
  const customExps = expansions.filter((e) => !e.official);
  if (desktop) return deskPage();
  return (
    <AppScreen
      dm={dm}
      title="Card library"
      onBack={() => leaveThroughSpares(() => { if (router.canGoBack()) router.back(); else { router.replace('/'); endLeave(); } })}
      headerRight={desktop ? (
        <>
          <RuneButton dm={dm} label="Import a file" kind="secondary" height={38} onPress={onImport} />
          <RuneButton dm={dm} label="New expansion" kind="primary" height={38} onPress={() => setMetaForm('new')} />
        </>
      ) : undefined}>
      {desktop ? (
        // Desktop (v0.45.0): the archive as a wide banner of real cards, then the expansions in a grid.
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 26, paddingBottom: 30 }}>
          <ArchiveBanner onOpen={() => { playSfx('enterCardViewer'); leaveThroughSpares(() => router.push('/gallery')); }} />
          {officialExps.length > 0 ? (
            <View style={{ gap: 12 }}>
              <SectionLine label="Official expansions" color={P.goldText} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                {officialExps.map((e) => (
                  <View key={e.id} style={{ width: '32%', minWidth: 340, flexGrow: 1 }}>
                    <ExpansionRow e={e} on={isEnabledForCreation(e)} cardCount={expansionCardCount(e)} onOpen={() => openExpansion(e)} onToggle={() => toggleExpansion(e, !isEnabledForCreation(e))} />
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          <View style={{ gap: 12 }}>
            <SectionLine label="My expansions" color={P.goldText} />
            {customExps.length === 0 ? (
              <Text style={{ color: P.muted, fontSize: 14, fontFamily: Body.medium, lineHeight: 21 }}>
                No expansions yet. Create one to author homebrew cards, or import one a friend shared with you.
              </Text>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                {customExps.map((e) => (
                  <View key={e.id} style={{ width: '32%', minWidth: 340, flexGrow: 1 }}>
                    <ExpansionRow e={e} on={isExpansionEnabled(e)} cardCount={expansionSummary(e).cardCount} onOpen={() => openExpansion(e)} onToggle={() => toggleExpansion(e, !isExpansionEnabled(e))} onHold={() => { playSfx('cardSelect'); setHoldingExp(e); }} />
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      ) : (
      <>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        <Pressable onPress={() => { playSfx('enterCardViewer'); leaveThroughSpares(() => router.push('/gallery')); }} accessibilityRole="button" accessibilityLabel="Browse the card archive">
          {({ pressed }) => (
            <ChamferBox chamfer={12} fill={pressed ? 'rgba(20,24,31,0.95)' : 'rgba(14,17,22,0.9)'} stroke="rgba(218,162,73,0.5)" strokeWidth={1.3} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 14 }}>
              <Svg width={24} height={24} viewBox="0 0 24 24">
                <Path d="M4 5 h12 v14 h-12 z M8 5 v14 M20 8 v11 h-12" fill="none" stroke={P.goldEdge} strokeWidth={1.6} strokeLinejoin="round" />
              </Svg>
              <View style={{ flex: 1 }}>
                <Text style={{ color: P.ivory, fontSize: 16, fontFamily: Display.black, letterSpacing: 0.6, textTransform: 'uppercase' }}>Card archive</Text>
                <Text style={{ color: P.muted, fontSize: 12, fontFamily: Body.medium }}>Every system card, weapon & armor</Text>
              </View>
            </ChamferBox>
          )}
        </Pressable>

        {officialExps.length > 0 ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <Text style={{ color: P.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>Official expansions</Text>
              <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(218,162,73,0.25)' }} />
            </View>
            {officialExps.map((e) => (
              <ExpansionRow
                key={e.id}
                e={e}
                on={isEnabledForCreation(e)}
                cardCount={expansionCardCount(e)}
                onOpen={() => openExpansion(e)}
                onToggle={() => toggleExpansion(e, !isEnabledForCreation(e))}
              />
            ))}
          </>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <Text style={{ color: P.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>My expansions</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(218,162,73,0.25)' }} />
        </View>

        {customExps.length === 0 ? (
          <Text style={{ color: P.muted, fontSize: 12.5, fontFamily: Body.medium, textAlign: 'center', paddingVertical: 14, lineHeight: 18 }}>
            No expansions yet. Create one to author homebrew cards,{'\n'}or import one a friend shared with you.
          </Text>
        ) : (
          customExps.map((e) => (
            <ExpansionRow
              key={e.id}
              e={e}
              on={isExpansionEnabled(e)}
              cardCount={expansionSummary(e).cardCount}
              onOpen={() => openExpansion(e)}
              onToggle={() => toggleExpansion(e, !isExpansionEnabled(e))}
              onHold={() => { playSfx('cardSelect'); setHoldingExp(e); }}
            />
          ))
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 8, paddingBottom: 6 }}>
        <RuneButton dm={dm} label="Import a file" kind="ghost" height={46} style={{ flex: 1 }} onPress={onImport} />
        <RuneButton dm={dm} label="New expansion" kind="primary" height={46} style={{ flex: 1 }} onPress={() => setMetaForm('new')} />
      </View>
      </>
      )}

      {metaForm === 'new' ? (
        <MetaForm
          onCancel={() => setMetaForm(null)}
          onSave={(m) => {
            const exp: Expansion = { id: newId('exp'), createdAt: new Date().toISOString(), cards: [], ...m };
            void persist(exp).then(() => setSelectedId(exp.id));
            setMetaForm(null);
          }}
        />
      ) : null}
      {message ? <PopupDialog title={message.title} body={message.body} confirmLabel="OK" onConfirm={() => setMessage(null)} onCancel={() => setMessage(null)} /> : null}

      {/* The hold menu. Delete lives HERE and nowhere else, the same rule the DM campaigns follow. */}
      {holdingExp ? (
        <PopupDialog
          dm
          title={holdingExp.name}
          body="Open it to author its cards, or remove it from this device."
          confirmLabel="Open it"
          cancelLabel="Close"
          actionsGap={10}
          onConfirm={() => { const e = holdingExp; setHoldingExp(null); openExpansion(e); }}
          onCancel={() => setHoldingExp(null)}>
          <View style={{ marginTop: 14 }}>
            <RuneButton dm label="Delete expansion" kind="ghost" height={40} onPress={() => { const e = holdingExp; setHoldingExp(null); setConfirmDeleteExp({ exp: e, step: 1 }); }} />
          </View>
        </PopupDialog>
      ) : null}

      {confirmDeleteExp?.step === 1 ? (
        <PopupDialog
          dm
          destructive
          title={`Delete ${confirmDeleteExp.exp.name}?`}
          body={`All ${confirmDeleteExp.exp.cards.length} of its cards go with it. Characters already built with them keep their copies, and any file you have exported is untouched.`}
          confirmLabel="Delete"
          onConfirm={() => setConfirmDeleteExp({ exp: confirmDeleteExp.exp, step: 2 })}
          onCancel={() => setConfirmDeleteExp(null)}
        />
      ) : confirmDeleteExp?.step === 2 ? (
        <PopupDialog
          dm
          destructive
          title="THIS CANNOT BE UNDONE"
          body={`DELETE ${confirmDeleteExp.exp.name.toUpperCase()} AND ALL ${confirmDeleteExp.exp.cards.length} OF ITS CARDS?`}
          confirmLabel="DELETE IT"
          cancelLabel="KEEP IT"
          onConfirm={() => {
            const id = confirmDeleteExp.exp.id;
            setConfirmDeleteExp(null);
            setSelectedId(null);
            if (isOfficialExpansion(id)) return; // a bundled pack is never deleted, only switched off
            void deleteExpansion(id).then(reload).then(() => showToast(`${confirmDeleteExp.exp.name} deleted`, 'success'));
          }}
          onCancel={() => setConfirmDeleteExp(null)}
        />
      ) : null}
    </AppScreen>
  );
}

/** A section's name on a gold hairline, the hub's divider. */
function SectionLine({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ color, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1.6, textTransform: 'uppercase' }}>{label}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(218,162,73,0.25)' }} />
    </View>
  );
}

/**
 * The way into the card archive on a desktop window (v0.45.0): a wide banner with a hand of real cards fanned
 * across it, lifting a little under the pointer, so it reads as the place where every card lives.
 */
function ArchiveBanner({ onOpen }: { onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  const fan = useMemo(() => {
    const domains = CATALOG.filter((c) => c.kind === 'domain');
    return Array.from({ length: 7 }, (_, i) => domains[(11 + i * 37) % domains.length]);
  }, []);
  return (
    <Pressable onPress={onOpen} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)} accessibilityRole="button" accessibilityLabel="Browse the card archive">
      <ChamferBox chamfer={16} fill={hover ? 'rgba(20,24,31,0.96)' : 'rgba(14,17,22,0.92)'} stroke={hover ? Rune.goldBright : 'rgba(218,162,73,0.5)'} strokeWidth={1.4}
        style={{ height: 230, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 34, overflow: 'hidden' }}>
        <View style={{ width: 360, gap: 8 }}>
          <Text style={{ color: Rune.ivory, fontSize: 30, fontFamily: Display.black, letterSpacing: 1.2, textTransform: 'uppercase' }}>Card archive</Text>
          <Text style={{ color: Rune.muted, fontSize: 14, fontFamily: Body.medium, lineHeight: 21 }}>Every system card, weapon and armor, with the packs you have switched on. Filter, read and share them.</Text>
          <Text style={{ color: hover ? Rune.goldBright : Rune.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1.6, textTransform: 'uppercase', marginTop: 8 }}>Open the archive</Text>
        </View>
        <View style={{ flex: 1, height: 230, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 7 * 70 + 80, height: 190 }}>
            {fan.map((c, i) => {
              const o = i - 3;
              return (
                <View key={c.id} style={{ position: 'absolute', left: i * 70, top: Math.abs(o) * 5 - (hover ? 8 : 0), width: 124, height: 174, transform: [{ rotate: `${o * 4}deg` }], zIndex: 10 - Math.abs(o) }}>
                  <ArtImage source={c.thumb} fit="contain" />
                </View>
              );
            })}
          </View>
        </View>
      </ChamferBox>
    </Pressable>
  );
}
