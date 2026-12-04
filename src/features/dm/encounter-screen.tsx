/**
 * Encounter (v0.15.0; reworked v0.16.0/v0.17.0) — the DM's fight hub. Allies (present party members + NPCs)
 * and adversaries, each stat nudged by the global-direction heartbeat StatPulse (corner +/−). Adversaries
 * fall instead of delete; hold-to-multi-select drives bulk delete / convert / library / presence from a
 * BOTTOM bar (item 4). Spawning pulls from a full-screen Adversary Library overlay in adversary/ally mode
 * (items 10/11). Portraits open fullscreen (item 8). The options panel holds auto-log, sync + card archive.
 */
import { type Href, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import Animated, { Easing, LinearTransition } from 'react-native-reanimated';
import Svg, { Polyline } from 'react-native-svg';

import { AppScreen, SectionLabel } from '@/components/app-screen';
import { ChamferBox } from '@/components/chamfer-box';
import { LoadingScreen } from '@/components/loading-screen';
import { PopupDialog } from '@/components/popup-dialog';
import { RuneButton } from '@/components/rune-button';
import { showToast } from '@/components/toast';
import { DmGap, DmType, Body, Display, DmRune } from '@/constants/theme';
import { NumberKeypad } from '@/features/character-sheet/sheet/number-keypad';
import { addTemplate, loadAdversaries, removeTemplates, saveAdversaries, type SavedAdversary } from '@/lib/adversary-library';
import { type CharacterFile } from '@/lib/character-file';
import { listCharacters, saveCharacter } from '@/lib/character-store';
import { dmEffectsOf, setDmEffects, setPartyEffects } from '@/lib/dm-cards';
import { initialVitals, memberMaxes } from '@/lib/dm-vitals';
import { applyVitalDelta, isPresent, type Party, setVital, togglePresent, type VitalKey } from '@/lib/party';
import { getParty, saveParty } from '@/lib/party-store';
import { type CounterMove } from '@/lib/dm-counters';
import {
  bonusMaxes,
  grantMaxBonus,
  memberBonus,
  appendLog,
  canEditMembers,
  changeCombatant,
  cloneCombatant,
  type Combatant,
  type Ally,
  type CombatantStat,
  counterDelta,
  combatantDelta,
  combatantSet,
  completeEncounter,
  deleteLogEntries,
  editLogEntry,
  type Encounter,
  fell,
  formatStatLog,
  keepOnlyLogEntries,
  memberDelta,
  memberSet,
  memberVitals,
  moveLogEntry,
  newAdversary,
  newNpc,
  recover,
  restartEncounter,
  setActive,
  type Session,
} from '@/lib/session';
import { getEncounter, getSession, saveEncounter, saveSession } from '@/lib/session-store';
import { playSfx } from '@/lib/sfx';
import { isUiMuted, setUiMuted } from '@/lib/sfx-prefs';
import { AdversaryEditor } from './adversary-editor';
import { AdversaryImageViewer } from './adversary-detail';
import { AdversaryLibrary } from './adversary-library-screen';
import { applyOrder, nudge } from '@/lib/encounter-order';
import { CharacterCombatant, CombatantPanel } from './combatant-panel';
import { ReorderList } from './reorder-list';
import { DmModal, NameDialog, DmPress } from './dm-ui';
import { EncounterLog } from './encounter-log';
import { MemberPanel } from './member-panel';
import { StatRadialProvider } from './stat-radial';
import { useDmCharacterTools } from './dm-character-tools';
import { ArchiveIcon, PartySheetIcon } from './dm-icons';
import { DmDiceButton, DmDicePanel } from './dm-dice-panel';
import { useSelection } from './use-selection';
import { DmSide, useDeskApi, useDeskFollow, useDmDesk } from './desk/dm-desk';

const KEY_LABEL: Record<VitalKey, string> = { hp: 'HP', stress: 'Stress', hope: 'Hope', armor: 'Armor' };
type KeypadTarget = { kind: 'member'; charId: string; key: VitalKey } | { kind: 'char'; charId: string; key: VitalKey } | { kind: 'combatant'; id: string; stat: CombatantStat };
type LibraryMode = 'adversary' | 'ally';

function OptionRow({ label, hint, on, onToggle }: { label: string; hint: string; on: boolean; onToggle: () => void }) {
  return (
    <DmPress onPress={onToggle} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}>
      <ChamferBox chamfer={5} fill={on ? DmRune.accent : 'transparent'} stroke={DmRune.accentDim} strokeWidth={1.3} style={{ width: 46, height: 26, justifyContent: 'center', paddingHorizontal: 4 }}>
        <View style={{ width: 18, height: 18, backgroundColor: on ? DmRune.ink : DmRune.accentDim, alignSelf: on ? 'flex-end' : 'flex-start', transform: [{ rotate: '45deg' }] }} />
      </ChamferBox>
      <View style={{ flex: 1 }}>
        <Text style={{ color: DmRune.ivory, fontSize: DmType.title, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>{label}</Text>
        <Text style={{ color: DmRune.muted, fontSize: DmType.body, fontFamily: Body.regular, lineHeight: 15, marginTop: 2 }}>{hint}</Text>
      </View>
    </DmPress>
  );
}

/**
 * The bottom multi-select action bar (item 4: selection controls always live at the bottom).
 *
 * v0.36 (owner): the buttons were one wrapped run, so what you were doing, what you could do and the
 * two you must not hit by accident were all the same size in the same line and landed somewhere
 * different every time the count changed. It is two rows now with fixed jobs: the count and the way
 * OUT on top, where Cancel is always in the same corner; everything you can DO underneath, with the
 * destructive one last and red.
 */
function BottomBar({ label, onCancel, children }: { label: string; onCancel: () => void; children: React.ReactNode }) {
  return (
    <View style={{ position: 'absolute', left: 12, right: 12, bottom: 14, zIndex: 50 }}>
      <ChamferBox chamfer={10} fill="rgba(20,24,30,0.98)" stroke={DmRune.accent} strokeWidth={1.4} style={{ gap: 9, paddingHorizontal: 12, paddingVertical: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, color: DmRune.accent, fontSize: DmType.body, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</Text>
          <RuneButton label="Cancel" kind="ghost" height={30} dense dm onPress={onCancel} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{children}</View>
      </ChamferBox>
    </View>
  );
}

/** One height for every control in the encounter's top strip. */
const CTRL_H = 28;
/** The same reflow the combatant panels use, so the headers move with them rather than after. */
const ROW_SPRING = LinearTransition.duration(180).easing(Easing.out(Easing.cubic));

export function EncounterScreen({ encounterId, partyBeside }: { /** The DM screen's port says which; on its own route, the address does. */ encounterId?: string; /** The party's side lists the members, so this one lists what the encounter adds to them. */ partyBeside?: boolean }) {
  const router = useRouter();
  const desk = useDmDesk();
  const params = useLocalSearchParams<{ id: string }>();
  const id = encounterId ?? params.id;
  const [encounter, setEncounter] = useState<Encounter | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [party, setParty] = useState<Party | null>(null);
  const [files, setFiles] = useState<Record<string, CharacterFile>>({});
  // v0.35: the same per-character modifier + card panels the party sheet has. The hold on a member
  // here already starts ally multi-select, so this screen reaches them through the expanded entry.
  const tools = useDmCharacterTools(files, useCallback((next: CharacterFile) => setFiles((f) => ({ ...f, [next.id]: next })), []));
  const [library, setLibrary] = useState<SavedAdversary[]>([]);
  const [keypad, setKeypad] = useState<KeypadTarget | null>(null);
  /** Which side the DM is putting in order, if any (v0.42.0). */
  const [reordering, setReordering] = useState<'adversaries' | 'allies' | null>(null);
  // v0.23.0: setting a member above their maximum asks whether it is a bonus for this fight or a
  // real raise. Adversaries are encounter-local by definition, so there is nothing to ask them.
  const [overMax, setOverMax] = useState<{ charId: string; name: string; key: VitalKey; value: number; cap: number } | null>(null);
  const [editing, setEditing] = useState<Combatant | null>(null);
  const [viewImage, setViewImage] = useState<Combatant | null>(null);
  const [showLog, setShowLog] = useState<'read' | 'write' | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [libraryMode, setLibraryMode] = useState<LibraryMode | null>(null);
  const [addingNpc, setAddingNpc] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [confirmDeleteAdv, setConfirmDeleteAdv] = useState<Set<string> | null>(null);
  // v0.22.0: the ally bar's Delete used to fire immediately while the adversary bar's confirmed —
  // two buttons apart, same word, different stakes.
  const [confirmDeleteAlly, setConfirmDeleteAlly] = useState<Set<string> | null>(null);
  const [startConflict, setStartConflict] = useState(false);
  const [restartPrompt, setRestartPrompt] = useState(false);
  const [muted, setMuted] = useState(isUiMuted); // item 6: DM-side UI-sound mute
  // v0.40.0 (owner): the character sheet's dice tray, in the dark, over the encounter.
  const [diceOpen, setDiceOpen] = useState(false);

  const advSel = useSelection();
  const allySel = useSelection();
  // Only one list selects at a time (item 4): starting one clears the other.
  const startAdv = useCallback((cid: string) => { allySel.clear(); if (advSel.selecting) advSel.toggle(cid); else advSel.start(cid); }, [advSel, allySel]);
  const startAlly = useCallback((cid: string) => { advSel.clear(); if (allySel.selecting) allySel.toggle(cid); else allySel.start(cid); }, [advSel, allySel]);

  const encRef = useRef<Encounter | null>(null); encRef.current = encounter;
  const partyRef = useRef<Party | null>(null); partyRef.current = party;
  const encTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Reload EVERY time this screen is focused (v0.36.3, owner).
   *
   * Characterizing leaves this screen, writes the encounter and a new character, and comes back. Read
   * once at mount, this screen would still be holding the pre-characterize copy, and its next
   * debounced save would write that back over the truth: the characterized entry reverting to an
   * adversary "when I left and came back" was this, not the write failing.
   *
   * The pending save is flushed first, so returning cannot resurrect an edit made a moment before
   * leaving, and cannot race the read either.
   *
   * v0.39.0 (owner: "the adversary entry did not get replaced"): both halves of that were broken.
   *
   *  1. `commitEncounter`'s timeout never cleared its own handle, so after the DM had touched ANY
   *     stat once — starting the encounter counts — `encTimer.current` stayed truthy for the life of
   *     the screen. Every focus therefore "flushed a pending save" that had already fired minutes
   *     ago, writing the copy this screen was holding: the pre-characterize adversary, straight over
   *     the swap the creator had just made.
   *  2. The flush was not awaited, so even a real one raced the read that follows it.
   *
   * The timer nulls itself when it fires, the flush is awaited, and leaving the screen flushes
   * rather than abandoning the write. Intermittent because it was a race: it depended on whether the
   * stale write landed before or after the read, which is why forging a portraitless adversary from
   * the header looked fine and Skip and Forge with a portrait did not.
   */
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        if (encTimer.current) { clearTimeout(encTimer.current); encTimer.current = null; if (encRef.current) await saveEncounter(encRef.current); }
        const enc = await getEncounter(id);
        if (!enc || !live) { if (live) setEncounter(enc); return; }
        const [ses, all, lib] = await Promise.all([getSession(enc.sessionId), listCharacters(), loadAdversaries()]);
        const pty = ses ? await getParty(ses.partyId) : null;
        if (!live) return;
        setEncounter(enc); encRef.current = enc;
        setSession(ses); setParty(pty); setLibrary(lib);
        setFiles(Object.fromEntries(all.map((f) => [f.id, f])));
      })();
      // Leaving flushes what is pending rather than abandoning it, so nothing is left for a later
      // focus to write at the wrong moment.
      return () => {
        live = false;
        if (encTimer.current) { clearTimeout(encTimer.current); encTimer.current = null; if (encRef.current) void saveEncounter(encRef.current); }
        if (partyTimer.current) { clearTimeout(partyTimer.current); partyTimer.current = null; if (partyRef.current) void saveParty(partyRef.current); }
      };
    }, [id]),
  );
  useEffect(() => () => { if (encTimer.current) clearTimeout(encTimer.current); if (partyTimer.current) clearTimeout(partyTimer.current); }, []);

  // The handle is cleared BY the timeout as well as by the next commit: a fired timer is not pending,
  // and treating it as though it were is what wrote a stale encounter over a characterized one.
  const commitEncounter = useCallback((next: Encounter) => {
    setEncounter(next); encRef.current = next;
    if (encTimer.current) clearTimeout(encTimer.current);
    // On the desk the party's side draws a self-contained fight's numbers from what is saved.
    if (desk) { encTimer.current = null; void saveEncounter(next); return; }
    encTimer.current = setTimeout(() => { encTimer.current = null; void saveEncounter(next); }, 200);
  }, [desk]);
  const commitParty = useCallback((next: Party) => {
    setParty(next); partyRef.current = next;
    if (partyTimer.current) clearTimeout(partyTimer.current);
    if (desk) { partyTimer.current = null; void saveParty(next); return; }
    partyTimer.current = setTimeout(() => { partyTimer.current = null; void saveParty(next); }, 200);
  }, [desk]);
  useDeskFollow(
    () => Promise.all([partyRef.current ? getParty(partyRef.current.id) : null, listCharacters()]),
    ([p, all]) => {
      if (p) { setParty(p); partyRef.current = p; }
      setFiles(Object.fromEntries(all.map((f) => [f.id, f])));
    },
  );
  const commitLibrary = useCallback((next: SavedAdversary[]) => { setLibrary(next); void saveAdversaries(next); }, []);

  // --- combatant lookup across adversaries + NPC allies ---
  const findCombatant = useCallback((cid: string): { c: Combatant; side: 'Player' | 'Adversary' } | undefined => {
    const enc = encRef.current; if (!enc) return undefined;
    const adv = enc.adversaries.find((c) => c.id === cid);
    if (adv) return { c: adv, side: 'Adversary' };
    for (const a of enc.allies) if (a.kind === 'npc' && a.combatant.id === cid) return { c: a.combatant, side: 'Player' };
    return undefined;
  }, []);
  const updateCombatant = useCallback((cid: string, fn: (c: Combatant) => Combatant): Encounter | null => {
    const enc = encRef.current; if (!enc) return null;
    return changeCombatant(enc, cid, fn);
  }, []);

  const blockedVitals = useCallback(() => showToast('Start the encounter to change member vitals'), []);

  /**
   * CHARACTERIZE (v0.36, owner): send one stat block to the character creator.
   *
   * One at a time, on purpose. It is a creation flow, and there is no sensible reading of "make these
   * four adversaries into a character". The creator reads the stat block back out of the encounter
   * from these ids, so nothing large travels through the route.
   */
  const characterizable = useCallback((ids: Set<string>): boolean => {
    if (ids.size !== 1) return false;
    const found = findCombatant([...ids][0]);
    return !!found && !found.c.charId; // already a character: there is nothing left to characterize
  }, [findCombatant]);
  const characterize = useCallback((cid: string, side: 'adversary' | 'ally') => {
    playSfx('buttonTap');
    /**
     * NAVIGATE FIRST, tidy up after (v0.36.3, owner).
     *
     * Clearing the selection before the push re-laid the whole list out one frame before the screen
     * transitioned: checkboxes vanished, entries resized, the bottom bar disappeared, and all of it
     * was visible for exactly long enough to look broken. The push starts the transition, and the
     * selection is cleared behind it once the new screen is over the top.
     */
    router.push(`/create?encId=${id}&cid=${cid}&side=${side}` as Href);
    setTimeout(() => { advSel.clear(); allySel.clear(); }, 420);
  }, [router, id, advSel, allySel]);

  /** Vitals for a characterized entry. They are not in the party, so the encounter holds them. */
  const charVitalsOf = useCallback((charId: string) => encRef.current?.charVitals?.[charId], []);
  /**
   * Which side a characterized entry is fighting on (v0.39.0, owner: "characterized adversaries and
   * allies do not get their stats auto-logged").
   *
   * They are a character AND a combatant, which is why they slipped through: the member path logs and
   * the combatant path logs, and the one entry that is neither had no path of its own. The side comes
   * from the list the entry actually sits in, so a characterized villain reads as an adversary in the
   * log rather than as a player.
   */
  const charSide = useCallback((charId: string): 'Player' | 'Adversary' => {
    const enc = encRef.current;
    return enc?.adversaries.some((c) => c.charId === charId) ? 'Adversary' : 'Player';
  }, []);
  const onCharApply = useCallback((charId: string, key: VitalKey, delta: number) => {
    const enc = encRef.current, f = files[charId];
    if (!enc || !f) return;
    const cur = enc.charVitals?.[charId] ?? initialVitals(f);
    const after = applyVitalDelta(cur, key, delta, memberMaxes(f));
    const next = { ...enc, charVitals: { ...(enc.charVitals ?? {}), [charId]: after } };
    commitEncounter(enc.options.autoLog && cur[key] !== after[key] ? appendLog(next, 'stat', formatStatLog(charSide(charId), f.name, key, cur[key], after[key])) : next);
  }, [files, commitEncounter, charSide]);

  // --- radial apply (one discrete change → one log entry, item 2) ---
  const onMemberApply = useCallback((charId: string, key: VitalKey, delta: number) => {
    const enc = encRef.current, pty = partyRef.current, f = files[charId];
    if (!enc || !pty || !f) return;
    const from = memberVitals(enc, pty, charId)?.[key] ?? 0;
    const r = memberDelta(enc, pty, charId, key, delta, bonusMaxes(memberMaxes(f), memberBonus(enc, pty, charId)));
    const to = memberVitals(r.encounter, r.party, charId)?.[key] ?? from;
    commitParty(r.party);
    commitEncounter(r.encounter.options.autoLog && from !== to ? appendLog(r.encounter, 'stat', formatStatLog('Player', f.name, key, from, to)) : r.encounter);
  }, [files, commitParty, commitEncounter]);
  const onCombatantApply = useCallback((cid: string, stat: CombatantStat, delta: number) => {
    const r = findCombatant(cid); if (!r) return;
    const from = (stat === 'hp' ? r.c.hp : r.c.stress) ?? 0;
    const after = combatantDelta(r.c, stat, delta);
    const to = (stat === 'hp' ? after.hp : after.stress) ?? from;
    const next = updateCombatant(cid, () => after);
    if (next) commitEncounter(next.options.autoLog && from !== to ? appendLog(next, 'stat', formatStatLog(r.side, r.c.name, stat, from, to)) : next);
  }, [findCombatant, updateCombatant, commitEncounter]);

  /**
   * Moving a counter (v0.41.3, owner).
   *
   * It goes through the same one commit path every other change does, so a counter survives leaving
   * the screen exactly as hit points do. It is deliberately NOT auto-logged: a countdown ticking once
   * a round would bury the log in a fight, and the number is on screen the whole time anyway.
   */
  const onCombatantCounter = useCallback((cid: string, counterId: string, delta: CounterMove) => {
    const next = updateCombatant(cid, (c) => counterDelta(c, counterId, delta));
    if (next) commitEncounter(next);
  }, [updateCombatant, commitEncounter]);

  // --- keypad set (one log entry) ---
  const onKeypadSubmit = useCallback((n: number) => {
    const enc = encRef.current, pty = partyRef.current; if (!enc || !pty || !keypad) return;
    if (keypad.kind === 'char') {
      // A characterized entry is not in the party, so its vitals are set on the encounter.
      const cf = files[keypad.charId]; if (!cf) { setKeypad(null); return; }
      const cur = enc.charVitals?.[keypad.charId] ?? initialVitals(cf);
      const after = setVital(cur, keypad.key, n, memberMaxes(cf));
      const next = { ...enc, charVitals: { ...(enc.charVitals ?? {}), [keypad.charId]: after } };
      commitEncounter(enc.options.autoLog && cur[keypad.key] !== after[keypad.key] ? appendLog(next, 'stat', formatStatLog(charSide(keypad.charId), cf.name, keypad.key, cur[keypad.key], after[keypad.key])) : next);
      setKeypad(null);
      return;
    }
    if (keypad.kind === 'member') {
      const f = files[keypad.charId]; if (!f) { setKeypad(null); return; }
      const from = memberVitals(enc, pty, keypad.charId)?.[keypad.key] ?? 0;
      const maxes = bonusMaxes(memberMaxes(f), memberBonus(enc, pty, keypad.charId));
      const cap = keypad.key === 'hp' ? maxes.maxHp : keypad.key === 'stress' ? maxes.stressMax : keypad.key === 'hope' ? maxes.hopeMax : maxes.armorMax;
      if (n > cap) { setOverMax({ charId: keypad.charId, name: f.name, key: keypad.key, value: n, cap }); setKeypad(null); return; }
      const r = memberSet(enc, pty, keypad.charId, keypad.key, n, maxes);
      commitParty(r.party);
      let e2 = r.encounter;
      const to = memberVitals(e2, r.party, keypad.charId)?.[keypad.key] ?? n;
      if (e2.options.autoLog && from !== to) e2 = appendLog(e2, 'stat', formatStatLog('Player', f.name, keypad.key, from, to));
      commitEncounter(e2);
    } else {
      const r = findCombatant(keypad.id);
      const next = updateCombatant(keypad.id, (c) => combatantSet(c, keypad.stat, n));
      if (next && r) {
        const from = (keypad.stat === 'hp' ? r.c.hp : r.c.stress) ?? 0;
        const to = keypad.stat === 'hp' ? Math.min(n, r.c.maxHp ?? n) : Math.min(n, r.c.maxStress ?? n);
        commitEncounter(next.options.autoLog && from !== to ? appendLog(next, 'stat', formatStatLog(r.side, r.c.name, keypad.stat, from, to)) : next);
      }
    }
    setKeypad(null);
  }, [keypad, files, findCombatant, updateCombatant, commitParty, commitEncounter, charSide]);

  /**
   * Grant the overflow, then set the value now that it fits.
   *
   * v0.36.3 (owner): "Raise their maximum" writes a real MODIFIER on the character, not a number
   * tucked into the party. It shows in the Modifiers panel with everything else, it travels with an
   * export, history rewinds it, and the player can see where their extra hit points came from, which
   * a hidden party-side bonus could never do. "Just this encounter" stays encounter-scoped, because
   * that one is meant to evaporate with the fight.
   *
   * Hope is not offered: six is six for everyone and only a scar moves it (see `toSheetCharacter`).
   */
  const applyOverMax = useCallback((scope: 'encounter' | 'party') => {
    const enc = encRef.current, pty = partyRef.current; if (!enc || !pty || !overMax) return;
    const f = files[overMax.charId];
    if (scope === 'party' && f) {
      const target = overMax.key === 'hp' ? 'maxHp' : overMax.key === 'stress' ? 'stressMax' : 'armorScore';
      const next = setDmEffects(f, [
        ...dmEffectsOf(f),
        { target, delta: overMax.value - overMax.cap, note: `Raised by the DM on ${new Date().toLocaleDateString()}` },
      ]);
      setFiles((cur) => ({ ...cur, [f.id]: next }));
      void saveCharacter(next);
      const maxes = bonusMaxes(memberMaxes(next), memberBonus(enc, pty, overMax.charId));
      const from = memberVitals(enc, pty, overMax.charId)?.[overMax.key] ?? 0;
      const r = memberSet(enc, pty, overMax.charId, overMax.key, overMax.value, maxes);
      commitParty(r.party);
      commitEncounter(r.encounter.options.autoLog ? appendLog(r.encounter, 'stat', formatStatLog('Player', f.name, overMax.key, from, overMax.value)) : r.encounter);
      setOverMax(null);
      return;
    }
    const g = grantMaxBonus(enc, pty, overMax.charId, overMax.key, overMax.value - overMax.cap, scope);
    commitParty(g.party);
    const maxes = bonusMaxes(memberMaxes(f), memberBonus(g.encounter, g.party, overMax.charId));
    const from = memberVitals(g.encounter, g.party, overMax.charId)?.[overMax.key] ?? 0;
    const r = memberSet(g.encounter, g.party, overMax.charId, overMax.key, overMax.value, maxes);
    commitParty(r.party);
    let e2 = r.encounter;
    if (e2.options.autoLog) e2 = appendLog(e2, 'stat', formatStatLog('Player', f?.name ?? 'Player', overMax.key, from, overMax.value));
    commitEncounter(e2);
    setOverMax(null);
  }, [overMax, files, commitParty, commitEncounter]);

  // --- structure edits ---
  const addAdversary = useCallback(() => { const enc = encRef.current; if (!enc) return; playSfx('buttonTap'); commitEncounter({ ...enc, adversaries: [...enc.adversaries, newAdversary(enc.adversaries.length)] }); }, [commitEncounter]);
  const addNpcAlly = useCallback((name: string) => { const enc = encRef.current; if (!enc) return; setAddingNpc(false); commitEncounter({ ...enc, allies: [...enc.allies, { kind: 'npc', combatant: newNpc(name) }] }); }, [commitEncounter]);
  const fellCombatant = useCallback((cid: string) => { const next = updateCombatant(cid, (c) => fell(c)); if (next) commitEncounter(next); }, [updateCombatant, commitEncounter]);
  const recoverCombatant = useCallback((cid: string) => { const next = updateCombatant(cid, (c) => recover(c)); if (next) commitEncounter(next); }, [updateCombatant, commitEncounter]);
  const deleteCombatants = useCallback((ids: Set<string>) => {
    const enc = encRef.current; if (!enc) return;
    commitEncounter({ ...enc, adversaries: enc.adversaries.filter((c) => !ids.has(c.id)), allies: enc.allies.filter((a) => a.kind !== 'npc' || !ids.has(a.combatant.id)) });
  }, [commitEncounter]);
  const saveConfig = useCallback((c: Combatant) => { setEditing(null); const next = updateCombatant(c.id, () => c); if (next) commitEncounter(next); }, [updateCombatant, commitEncounter]);

  // --- ally <-> adversary conversion (PRD #17) ---
  const convertToAdversaries = useCallback((ids: Set<string>) => {
    const enc = encRef.current; if (!enc) return;
    const hasMember = enc.allies.some((a) => a.kind === 'member' && ids.has(a.charId));
    const moving = enc.allies.filter((a): a is { kind: 'npc'; combatant: Combatant } => a.kind === 'npc' && ids.has(a.combatant.id)).map((a) => a.combatant);
    if (hasMember) showToast('Players can’t become adversaries', 'error');
    if (moving.length === 0) return;
    commitEncounter({ ...enc, allies: enc.allies.filter((a) => a.kind !== 'npc' || !ids.has(a.combatant.id)), adversaries: [...enc.adversaries, ...moving] });
  }, [commitEncounter]);
  const convertToAllies = useCallback((ids: Set<string>) => {
    const enc = encRef.current; if (!enc) return;
    const moving = enc.adversaries.filter((c) => ids.has(c.id));
    if (moving.length === 0) return;
    commitEncounter({ ...enc, adversaries: enc.adversaries.filter((c) => !ids.has(c.id)), allies: [...enc.allies, ...moving.map((c) => ({ kind: 'npc' as const, combatant: c }))] });
  }, [commitEncounter]);

  // --- ally presence + deletion (PRD #15) ---
  const flipPresence = useCallback((ids: Set<string>) => {
    const enc = encRef.current, pty = partyRef.current; if (!enc || !pty) return;
    const members = enc.allies.filter((a) => a.kind === 'member' && ids.has(a.charId)) as { kind: 'member'; charId: string }[];
    if (members.length === 0) { showToast('Select players to change presence', 'error'); return; }
    let next = pty;
    for (const m of members) next = togglePresent(next, m.charId);
    commitParty(next);
  }, [commitParty]);
  const deleteNpcAllies = useCallback((ids: Set<string>) => {
    const enc = encRef.current; if (!enc) return;
    const hasMember = enc.allies.some((a) => a.kind === 'member' && ids.has(a.charId));
    if (hasMember) showToast('Players can’t be deleted', 'error');
    commitEncounter({ ...enc, allies: enc.allies.filter((a) => a.kind !== 'npc' || !ids.has(a.combatant.id)) });
  }, [commitEncounter]);

  // --- library (PRD #10, item 11) ---
  const saveToLibrary = useCallback((cid: string) => { const r = findCombatant(cid); if (r) { commitLibrary(addTemplate(library, r.c)); showToast('Saved to adversary library', 'success'); } }, [findCombatant, library, commitLibrary]);
  const spawnMany = useCallback((c: Combatant, count: number, as: LibraryMode) => {
    const enc = encRef.current; if (!enc) return;
    const copies = Array.from({ length: count }, () => cloneCombatant(c));
    if (as === 'ally') commitEncounter({ ...enc, allies: [...enc.allies, ...copies.map((cb) => ({ kind: 'npc' as const, combatant: cb }))] });
    else commitEncounter({ ...enc, adversaries: [...enc.adversaries, ...copies] });
  }, [commitEncounter]);

  // --- options + lifecycle ---
  const toggleAutoLog = useCallback(() => { const enc = encRef.current; if (enc) commitEncounter({ ...enc, options: { ...enc.options, autoLog: !enc.options.autoLog } }); }, [commitEncounter]);
  const toggleSync = useCallback(() => {
    const enc = encRef.current, pty = partyRef.current; if (!enc || !pty) return;
    if (enc.options.globalSync) commitEncounter({ ...enc, options: { ...enc.options, globalSync: false }, localVitals: { ...pty.global } });
    else { const { localVitals, ...rest } = enc; void localVitals; commitEncounter({ ...(rest as Encounter), options: { ...enc.options, globalSync: true } }); }
  }, [commitEncounter]);

  const doStart = useCallback(async () => {
    const enc = encRef.current, ses = session; if (!enc || !ses) return;
    playSfx('buttonTap');
    if (ses.activeEncounterId && ses.activeEncounterId !== enc.id) {
      const prev = await getEncounter(ses.activeEncounterId);
      const pty = partyRef.current;
      if (prev && pty) {
        const noted = appendLog(prev, 'note', `**Finished**, ${enc.name} was started.`);
        const done = completeEncounter(ses, noted, pty);
        await saveEncounter(done.encounter);
      }
    }
    const r = setActive(ses, enc);
    setSession(r.session); void saveSession(r.session);
    commitEncounter(r.encounter);
  }, [session, commitEncounter]);
  const onStart = useCallback(() => {
    const ses = session, enc = encRef.current; if (!ses || !enc) return;
    if (ses.activeEncounterId && ses.activeEncounterId !== enc.id) setStartConflict(true);
    else void doStart();
  }, [session, doStart]);

  const complete = useCallback(() => {
    const enc = encRef.current, pty = partyRef.current, ses = session; if (!enc || !pty || !ses) return;
    setConfirmComplete(false); playSfx('buttonTap');
    // v0.35.1: freeze each member's own modifiers with the fight, alongside the party's.
    const memberEffects = Object.fromEntries(pty.memberIds.filter((id) => files[id]).map((id) => [id, dmEffectsOf(files[id])]));
    const r = completeEncounter(ses, enc, pty, memberEffects);
    setSession(r.session); void saveSession(r.session);
    commitEncounter(r.encounter);
  }, [session, commitEncounter, files]);
  const doRestart = useCallback((source: 'party' | 'encounter') => {
    const enc = encRef.current, pty = partyRef.current, ses = session; if (!enc || !pty || !ses) return;
    setRestartPrompt(false); playSfx('buttonTap');
    const r = restartEncounter(ses, enc, pty, source);
    setSession(r.session); void saveSession(r.session);
    // Rolling back to the snapshot puts each member back under the modifiers they fought it under.
    if (r.restoreEffects) {
      // Both loops write the same files, so the second starts from what the first made.
      const restored = { ...files };
      for (const [id, effects] of Object.entries(r.restoreEffects.members)) {
        const f = files[id];
        if (!f) continue;
        const next = setDmEffects(f, effects);
        restored[id] = next;
        setFiles((cur) => ({ ...cur, [id]: next }));
        void saveCharacter(next);
      }
      for (const id of r.party.memberIds) {
        const f = restored[id];
        if (!f) continue;
        const next = setPartyEffects(f, r.party.id, r.party.name, r.restoreEffects.party);
        setFiles((cur) => ({ ...cur, [id]: next }));
        void saveCharacter(next);
      }
    }
    commitParty(r.party); commitEncounter(r.encounter);
  }, [session, commitParty, commitEncounter, files]);

  /** To the party sheet: in the port on the DM screen, a screen of its own anywhere else. */
  const openParty = () => {
    const p = partyRef.current;
    if (desk) desk.open('party');
    else if (p) router.push(`/party-overview?partyId=${p.id}` as Href);
  };
  useDeskApi('encounter', encounter && session && party ? {
    id: encounter.id,
    start: onStart,
    finish: () => setConfirmComplete(true),
    restart: () => setRestartPrompt(true),
    options: () => setShowOptions(true),
    log: (write) => setShowLog(write ? 'write' : 'read'),
    toggleAutoLog,
    toggleSync,
    addAdversary,
    addNpc: () => setAddingNpc(true),
    library: (side) => setLibraryMode(side),
    reorder: (side) => {
      const list = side === 'ally' ? 'allies' : 'adversaries';
      advSel.clear(); allySel.clear();
      setReordering((r) => (r === list ? null : list));
    },
    spawn: (tid, as) => { const t = library.find((x) => x.id === tid); if (t) spawnMany(t, 1, as); },
    edit: (cid) => { const r = findCombatant(cid); if (r) setEditing(r.c); },
    apply: (fn) => {
      const now = encRef.current;
      if (!now) return;
      const next = fn(now);
      if (next === now) return;
      commitEncounter(next);
      if (encTimer.current) { clearTimeout(encTimer.current); encTimer.current = null; }
      void saveEncounter(next);
    },
    change: (cid, fn) => {
      const next = updateCombatant(cid, fn);
      if (!next) return;
      commitEncounter(next);
      if (encTimer.current) { clearTimeout(encTimer.current); encTimer.current = null; }
      void saveEncounter(next);
    },
    image: (cid) => { const r = findCombatant(cid); if (r) setViewImage(r.c); },
    fell: fellCombatant,
    recover: recoverCombatant,
    remove: (cid, from) => (from === 'ally' ? setConfirmDeleteAlly : setConfirmDeleteAdv)(new Set([cid])),
    saveTemplate: saveToLibrary,
    convert: (cid, from) => (from === 'ally' ? convertToAdversaries : convertToAllies)(new Set([cid])),
    characterize,
    presence: (charId) => flipPresence(new Set([charId])),
    modifiers: (charId) => tools.openModifiers(charId, true),
    cards: tools.openCards,
    setStat: (cid, stat) => setKeypad({ kind: 'combatant', id: cid, stat }),
    moveVital: onMemberApply,
    setVital: (charId, key, member) => {
      if (!member) setKeypad({ kind: 'char', charId, key });
      else if (canEditMembers(encounter)) setKeypad({ kind: 'member', charId, key });
      else blockedVitals();
    },
  } : null);

  if (!encounter) return <LoadingScreen dm label="Setting the scene" />;
  const enc = encounter;
  const editableMembers = canEditMembers(enc);
  /**
   * REORDERING (v0.42.0, owner).
   *
   * A MODE, not a drag. This screen's rows already own a tap (expand), a hold (multi-select) and, on
   * a counter, a press, and this project has lost four gestures to a fifth one being added to a
   * control that was already busy. Reorder turns the list into a plain list of handles for as long as
   * the DM is reordering, so nothing has to negotiate with anything and it behaves identically on a
   * phone and in a browser.
   *
   * Allies are ordered as ONE list even though they are drawn as two kinds, because the DM is putting
   * a fight in order and does not think of "the party members" and "the NPCs" as separate queues.
   */
  const allyKey = (a: Ally) => (a.kind === 'member' ? a.charId : a.combatant.id);
  const orderedAllies = applyOrder(enc.allies.map((x) => ({ id: allyKey(x), a: x })), enc.order?.allies);
  const orderedAdversaries = applyOrder(enc.adversaries, enc.order?.adversaries);
  const setOrder = (side: 'adversaries' | 'allies', next: string[]) => {
    const cur = encRef.current;
    if (cur) commitEncounter({ ...cur, order: { ...cur.order, [side]: next } });
  };

  const memberAllies = enc.allies.filter((a): a is { kind: 'member'; charId: string } => a.kind === 'member' && !!files[a.charId]);
  // v0.36 (owner): presence is a PLAYER CHARACTER's property, so the control only appears when
  // every selected entry is one. An NPC or an adversary has no presence to toggle.
  const allyMembersOnly = allySel.ids.size > 0 && [...allySel.ids].every((cid) => enc.allies.some((a) => a.kind === 'member' && a.charId === cid));
  const npcAllies = enc.allies.filter((a): a is { kind: 'npc'; combatant: Combatant } => a.kind === 'npc');
  void memberAllies; void npcAllies;

  /**
   * The value the keypad OPENS on (v0.36.2, owner).
   *
   * On native the keypad is now the only way to change a stat, so its plus and minus have to step
   * from where the stat actually is. Opening empty made them "0 plus one" rather than "eight less
   * one", which is not a quick adjustment at all.
   */
  const keypadInitial = (() => {
    if (!keypad) return undefined;
    if (keypad.kind === 'char') return (enc.charVitals?.[keypad.charId] ?? (files[keypad.charId] ? initialVitals(files[keypad.charId]) : undefined))?.[keypad.key];
    if (keypad.kind === 'member') { const pt = partyRef.current; return pt ? memberVitals(enc, pt, keypad.charId)?.[keypad.key] : undefined; }
    const r = findCombatant(keypad.id);
    return keypad.stat === 'hp' ? r?.c.hp : r?.c.stress;
  })();

  const keypadMax = (() => {
    if (!keypad) return 0;
    if (keypad.kind === 'char') { const f = files[keypad.charId]; if (!f) return 0; const m = memberMaxes(f); return keypad.key === 'hp' ? m.maxHp : keypad.key === 'stress' ? m.stressMax : keypad.key === 'hope' ? m.hopeMax : m.armorMax; }
    if (keypad.kind === 'member') { const f = files[keypad.charId]; const e = encRef.current, pt = partyRef.current; if (!f || !e || !pt) return 0; const m = bonusMaxes(memberMaxes(f), memberBonus(e, pt, keypad.charId)); return keypad.key === 'hp' ? m.maxHp : keypad.key === 'stress' ? m.stressMax : keypad.key === 'hope' ? m.hopeMax : m.armorMax; }
    const r = findCombatant(keypad.id); return (keypad.stat === 'hp' ? r?.c.maxHp : r?.c.maxStress) ?? 0;
  })();
  const statusColor = enc.status === 'active' ? DmRune.accent : enc.status === 'completed' ? DmRune.muted : DmRune.accentDim;
  /**
   * A PREPARED encounter says that it is waiting (v0.36, owner; v0.50.10, owner: "they were faded out, but I still could
   * modify their health"). It used to fade everything that was not Start, which read as locked while every control still
   * worked. Now nothing fades: a banner at the top says it has not started, what setting it up means, and holds the one
   * Start button.
   */
  const notStarted = enc.status === 'prepared';
  const startBanner = notStarted ? (
    <ChamferBox chamfer={8} fill="rgba(218,162,73,0.08)" stroke={DmRune.accentDim} strokeWidth={1.2} style={{ padding: 12, gap: 8, marginBottom: 4 }}>
      <Text style={{ color: DmRune.ivory, fontSize: DmType.body + 1, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>Not started yet</Text>
      <Text style={{ color: DmRune.muted, fontSize: DmType.body, fontFamily: Body.regular, lineHeight: DmType.body * 1.45 }}>
        Set it up now: add adversaries and set their HP and Stress. Start it when the fight begins. From then on it also tracks the party&apos;s Hit Points, Stress, Hope and Armor.
      </Text>
      <RuneButton label="Start encounter" kind="primary" height={34} dense dm onPress={onStart} />
    </ChamferBox>
  ) : null;

  const alliesList = (
    <>
      <Animated.View layout={ROW_SPRING} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: partyBeside ? DmGap.section : 0 }}>
        <View><SectionLabel dm>Allies</SectionLabel></View>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          {(desk ? reordering === 'allies' : enc.allies.length > 1) ? <RuneButton label={reordering === 'allies' ? 'Done' : 'Reorder'} kind="ghost" height={28} dense dm onPress={() => { playSfx('buttonTap'); allySel.clear(); setReordering((r) => (r === 'allies' ? null : 'allies')); }} /> : null}
          {!desk && reordering !== 'allies' ? <RuneButton label="Library" kind="ghost" height={28} dense dm onPress={() => setLibraryMode('ally')} /> : null}
          {!desk && reordering !== 'allies' ? <RuneButton label="+ NPC" kind="secondary" height={28} dense dm onPress={() => setAddingNpc(true)} /> : null}
        </View>
      </Animated.View>
      {!partyBeside && memberAllies.length === 0 && npcAllies.length === 0 ? (
        <Text style={{ color: DmRune.muted, fontSize: DmType.body, fontFamily: Body.regular, fontStyle: 'italic' }}>
          No allies yet. Present party members appear here automatically; add an NPC to fight alongside them.
        </Text>
      ) : null}
      {reordering === 'allies' ? (
        <ReorderList
          rows={orderedAllies.map((x) => ({ id: x.id, name: x.a.kind === 'member' ? files[x.a.charId]?.name ?? 'Ally' : x.a.combatant.name }))}
          onMove={(id, delta) => setOrder('allies', nudge(orderedAllies.map((x) => x.id), id, delta))}
        />
      ) : null}
      {reordering === 'allies' || partyBeside ? null : memberAllies.map((a) => (
        <MemberPanel
          key={a.charId}
          file={files[a.charId]}
          vitals={(partyRef.current && memberVitals(enc, partyRef.current, a.charId)) || { hp: 0, stress: 0, hope: 0, armor: 0 }}
          maxes={partyRef.current && files[a.charId] ? bonusMaxes(memberMaxes(files[a.charId]), memberBonus(enc, partyRef.current, a.charId)) : undefined}
         
          editable={editableMembers && !!partyRef.current}
          absent={!!partyRef.current && !isPresent(partyRef.current, a.charId)}
          selected={allySel.ids.has(a.charId)}
          onApply={(key, delta) => onMemberApply(a.charId, key, delta)}
          onRequestSet={(key) => (editableMembers ? setKeypad({ kind: 'member', charId: a.charId, key }) : blockedVitals())}
          onBlocked={blockedVitals}
          onLongPress={() => startAlly(a.charId)}
          onModifiers={(edit) => tools.openModifiers(a.charId, edit)}
          onCards={() => tools.openCards(a.charId)}
        />
      ))}
      {reordering === 'allies' ? null : npcAllies.map((a) =>
        // v0.36: a characterized ally is a CHARACTER, drawn the way a party member is, with the
        // DM's modifier and card tools on it. Its vitals live on the encounter, not the party.
        a.combatant.charId && files[a.combatant.charId] ? (
          <CharacterCombatant
            key={a.combatant.id}
            file={files[a.combatant.charId]}
            vitals={charVitalsOf(a.combatant.charId) ?? initialVitals(files[a.combatant.charId])}
           
            selected={allySel.ids.has(a.combatant.id)}
            onApply={(k, d) => onCharApply(a.combatant.charId!, k, d)}
            onRequestSet={(k) => setKeypad({ kind: 'char', charId: a.combatant.charId!, key: k })}
            onLongPress={() => startAlly(a.combatant.id)}
            onModifiers={(edit) => tools.openModifiers(a.combatant.charId!, edit)}
            onCards={() => tools.openCards(a.combatant.charId!)}
          />
        ) : (
        <CombatantPanel key={a.combatant.id} combatant={a.combatant} friendly selecting={allySel.selecting} selected={allySel.ids.has(a.combatant.id)}
          onApply={(s, delta) => onCombatantApply(a.combatant.id, s, delta)} onRequestSet={(s) => setKeypad({ kind: 'combatant', id: a.combatant.id, stat: s })}
          onCounter={(counterId, d) => onCombatantCounter(a.combatant.id, counterId, d)}
          onEdit={() => setEditing(a.combatant)} onFell={() => fellCombatant(a.combatant.id)} onRecover={() => recoverCombatant(a.combatant.id)} onDelete={() => deleteCombatants(new Set([a.combatant.id]))}
          onLongPress={() => startAlly(a.combatant.id)} onToggleSelect={() => allySel.toggle(a.combatant.id)} onOpenImage={() => setViewImage(a.combatant)} />
        ),
      )}
    </>
  );

  return (
    <StatRadialProvider>
    <AppScreen
      title={enc.name}
      bare={!!desk}
      dm
      onBack={() => (desk ? desk.open('session') : router.back())}
      headerRight={desk ? undefined :
        <DmPress onPress={() => setShowOptions(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Encounter options">
          <Svg width={20} height={20} viewBox="0 0 20 20"><Polyline points="3,6 17,6" stroke={DmRune.accent} strokeWidth={2} strokeLinecap="round" /><Polyline points="3,10 17,10" stroke={DmRune.accent} strokeWidth={2} strokeLinecap="round" /><Polyline points="3,14 17,14" stroke={DmRune.accent} strokeWidth={2} strokeLinecap="round" /></Svg>
        </DmPress>
      }>
      <View style={{ flex: 1 }}>
        {/* v0.23.0: status on its own line, then ONE row of controls all at the same 28dp height
            and on the same baseline. The lifecycle button was 40dp next to a 28dp Log and a 30dp
            archive tile, so three controls that belong together sat at three different heights. */}
        {/* On the DM screen the status and Start are in its title, and the rest are dice. */}
        {desk ? null : <View style={{ gap: 8, marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor }} />
            <Text style={{ color: statusColor, fontSize: DmType.body, fontFamily: Body.bold, letterSpacing: 1.4, textTransform: 'uppercase' }}>{enc.status === 'completed' ? 'Finished' : enc.status}</Text>
            {!enc.options.globalSync ? <Text style={{ color: DmRune.muted, fontSize: DmType.micro, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>· Self-contained</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <DmPress onPress={() => setShowLog('read')} hitSlop={6} accessibilityRole="button" accessibilityLabel="Open log">
              <ChamferBox chamfer={5} fill="transparent" stroke={DmRune.line} strokeWidth={1.1} style={{ paddingHorizontal: 11, height: CTRL_H, justifyContent: 'center' }}>
                <Text style={{ color: DmRune.accent, fontSize: DmType.micro, fontFamily: Body.bold, letterSpacing: 1, textTransform: 'uppercase' }}>Log · {enc.log.length}</Text>
              </ChamferBox>
            </DmPress>
            <View style={{ flex: 1 }}>
              {enc.status === 'active' ? <RuneButton label="Finish Encounter" kind="secondary" height={CTRL_H} dense dm onPress={() => setConfirmComplete(true)} /> : null}
              {enc.status === 'completed' ? <RuneButton label="Restart" kind="secondary" height={CTRL_H} dense dm onPress={() => setRestartPrompt(true)} /> : null}
            </View>
            {/* v0.40.0 (owner): the dice tray, between Finish Encounter and the archive. */}
            <DmDiceButton height={CTRL_H} onPress={() => setDiceOpen(true)} />
            {/* v0.35.1 (owner): an OPEN BOOK for the archive, and the party sheet beside it. */}
            <DmPress onPress={() => { playSfx('buttonTap'); router.push('/gallery' as Href); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open card archive">
              <ChamferBox chamfer={5} fill="transparent" stroke={DmRune.line} strokeWidth={1.1} style={{ width: CTRL_H, height: CTRL_H, alignItems: 'center', justifyContent: 'center' }}>
                <ArchiveIcon size={16} />
              </ChamferBox>
            </DmPress>
            {partyRef.current ? (
              <DmPress onPress={() => { playSfx('buttonTap'); openParty(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Open the party sheet">
                <ChamferBox chamfer={5} fill="transparent" stroke={DmRune.line} strokeWidth={1.1} style={{ width: CTRL_H, height: CTRL_H, alignItems: 'center', justifyContent: 'center' }}>
                  <PartySheetIcon size={16} />
                </ChamferBox>
              </DmPress>
            ) : null}
          </View>
        </View>}

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: allySel.selecting || advSel.selecting ? 150 : 90, gap: 8 }}>
          {startBanner}
          {partyBeside ? null : alliesList}

          {/* v0.36.3 (owner): the section header reflows WITH the list. Everything else animated when a
              combatant expanded and this row teleported, which is what made the expand feel broken. */}
          <Animated.View layout={ROW_SPRING} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: partyBeside ? 0 : DmGap.section }}>
            <View><SectionLabel dm>Adversaries</SectionLabel></View>
            <View style={{ flexDirection: 'row', flexShrink: 1, flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
              {(desk ? reordering === 'adversaries' : enc.adversaries.length > 1) ? <RuneButton label={reordering === 'adversaries' ? 'Done' : 'Reorder'} kind="ghost" height={28} dense dm onPress={() => { playSfx('buttonTap'); advSel.clear(); setReordering((r) => (r === 'adversaries' ? null : 'adversaries')); }} /> : null}
              {!desk && reordering !== 'adversaries' ? <RuneButton label="Library" kind="ghost" height={28} dense dm onPress={() => setLibraryMode('adversary')} /> : null}
              {!desk && reordering !== 'adversaries' ? <RuneButton label="+ Add" accessibilityLabel="Add an adversary" kind="secondary" height={28} dense dm onPress={addAdversary} /> : null}
            </View>
          </Animated.View>
          {enc.adversaries.length === 0 ? <Text style={{ color: DmRune.muted, fontSize: DmType.body, fontFamily: Body.regular, fontStyle: 'italic' }}>{desk ? 'None yet. The Foes die adds one, or spawns a whole group from the library.' : 'None yet, add one, or spawn a whole group from the library.'}</Text> : null}
          {reordering === 'adversaries' ? (
            <ReorderList
              rows={orderedAdversaries.map((c) => ({ id: c.id, name: c.name }))}
              onMove={(id, delta) => setOrder('adversaries', nudge(orderedAdversaries.map((c) => c.id), id, delta))}
            />
          ) : null}
          {reordering === 'adversaries' ? null : orderedAdversaries.map((c) =>
            // A characterized ADVERSARY stays an adversary. It is a character now, and it is still
            // fighting the party, which is why it does not move to the ally list.
            c.charId && files[c.charId] ? (
              <CharacterCombatant
                key={c.id}
                file={files[c.charId]}
                vitals={charVitalsOf(c.charId) ?? initialVitals(files[c.charId])}
               
                foe
                selected={advSel.ids.has(c.id)}
                onApply={(k, d) => onCharApply(c.charId!, k, d)}
                onRequestSet={(k) => setKeypad({ kind: 'char', charId: c.charId!, key: k })}
                onLongPress={() => startAdv(c.id)}
                onModifiers={(edit) => tools.openModifiers(c.charId!, edit)}
                onCards={() => tools.openCards(c.charId!)}
              />
            ) : (
            <CombatantPanel key={c.id} combatant={c} selecting={advSel.selecting} selected={advSel.ids.has(c.id)}
              onApply={(s, delta) => onCombatantApply(c.id, s, delta)} onRequestSet={(s) => setKeypad({ kind: 'combatant', id: c.id, stat: s })}
              onCounter={(counterId, d) => onCombatantCounter(c.id, counterId, d)}
              onEdit={() => setEditing(c)} onFell={() => fellCombatant(c.id)} onRecover={() => recoverCombatant(c.id)} onDelete={() => deleteCombatants(new Set([c.id]))}
              onLongPress={() => startAdv(c.id)} onToggleSelect={() => advSel.toggle(c.id)} onOpenImage={() => setViewImage(c)} />
            ),
          )}
          {/* With the party on a side of its own, the allies here are only the encounter's, so they follow. */}
          {partyBeside && (npcAllies.length > 0 || reordering === 'allies') ? alliesList : null}
        </ScrollView>
      </View>

      {/* bottom multi-select bars (item 4) */}
      {allySel.selecting ? (
        <BottomBar label={`${allySel.ids.size} selected`} onCancel={allySel.clear}>
          {/* v0.35.1 (owner): ONE character selected reaches their own modifiers; the WHOLE party
              selected reaches the party's. Any other number reaches neither, because there is no
              such thing as "the modifiers of these three". */}
          {allySel.ids.size === 1 && files[[...allySel.ids][0]] ? (
            <RuneButton label="Modifiers" kind="ghost" height={30} dense dm onPress={() => { const id = [...allySel.ids][0]; allySel.clear(); tools.openModifiers(id, false); }} />
          ) : partyRef.current && partyRef.current.memberIds.length > 1 && partyRef.current.memberIds.every((id) => allySel.ids.has(id)) ? (
            <RuneButton label="Global modifiers" kind="ghost" height={30} dense dm onPress={() => { allySel.clear(); openParty(); }} />
          ) : null}
          {/* v0.36 (owner): presence belongs to PLAYER CHARACTERS. An NPC ally has no presence to
              toggle, so with one selected the button used to be offered and then refuse. */}
          {allyMembersOnly ? <RuneButton label="Toggle present" kind="ghost" height={30} dense dm onPress={() => { flipPresence(allySel.ids); allySel.clear(); }} /> : null}
          {characterizable(allySel.ids) ? <RuneButton label="Characterize" kind="secondary" height={30} dense dm onPress={() => characterize([...allySel.ids][0], 'ally')} /> : null}
          <RuneButton label="Make adversary" kind="ghost" height={30} dense dm onPress={() => { convertToAdversaries(allySel.ids); allySel.clear(); }} />
          <RuneButton label="Delete" kind="danger" height={30} dense dm onPress={() => setConfirmDeleteAlly(new Set(allySel.ids))} />
        </BottomBar>
      ) : advSel.selecting ? (
        <BottomBar label={`${advSel.ids.size} selected`} onCancel={advSel.clear}>
          {advSel.ids.size === 1 ? <RuneButton label="Save to Library" kind="ghost" height={30} dense dm onPress={() => { saveToLibrary([...advSel.ids][0]); advSel.clear(); }} /> : null}
          {characterizable(advSel.ids) ? <RuneButton label="Characterize" kind="secondary" height={30} dense dm onPress={() => characterize([...advSel.ids][0], 'adversary')} /> : null}
          <RuneButton label="Make ally" kind="ghost" height={30} dense dm onPress={() => { convertToAllies(advSel.ids); advSel.clear(); }} />
          <RuneButton label="Delete" kind="danger" height={30} dense dm onPress={() => setConfirmDeleteAdv(new Set(advSel.ids))} />
        </BottomBar>
      ) : null}

      {keypad ? (
        <NumberKeypad dm initial={keypadInitial} title={`Set ${keypad.kind === 'combatant' ? keypad.stat.toUpperCase() : KEY_LABEL[keypad.key]}`} subtitle={keypad.kind === 'member' ? `Max ${Math.max(0, keypadMax)} · go higher to grant a bonus` : `0–${Math.max(0, keypadMax)}`} min={0} max={keypad.kind === 'member' ? Math.max(0, keypadMax) + 30 : Math.max(0, keypadMax)} onSubmit={onKeypadSubmit} onClose={() => setKeypad(null)} />
      ) : null}
      {overMax ? (
        <PopupDialog
          dm
          title={`${overMax.value} is above ${overMax.name}'s maximum`}
          body={
            overMax.key === 'hope'
              ? `Hope is always six, less any slot a scar has taken, so ${overMax.name}'s cannot be raised. Every other track can.`
              : `Their ${KEY_LABEL[overMax.key]} maximum is ${overMax.cap}. Raising it by ${overMax.value - overMax.cap} can last just this fight, or become a modifier they carry. A sheet holds twelve of any track however high the modifier reads.`
          }
          confirmLabel="Cancel"
          cancelLabel="Cancel"
          onConfirm={() => setOverMax(null)}
          onCancel={() => setOverMax(null)}>
          <View style={{ marginTop: 14, gap: 10 }}>
            {overMax.key === 'hope' ? null : (
              <>
                <RuneButton label="Just this encounter" kind="primary" height={42} dm onPress={() => applyOverMax('encounter')} />
                <RuneButton label="Raise their maximum" kind="secondary" height={42} dm onPress={() => applyOverMax('party')} />
              </>
            )}
          </View>
        </PopupDialog>
      ) : null}
      {editing ? <DmSide><AdversaryEditor key={editing.id} initial={editing} onSave={saveConfig} onCancel={() => setEditing(null)} /></DmSide> : null}
      {viewImage ? <DmSide onClose={() => setViewImage(null)}><AdversaryImageViewer uri={viewImage.portraitUri} name={viewImage.name} onClose={() => setViewImage(null)} /></DmSide> : null}
      {addingNpc ? <NameDialog title="Add NPC" placeholder="NPC name" confirmLabel="Add" onConfirm={addNpcAlly} onCancel={() => setAddingNpc(false)} /> : null}
      {libraryMode ? (
        <DmSide onClose={() => setLibraryMode(null)}>
        <AdversaryLibrary
          mode={libraryMode}
          savedList={library}
          onSpawn={(c, count) => spawnMany(c, count, libraryMode)}
          onDeleteSaved={(ids) => commitLibrary(removeTemplates(library, ids))}
          onClose={() => setLibraryMode(null)}
        />
        </DmSide>
      ) : null}
      {showLog ? (
        <DmSide onClose={() => setShowLog(null)}>
        <EncounterLog
          key={showLog}
          write={showLog === 'write'}
          log={enc.log}
          onAddNote={(t) => commitEncounter(appendLog(enc, 'note', t))}
          onEditNote={(lid, t) => commitEncounter({ ...enc, log: editLogEntry(enc.log, lid, t) })}
          onDeleteNote={(lid) => commitEncounter({ ...enc, log: deleteLogEntries(enc.log, new Set([lid])) })}
          onReorder={(lid, to) => commitEncounter({ ...enc, log: moveLogEntry(enc.log, lid, to) })}
          onDeleteEntries={(ids) => commitEncounter({ ...enc, log: deleteLogEntries(enc.log, ids) })}
          onKeepOnly={(ids) => commitEncounter({ ...enc, log: keepOnlyLogEntries(enc.log, ids) })}
          onClose={() => setShowLog(null)}
        />
        </DmSide>
      ) : null}

      {showOptions ? (
        <DmModal onClose={() => setShowOptions(false)} contentStyle={{ width: 330 }}>
          <ChamferBox chamfer={14} fill="rgba(12,15,20,0.99)" stroke={DmRune.lineStrong} strokeWidth={1.5} style={{ padding: 20 }}>
            <Text style={{ color: DmRune.ivory, fontSize: DmType.title, fontFamily: Display.black, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 }}>Options</Text>
            <OptionRow label="Auto-log stat changes" hint="Write every change you make to a stat into the log." on={enc.options.autoLog} onToggle={toggleAutoLog} />
            <OptionRow label="Share vitals with the party" hint="Off keeps this fight self-contained: nothing here changes the party in your other sessions." on={enc.options.globalSync} onToggle={toggleSync} />
            <OptionRow label="Mute UI sounds" hint="Silences every DM interface sound until turned back on (also toggleable from the main menu)." on={muted} onToggle={() => { setMuted((m) => { const n = !m; setUiMuted(n); if (!n) playSfx('buttonTap'); return n; }); }} />
            <View style={{ gap: 10, marginTop: 12 }}>
              {/* v0.35 (owner): the party sheet is where party-wide modifiers live, and getting to it
                  from a fight meant backing out through the session. */}
              {!desk && partyRef.current ? (
                <RuneButton label="Party sheet" kind="secondary" height={44} dm onPress={() => { setShowOptions(false); openParty(); }} />
              ) : null}
              <Text style={{ color: DmRune.muted, fontSize: DmType.body, fontFamily: Body.regular, lineHeight: 15, textAlign: 'center' }}>{desk ? 'Rename this encounter from the Encounter die, under Edit details. The card archive is under Tools.' : 'Rename this encounter by holding it in the session list. The card archive button is on the encounter, next to the log.'}</Text>
              <RuneButton label="Done" kind="ghost" height={44} dm onPress={() => setShowOptions(false)} />
            </View>
          </ChamferBox>
        </DmModal>
      ) : null}

      {diceOpen ? <DmSide onClose={() => setDiceOpen(false)}><DmDicePanel onClose={() => setDiceOpen(false)} /></DmSide> : null}
      {tools.node}
      {confirmComplete ? <PopupDialog dm title="Finish this encounter?" body="This freezes the party's current state onto the encounter as a record, modifiers included. The party keeps its live state, and its modifiers, for the next encounter." confirmLabel="Finish" onConfirm={complete} onCancel={() => setConfirmComplete(false)} /> : null}
      {confirmDeleteAlly ? <PopupDialog dm title="Remove these allies?" body={`${confirmDeleteAlly.size === 1 ? 'This ally' : `These ${confirmDeleteAlly.size} allies`} will be removed from this encounter. Player characters are never removed this way.`} confirmLabel="Remove" destructive onConfirm={() => { deleteNpcAllies(confirmDeleteAlly); setConfirmDeleteAlly(null); allySel.clear(); }} onCancel={() => setConfirmDeleteAlly(null)} /> : null}
      {confirmDeleteAdv ? <PopupDialog dm title="Delete selected?" body={`${confirmDeleteAdv.size} removed from this encounter.`} confirmLabel="Delete" destructive onConfirm={() => { deleteCombatants(confirmDeleteAdv); setConfirmDeleteAdv(null); advSel.clear(); }} onCancel={() => setConfirmDeleteAdv(null)} /> : null}
      {startConflict ? <PopupDialog dm title="Another encounter is active" body="Starting this one will finish the currently active encounter (noted in its log). Continue?" confirmLabel="Start" onConfirm={() => { setStartConflict(false); void doStart(); }} onCancel={() => setStartConflict(false)} /> : null}
      {restartPrompt ? (
        <PopupDialog
          dm
          title="Restart encounter"
          body="Downed adversaries revive at half HP either way. Choose which version of the party fights it."
          confirmLabel="Cancel"
          cancelLabel="Cancel"
          onConfirm={() => setRestartPrompt(false)}
          onCancel={() => setRestartPrompt(false)}>
          <View style={{ marginTop: 14, gap: 10 }}>
            <RuneButton label="Keep the party as it is now" kind="primary" height={44} dm onPress={() => doRestart('party')} />
            <Text style={{ color: DmRune.muted, fontSize: DmType.micro, fontFamily: Body.medium, lineHeight: 15, marginTop: -4 }}>
              Their current HP, Stress, Hope and Armor carry into the restart.
            </Text>
            <RuneButton label="Roll back to the saved snapshot" kind="secondary" height={44} dm onPress={() => doRestart('encounter')} />
            <Text style={{ color: DmRune.red, fontSize: DmType.micro, fontFamily: Body.medium, lineHeight: 15, marginTop: -4 }}>
              Overwrites the party&apos;s live vitals with the state frozen when this encounter finished. Anything
              that has happened to them since is lost.
            </Text>
          </View>
        </PopupDialog>
      ) : null}
    </AppScreen>
    </StatRadialProvider>
  );
}
