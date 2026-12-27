import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polygon, Polyline } from 'react-native-svg';

import { AppScreen } from '@/components/app-screen';
import { ChamferBox } from '@/components/chamfer-box';
import { FitLine } from '@/components/fit-line';
import { LoadingScreen } from '@/components/loading-screen';
import { PopupDialog } from '@/components/popup-dialog';
import { RuneButton } from '@/components/rune-button';
import { classColor } from '@/constants/identity';
import { Body, Display, Rune } from '@/constants/theme';
import { type CharacterFile, classLabel } from '@/lib/character-file';
import { deleteCharacter, exportCharacter, listCharacters, pickCharacterFiles, saveCharacter } from '@/lib/character-store';
import { seedOfficialExpansions } from '@/lib/expansions';
import { addFolder, assign, EMPTY_INDEX, type Folder, type FolderIndex, loadFolders, recolorFolder, removeFolder, renameFolder, saveFolders, setCollapsed as setCollapsedIn } from '@/lib/folders';
import { asCopy, asUpdate, planImports } from '@/lib/import-characters';
import { markMemberUpdated } from '@/lib/party';
import { listParties, saveParty } from '@/lib/party-store';
import { type Expansion, isEnabledForCreation } from '@/lib/library';
import { listExpansions, saveExpansion } from '@/lib/library-store';
import { packsToInstall } from '@/lib/character-bundle';
import { usePackPrompt } from '@/features/share/use-pack-prompt';
import { playSfx } from '@/lib/sfx';
import { showToast } from '@/components/toast';
import { NameDialog } from '@/features/dm/dm-ui';
import { BASE_PICK_ID, ExpansionPicker } from '@/features/create/expansion-picker';
import { Portrait } from '@/components/portrait';
import { DimScreen } from '@/lib/screen-dim';
import { DesktopPortal, PAGE_SIDE_BODY } from '@/components/desktop-portal';
import { useDesktopPage } from '@/hooks/use-desktop';
import { useDialogKeys } from '@/hooks/use-dialog-keys';
import { RosterDossier } from './desktop-roster';

/** v0.36.1: the shared chamfered portrait, so the roster matches every other list in the app. */
/** The desktop roster's list column; the pop-up sidebar opens past its divider. */
const ROSTER_LIST_W = 380;

function PortraitWell({ uri, tint }: { uri: string | null; tint: string }) {
  return <Portrait uri={uri} size={58} chamfer={8} tint={tint} fill={Rune.ink} />;
}

function CharacterRow({ file, onOpen, onLongPress, selected }: { file: CharacterFile; onOpen: () => void; onLongPress: () => void; selected?: boolean }) {
  const tint = classColor(file.className);
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      nativeID={`roster-row-${file.id}`}
      onPress={onOpen}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onLongPress={onLongPress}
      delayLongPress={380}
      accessibilityRole="button"
      accessibilityLabel={`${file.name}, level ${file.level} ${classLabel(file)}. Hold for actions`}>
      {({ pressed }) => (
        <ChamferBox
          chamfer={12}
          fill={pressed || hover ? 'rgba(20,24,31,0.95)' : 'rgba(14,17,22,0.9)'}
          stroke={selected ? Rune.red : hover ? Rune.goldBright : 'rgba(218,162,73,0.5)'}
          strokeWidth={selected ? 1.8 : 1.3}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12 }}>
          <PortraitWell uri={file.portraitUri} tint={tint.bright} />
          <View style={{ flex: 1 }}>
            <FitLine style={{ color: Rune.ivory, fontSize: 18, fontFamily: Display.black, letterSpacing: 0.8, textTransform: 'uppercase' }}>{file.name}</FitLine>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <View style={{ width: 8, height: 8, backgroundColor: tint.bright, transform: [{ rotate: '45deg' }] }} />
              <Text style={{ color: Rune.goldText, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1.2, textTransform: 'uppercase' }}>
                Lvl {file.level} {classLabel(file)}
              </Text>
            </View>
          </View>
          <Svg width={14} height={14} viewBox="0 0 16 16">
            <Line x1={4} y1={2} x2={12} y2={8} stroke={Rune.goldEdge} strokeWidth={2} />
            <Line x1={12} y1={8} x2={4} y2={14} stroke={Rune.goldEdge} strokeWidth={2} />
          </Svg>
        </ChamferBox>
      )}
    </Pressable>
  );
}

/** A folder group header (v0.15.0, PRD #6/#7): colour + name + count, tap to collapse, hold for actions. */
function FolderHeader({ folder, count, collapsed, onToggle, onActions }: { folder: Folder; count: number; collapsed: boolean; onToggle: () => void; onActions: () => void }) {
  return (
    <Pressable onPress={onToggle} onLongPress={onActions} delayLongPress={380} accessibilityRole="button" accessibilityLabel={`Folder ${folder.name}, ${count} characters. Hold for actions`} style={{ marginTop: 6, marginBottom: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
        {/* v0.23.0: the rotated square needs a container as wide as its DIAGONAL, or its left tip
            bleeds past the row and under the screen border. */}
        <View style={{ width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 12, height: 12, backgroundColor: folder.color, transform: [{ rotate: '45deg' }] }} />
        </View>
        <FitLine style={{ flex: 1, color: Rune.ivory, fontSize: 14, fontFamily: Display.black, letterSpacing: 1.4, textTransform: 'uppercase' }}>{folder.name}</FitLine>
        <Text style={{ color: Rune.muted, fontSize: 11, fontFamily: Body.bold }}>{count}</Text>
        <Svg width={13} height={13} viewBox="0 0 16 16" style={{ transform: [{ rotate: collapsed ? '0deg' : '90deg' }] }}>
          <Polyline points="5,3 11,8 5,13" fill="none" stroke={Rune.goldEdge} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={{ height: 1, backgroundColor: 'rgba(218,162,73,0.28)' }} />
    </Pressable>
  );
}

/** Desktop (v0.45.0): a row shaped like a character row that starts one (or imports one), under the list. */
function NewCharacterRow({ label, sub, onPress, quiet }: { label: string; sub: string; onPress: () => void; quiet?: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <Pressable onPress={onPress} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)} accessibilityRole="button" accessibilityLabel={label}>
      <ChamferBox chamfer={12} fill={hover ? 'rgba(20,24,31,0.95)' : 'rgba(14,17,22,0.9)'} stroke={quiet ? (hover ? Rune.goldBright : 'rgba(218,162,73,0.5)') : hover ? Rune.goldBright : Rune.red} strokeWidth={1.4}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12 }}>
        <ChamferBox chamfer={8} fill={Rune.ink} stroke={quiet ? 'rgba(218,162,73,0.5)' : Rune.red} strokeWidth={1.2} style={{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={24} height={24} viewBox="0 0 24 24">
            {quiet ? <><Line x1={12} y1={4} x2={12} y2={16} stroke={Rune.goldText} strokeWidth={2} /><Polyline points="7,11 12,16 17,11" fill="none" stroke={Rune.goldText} strokeWidth={2} /><Line x1={5} y1={20} x2={19} y2={20} stroke={Rune.goldText} strokeWidth={2} /></>
              : <><Line x1={12} y1={4} x2={12} y2={20} stroke={Rune.red} strokeWidth={2.4} /><Line x1={4} y1={12} x2={20} y2={12} stroke={Rune.red} strokeWidth={2.4} /></>}
          </Svg>
        </ChamferBox>
        <View style={{ flex: 1 }}>
          <Text style={{ color: Rune.ivory, fontSize: 15, fontFamily: Display.black, letterSpacing: 0.8, textTransform: 'uppercase' }}>{label}</Text>
          <Text style={{ color: Rune.muted, fontSize: 12, fontFamily: Body.medium, marginTop: 4 }}>{sub}</Text>
        </View>
      </ChamferBox>
    </Pressable>
  );
}

interface Section { key: string; folder: Folder | null; all: CharacterFile[]; data: CharacterFile[] }

/** The roster: saved characters as files, groupable into folders. Tap = play; hold = actions; import brings a friend's file in. */
export function RosterScreen() {
  const router = useRouter();
  const [files, setFiles] = useState<CharacterFile[] | null>(null);
  const [index, setIndex] = useState<FolderIndex>(EMPTY_INDEX);
  /**
   * Which groups are collapsed, DERIVED from the persisted index (v0.27.2).
   *
   * This used to be a second copy of the same fact, held in component state and initialised to an
   * empty Set on every mount. The folder store had been saving the collapsed flag correctly since
   * v0.23.0; nothing ever read it back. So every arrival at this screen, from the menu, from a
   * character sheet, from a fresh launch, drew every group open, and the first toggle after that
   * wrote that wrong state back over the good one. A roster the player had tidied would not stay
   * tidy for the length of one navigation.
   *
   * One source of truth, and the thing on disk is it.
   */
  const collapsed = useMemo(() => new Set(index.collapsed ?? []), [index.collapsed]);
  const [actionsFor, setActionsFor] = useState<CharacterFile | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CharacterFile | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  /** v0.35: an incoming character whose id is already on the roster, waiting on update-or-copy. */
  const [collision, setCollision] = useState<CharacterFile | null>(null);
  const { ask: askPacks, dialog: packDialog, open: packAsking } = usePackPrompt();
  const [movingChar, setMovingChar] = useState<CharacterFile | null>(null);
  const [folderActions, setFolderActions] = useState<Folder | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<Folder | null>(null);
  // v0.23.0: a character's name was fixed at creation with no way to change it, which is a strange
  // thing to be permanent when everything else about them can be edited.
  const [renamingChar, setRenamingChar] = useState<CharacterFile | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [pickerExps, setPickerExps] = useState<Expansion[] | null>(null);
  // Desktop (v0.45.0): the roster is a list beside a dossier, so a click SELECTS and the dossier opens the sheet.
  const desktop = useDesktopPage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openSheet = useCallback((id: string) => { router.push({ pathname: '/sheet', params: { id } }); }, [router]);
  // Keys (desktop): Up and Down walk the visible list, Enter opens the selected sheet. Off while a dialog or field is up.
  const keys = useRef({ order: [] as string[], selected: null as string | null, modal: false });
  useFocusEffect(useCallback(() => {
    if (!desktop || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (k.modal || e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      // A character row is the list itself: arrows walk it from there. Any other control keeps its own keys.
      const onRow = !!t?.id?.startsWith('roster-row-');
      if (t && t !== document.body && !onRow && (/^(BUTTON|A)$/.test(t.tagName) || /^(button|link|tab|checkbox|menuitem)$/.test(t.getAttribute?.('role') ?? ''))) return;
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && k.order.length) {
        e.preventDefault();
        // From the row that has focus, when one does: that is where the player is, whatever the dossier shows.
        const origin = onRow && t ? t.id.slice('roster-row-'.length) : k.selected;
        const at = origin ? k.order.indexOf(origin) : -1;
        const next = e.key === 'ArrowDown' ? Math.min(k.order.length - 1, at + 1) : Math.max(0, at - 1);
        const dest = k.order[next];
        if (dest && dest !== origin) {
          if (dest !== k.selected) { playSfx('buttonTap'); setSelectedId(dest); scrollToRef.current(dest); }
          // Focus follows, so Enter on the focused row opens the character the dossier shows.
          if (onRow) requestAnimationFrame(() => document.getElementById(`roster-row-${dest}`)?.focus());
        }
      } else if (e.key === 'Enter' && k.selected && !onRow) {
        playSfx('selectCharacter');
        openSheet(k.selected);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop, openSheet]));
  const listRef = useRef<SectionList<CharacterFile, Section>>(null);
  const scrollToRef = useRef<(id: string) => void>(() => {});
  const scrollRetry = useRef(0);
  // While a dialog is up on desktop, the list and dossier behind it are inert: Tab cannot wander under the scrim.
  const bodyRef = useRef<View>(null);
  const chooserRef = useRef<View>(null);
  useDialogKeys(chooserRef, { enabled: desktop && !!movingChar, onEscape: () => setMovingChar(null) });
  const modalOpen = !!(actionsFor || confirmDelete || collision || importError || movingChar || folderActions || newFolder || renamingChar || renamingFolder || pickerExps);
  useLayoutEffect(() => {
    const el = bodyRef.current as unknown as HTMLElement | null;
    if (!desktop || !el?.setAttribute) return;
    if (modalOpen) el.setAttribute('inert', ''); else el.removeAttribute('inert');
    return () => el.removeAttribute('inert');
  }, [desktop, modalOpen]);


  const onNewCharacter = useCallback(() => {
    playSfx('buttonTap');
    seedOfficialExpansions()
      .catch(() => {})
      .then(() => listExpansions())
      .then(setPickerExps)
      .catch(() => setPickerExps([]));
  }, []);

  const reload = useCallback(() => {
    let live = true;
    void Promise.all([listCharacters(), loadFolders()]).then(([all, idx]) => { if (live) { setFiles(all); setIndex(idx); } });
    return () => { live = false; };
  }, []);
  useFocusEffect(reload);

  const commitIndex = useCallback((next: FolderIndex) => { setIndex(next); void saveFolders(next); }, []);

  /**
   * Record that a character's sheet has been REPLACED, everywhere it matters (v0.35, owner).
   *
   * A DM's per-character modifiers went with the old sheet (`asUpdate` strips them). Party-wide
   * modifiers are the table's, not one character's, so they survive until every member has handed in
   * a new sheet, and then they go with a word about it rather than silently.
   */
  const notePartyUpdate = useCallback(async (charId: string) => {
    let cleared: string | null = null;
    for (const p of await listParties()) {
      const r = markMemberUpdated(p, charId);
      if (r.party === p) continue;
      await saveParty(r.party);
      if (r.cleared) cleared = p.name;
    }
    if (cleared) showToast(`Every sheet in ${cleared} is new, so its party effects were removed`, 'success');
  }, []);

  const applyUpdate = useCallback(async (incoming: CharacterFile) => {
    await saveCharacter(asUpdate(incoming));
    await notePartyUpdate(incoming.id);
  }, [notePartyUpdate]);

  const onImport = useCallback(async () => {
    try {
      const picked = await pickCharacterFiles();
      if (!picked?.length) return;
      // v0.50.15 (owner): a character comes in with the packs it depends on, or not at all.
      const needs = packsToInstall(picked.flatMap((p) => p.expansions), await listExpansions());
      const needy = new Set(needs.map((e) => e.id));
      const dependent = picked.filter((p) => p.expansions.some((e) => needy.has(e.id)));
      let incoming = picked.map((p) => p.file);
      if (needs.length) {
        const who = dependent.length === 1 ? dependent[0].file.name : `${dependent.length} of these characters`;
        if (await askPacks(needs, who)) for (const e of needs) await saveExpansion(e);
        else incoming = picked.filter((p) => !dependent.includes(p)).map((p) => p.file);
        if (!incoming.length) return;
      }
      const roster = (files ?? []).map((f) => ({ id: f.id, name: f.name }));
      const plan = planImports(incoming, roster);
      // ONE file that collides is the case where the answer could go either way, so it asks. A
      // selection is a DM collecting the table's sheets, which is an update by definition.
      if (plan.length === 1 && plan[0].collides) { setCollision(plan[0].file); return; }
      let updated = 0;
      for (const p of plan) {
        if (p.collides) { await applyUpdate(p.file); updated += 1; }
        else await saveCharacter(p.file);
      }
      reload();
      const added = plan.length - updated;
      showToast(
        updated && added ? `${updated} updated, ${added} added`
        : updated ? `${updated} character${updated === 1 ? '' : 's'} updated`
        : `${added} character${added === 1 ? '' : 's'} added`,
        'success',
      );
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Could not read that file');
    }
  }, [reload, files, applyUpdate, askPacks]);

  if (!files) return <LoadingScreen label="Summoning the roster" />;

  // Group characters by folder assignment; unknown/removed folder ids fall back to Ungrouped.
  const folderIds = new Set(index.folders.map((f) => f.id));
  const sections: Section[] = index.folders.map((folder) => {
    const all = files.filter((f) => index.assignments[f.id] === folder.id);
    return { key: folder.id, folder, all, data: collapsed.has(folder.id) ? [] : all };
  });
  const ungrouped = files.filter((f) => { const fid = index.assignments[f.id]; return !fid || !folderIds.has(fid); });
  // A group whose header is not drawn must not be able to hide anything (v0.27.3). Ungrouped has no
  // header when there are no folders at all -- which is exactly the state you land in after deleting
  // your last folder -- so a leftover collapse flag hid every character with nothing left to tap.
  const ungroupedShut = index.folders.length > 0 && collapsed.has('__ungrouped');
  if (ungrouped.length || sections.length) sections.push({ key: '__ungrouped', folder: null, all: ungrouped, data: ungroupedShut ? [] : ungrouped });

  // v0.23.0: persisted, so a roster you tidied stays tidy when you come back.
  const visibleIds = sections.flatMap((s) => s.data.map((f) => f.id));
  const selectedVisible = selectedId && visibleIds.includes(selectedId) ? selectedId : visibleIds[0] ?? null;
  const selected = desktop && selectedVisible ? files.find((f) => f.id === selectedVisible) ?? null : null;
  scrollToRef.current = (id: string) => {
    if (keys.current.selected !== id) scrollRetry.current = 0;
    for (let si = 0; si < sections.length; si++) {
      const ii = sections[si].data.findIndex((f) => f.id === id);
      if (ii >= 0) { listRef.current?.scrollToLocation({ sectionIndex: si, itemIndex: ii + 1, viewPosition: 0.5, animated: true }); return; }
    }
  };
  keys.current = {
    order: visibleIds,
    selected: selected?.id ?? null,
    modal: !!(actionsFor || confirmDelete || collision || packAsking || importError || movingChar || folderActions || newFolder || renamingChar || renamingFolder || pickerExps),
  };

  const toggle = (key: string) => {
    const next = !collapsed.has(key);
    setIndex((cur) => { const n = setCollapsedIn(cur, key, next); void saveFolders(n); return n; });
  };

  return (
    <AppScreen
      inertHeader={desktop && modalOpen}
      sideAnchor={desktop ? ROSTER_LIST_W + 1 : 0}
      title="Characters"
      onBack={() => router.back()}
      headerRight={
        desktop ? (
          <>
            <RuneButton label="New folder" kind="ghost" height={38} onPress={() => setNewFolder(true)} />
            <RuneButton label="Import" kind="secondary" height={38} onPress={onImport} />
            <RuneButton label="New character" kind="primary" height={38} onPress={onNewCharacter} />
          </>
        ) : (
        <Pressable onPress={() => setNewFolder(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="New folder">
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Polygon points="3,6 9,6 11,9 21,9 21,19 3,19" fill="none" stroke={Rune.goldEdge} strokeWidth={1.7} strokeLinejoin="round" />
            <Line x1={12} y1={12} x2={12} y2={16} stroke={Rune.goldBright} strokeWidth={1.8} strokeLinecap="round" />
            <Line x1={10} y1={14} x2={14} y2={14} stroke={Rune.goldBright} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
        </Pressable>
        )
      }>
      <View ref={bodyRef} style={{ flex: 1 }}>
      {files.length === 0 && desktop ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: ROSTER_LIST_W, paddingRight: 18, borderRightWidth: 1, borderRightColor: 'rgba(218,162,73,0.22)', gap: 12 }}>
            <Text style={{ color: Rune.muted, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 6 }}>No characters yet</Text>
            <NewCharacterRow label="Create your first character" sub="Class, ancestry, cards, one step at a time" onPress={onNewCharacter} />
            <NewCharacterRow label="Import a character" sub="A file a friend sent you" onPress={onImport} quiet />
          </View>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, gap: 8 }}>
            <Text style={{ color: Rune.ivory, fontSize: 22, fontFamily: Display.black, letterSpacing: 1.2, textTransform: 'uppercase' }}>Your heroes live here</Text>
            <Text style={{ color: Rune.muted, fontSize: 14, fontFamily: Body.medium, textAlign: 'center', lineHeight: 21, maxWidth: 420 }}>Pick one on the left to see their Arsenal and Inventory, and open their sheet from here.</Text>
          </View>
        </View>
      ) : files.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingBottom: 60 }}>
          <Pressable onPress={onNewCharacter} accessibilityRole="button" accessibilityLabel="Create your first character">
            {({ pressed }) => (
              <ChamferBox
                chamfer={18}
                fill={pressed ? 'rgba(200,27,24,0.16)' : 'rgba(14,17,22,0.9)'}
                stroke={Rune.red}
                strokeWidth={1.8}
                style={{ width: 170, height: 170, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={64} height={64} viewBox="0 0 64 64">
                  <Line x1={32} y1={12} x2={32} y2={52} stroke={Rune.red} strokeWidth={4} />
                  <Line x1={12} y1={32} x2={52} y2={32} stroke={Rune.red} strokeWidth={4} />
                </Svg>
              </ChamferBox>
            )}
          </Pressable>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Text style={{ color: Rune.ivory, fontSize: 18, fontFamily: Display.black, letterSpacing: 1.5, textTransform: 'uppercase' }}>No heroes yet</Text>
            <Text style={{ color: Rune.muted, fontSize: 13, fontFamily: Body.medium, textAlign: 'center', lineHeight: 19 }}>
              Forge your first character,{'\n'}or import one from a friend.
            </Text>
          </View>
          <RuneButton label="Import a character" kind="ghost" height={42} onPress={onImport} />
        </View>
      ) : (
        <View style={desktop ? { flex: 1, flexDirection: 'row', gap: 0 } : { flex: 1 }}>
        <View style={desktop ? { width: ROSTER_LIST_W, paddingRight: 18, borderRightWidth: 1, borderRightColor: 'rgba(218,162,73,0.22)' } : { flex: 1 }}>
          <SectionList
            ref={listRef}
            onScrollToIndexFailed={() => { const id = keys.current.selected; if (id && scrollRetry.current++ < 3) setTimeout(() => scrollToRef.current(id), 120); }}
            sections={sections}
            keyExtractor={(f) => f.id}
            contentContainerStyle={{ paddingTop: 4, paddingBottom: 16 }}
            showsVerticalScrollIndicator={false}
            stickySectionHeadersEnabled={false}
            // Desktop: making or importing another hero is always the last two rows of the list.
            ListFooterComponent={desktop ? (
              <View style={{ gap: 12, marginTop: 4 }}>
                <NewCharacterRow label="New character" sub="Class, ancestry, cards, one step at a time" onPress={onNewCharacter} />
                <NewCharacterRow label="Import a character" sub="A file a friend sent you" onPress={onImport} quiet />
              </View>
            ) : null}
            renderSectionHeader={({ section }) => {
              const s = section as unknown as Section;
              // Ungrouped needs no header when there are NO folders at all (flat list, as before).
              if (!s.folder) return index.folders.length === 0 ? null : (
                <Pressable onPress={() => toggle('__ungrouped')} accessibilityRole="button" accessibilityLabel={`Ungrouped, ${s.all.length}`} style={{ marginTop: 8, marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                    <Text style={{ flex: 1, color: Rune.muted, fontSize: 12, fontFamily: Body.bold, letterSpacing: 1.4, textTransform: 'uppercase' }}>Ungrouped</Text>
                    <Text style={{ color: Rune.muted, fontSize: 11, fontFamily: Body.bold }}>{s.all.length}</Text>
                    <Svg width={13} height={13} viewBox="0 0 16 16" style={{ transform: [{ rotate: collapsed.has('__ungrouped') ? '0deg' : '90deg' }] }}><Polyline points="5,3 11,8 5,13" fill="none" stroke={Rune.goldEdge} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
                  </View>
                </Pressable>
              );
              return <FolderHeader folder={s.folder} count={s.all.length} collapsed={collapsed.has(s.folder.id)} onToggle={() => toggle(s.folder!.id)} onActions={() => { playSfx('floatMenuOpen'); setFolderActions(s.folder); }} />;
            }}
            renderItem={({ item }) => (
              <View style={{ marginBottom: 12 }}>
                <CharacterRow
                  file={item}
                  selected={desktop && selected?.id === item.id}
                  onOpen={() => {
                    if (!desktop || selected?.id === item.id) { openSheet(item.id); return; }
                    playSfx('buttonTap');
                    setSelectedId(item.id);
                  }}
                  onLongPress={() => { playSfx('floatMenuOpen'); setActionsFor(item); }}
                />
              </View>
            )}
          />
          {desktop ? null : (
          <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, paddingBottom: 6 }}>
            <RuneButton label="Import" kind="ghost" height={46} style={{ flex: 1 }} onPress={onImport} />
            <RuneButton label="New character" kind="primary" height={46} style={{ flex: 2 }} onPress={onNewCharacter} />
          </View>
          )}
        </View>
        {desktop && selected ? (
          <RosterDossier
            file={selected}
            onOpen={() => { playSfx('selectCharacter'); openSheet(selected.id); }}
            onShare={() => void exportCharacter(selected)}
            onRename={() => setRenamingChar(selected)}
            onMove={() => setMovingChar(selected)}
            onDelete={() => setConfirmDelete(selected)}
          />
        ) : null}
        </View>
      )}
      </View>

      {actionsFor ? (
        <PopupDialog
          title={actionsFor.name}
          body="Share this character as a file, move it to a folder, or remove them from the roster."
          confirmLabel="Share file"
          onConfirm={() => {
            const f = actionsFor;
            setActionsFor(null);
            void exportCharacter(f);
          }}
          onCancel={() => setActionsFor(null)}>
          {/* v0.22.0: Delete used to wear `kind="primary"` — the loudest, reddest treatment in the
              dialog — while the benign Share sat in the confirm slot. Anyone reaching for the visually
              dominant button was reaching for Delete. Destructive actions get the quiet treatment and
              earn their weight in the confirm step instead. */}
          <View style={{ marginTop: 16, gap: 10 }}>
            <RuneButton label="Rename" kind="secondary" height={40} onPress={() => { const f = actionsFor; setActionsFor(null); setRenamingChar(f); }} />
            <RuneButton label="Move to folder" kind="secondary" height={40} onPress={() => { const f = actionsFor; setActionsFor(null); setMovingChar(f); }} />
            <RuneButton
              label="Delete"
              kind="ghost"
              height={40}
              onPress={() => {
                setConfirmDelete(actionsFor);
                setActionsFor(null);
              }}
            />
          </View>
        </PopupDialog>
      ) : null}

      {confirmDelete ? (
        <PopupDialog
          title="Delete character?"
          body={`${confirmDelete.name} will be removed from this device. Exported files are unaffected.`}
          confirmLabel="Delete"
          destructive
          onConfirm={() => {
            const f = confirmDelete;
            setConfirmDelete(null);
            playSfx('loseHpDefault');
            void deleteCharacter(f.id).then(() => commitIndex(assign(index, f.id, null))).then(reload);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      ) : null}

      {packDialog}
      {collision ? (
        <PopupDialog
          title={`${collision.name} is already here`}
          body="This is the same character, not a new one. Updating replaces their sheet and removes any modifiers you have put on them. A copy leaves the original alone."
          confirmLabel="Cancel"
          cancelLabel="Cancel"
          onConfirm={() => setCollision(null)}
          onCancel={() => setCollision(null)}>
          <View style={{ marginTop: 14, gap: 10 }}>
            <RuneButton label="Update this character" kind="primary" height={44} onPress={() => { const f = collision; setCollision(null); void applyUpdate(f).then(reload); }} />
            <RuneButton
              label="Make a copy"
              kind="secondary"
              height={44}
              onPress={() => {
                const f = collision;
                setCollision(null);
                const roster = (files ?? []).map((c) => ({ id: c.id, name: c.name }));
                const id = `ch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
                void saveCharacter(asCopy(f, roster, id)).then(reload);
              }}
            />
          </View>
        </PopupDialog>
      ) : null}
      {importError ? (
        <PopupDialog title="Import failed" body={importError} confirmLabel="OK" onConfirm={() => setImportError(null)} onCancel={() => setImportError(null)} />
      ) : null}

      {/* Move-to-folder chooser */}
      {movingChar ? (
        <DesktopPortal to="side" priority="dialog" onDismiss={() => setMovingChar(null)}>
        <View ref={chooserRef} style={desktop ? PAGE_SIDE_BODY : [StyleSheet.absoluteFill, { zIndex: 250, alignItems: 'center', justifyContent: 'center' }]}>
          {desktop ? null : <>
            <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6,8,13,0.82)' }]} onPress={() => setMovingChar(null)} accessibilityRole="button" accessibilityLabel="Dismiss" />
            <DimScreen opacity={0.82} />
          </>}
          <Pressable onPress={() => {}} accessibilityElementsHidden>
          <ChamferBox chamfer={14} fill="rgba(12,15,20,0.99)" stroke="rgba(218,162,73,0.6)" strokeWidth={1.5} style={{ width: desktop ? undefined : 312, padding: 20, gap: 8 }}>
            <Text style={{ color: Rune.ivory, fontSize: 16, fontFamily: Display.black, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6 }}>Move to folder</Text>
            <ScrollView style={{ maxHeight: 340, flexGrow: 0 }} showsVerticalScrollIndicator={false}>
            {index.folders.map((fo) => (
              <Pressable key={fo.id} onPress={() => { const c = movingChar; setMovingChar(null); commitIndex(assign(index, c.id, fo.id)); }} accessibilityRole="button" accessibilityLabel={fo.name} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 8, backgroundColor: pressed ? 'rgba(218,162,73,0.12)' : 'transparent', borderRadius: 6 })}>
                <View style={{ width: 11, height: 11, backgroundColor: fo.color, transform: [{ rotate: '45deg' }] }} />
                <Text style={{ flex: 1, color: index.assignments[movingChar.id] === fo.id ? Rune.goldText : Rune.ivory, fontSize: 14, fontFamily: Body.bold, letterSpacing: 0.6, textTransform: 'uppercase' }}>{fo.name}</Text>
                {index.assignments[movingChar.id] === fo.id ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: Rune.goldBright }} /> : null}
              </Pressable>
            ))}
            </ScrollView>
            <View style={{ marginTop: 6, gap: 8 }}>
              <RuneButton label="Remove from folder" kind="ghost" height={40} onPress={() => { const c = movingChar; setMovingChar(null); commitIndex(assign(index, c.id, null)); }} />
              <RuneButton label="New folder" kind="secondary" height={40} onPress={() => { setMovingChar(null); setNewFolder(true); }} />
            </View>
          </ChamferBox>
          </Pressable>
        </View>
        </DesktopPortal>
      ) : null}

      {/* Folder actions */}
      {folderActions ? (
        <PopupDialog
          title={folderActions.name}
          body="Rename this folder, re-roll its colour, or remove it (its characters become ungrouped)."
          confirmLabel="Rename"
          onConfirm={() => { const fo = folderActions; setFolderActions(null); setRenamingFolder(fo); }}
          onCancel={() => setFolderActions(null)}>
          <View style={{ marginTop: 16, gap: 10 }}>
            <RuneButton label="Re-roll colour" kind="secondary" height={40} onPress={() => { commitIndex(recolorFolder(index, folderActions.id)); setFolderActions(null); }} />
            <RuneButton label="Remove folder" kind="ghost" height={40} onPress={() => { commitIndex(removeFolder(index, folderActions.id)); setFolderActions(null); }} />
          </View>
        </PopupDialog>
      ) : null}

      {newFolder ? <NameDialog dm={false} title="New Folder" placeholder="Folder name" confirmLabel="Create" onConfirm={(name) => { setNewFolder(false); commitIndex(addFolder(index, name)); }} onCancel={() => setNewFolder(false)} /> : null}
      {renamingChar ? (
        <NameDialog
          dm={false}
          title="Rename character"
          initial={renamingChar.name}
          confirmLabel="Rename"
          onConfirm={(name) => {
            const trimmed = name.trim();
            const target = renamingChar;
            setRenamingChar(null);
            if (!trimmed || !target) return;
            const next = { ...target, name: trimmed };
            void saveCharacter(next)
              .then(() => setFiles((all) => (all ?? []).map((c) => (c.id === next.id ? next : c))))
              .catch(() => showToast('Could not rename that character.', 'error'));
          }}
          onCancel={() => setRenamingChar(null)}
        />
      ) : null}
      {renamingFolder ? <NameDialog dm={false} title="Rename Folder" initial={renamingFolder.name} confirmLabel="Rename" onConfirm={(name) => { commitIndex(renameFolder(index, renamingFolder.id, name)); setRenamingFolder(null); }} onCancel={() => setRenamingFolder(null)} /> : null}

      {pickerExps ? (
        <ExpansionPicker
          expansions={pickerExps}
          initial={new Set([BASE_PICK_ID, ...pickerExps.filter(isEnabledForCreation).map((e) => e.id)])}
          onCancel={() => setPickerExps(null)}
          onConfirm={(picked) => {
            setPickerExps(null);
            const exp = [...picked].filter((id) => id !== BASE_PICK_ID).join(',');
            router.push({ pathname: '/create', params: { exp } });
          }}
        />
      ) : null}
    </AppScreen>
  );
}
